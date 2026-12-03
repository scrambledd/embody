// The local API. Errors are always { error: message }, and never contain a key or entry text.
import { Hono } from 'hono';
import { z } from 'zod';
import { AiError } from './ai.js';
import { createEntries } from './entries.js';
import { IndexTooSmallError, loadArtworks, suggest } from './match.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

const id = z.int().positive();
const newEntrySchema = z.strictObject({ title: z.string().default(''), body: z.string().default('') });
const changesSchema = z.strictObject({
  title: z.string().optional(),
  body: z.string().optional(),
  artwork_id: id.nullable().optional(),
});
// `exclude` holds artworks already shown, for [more suggestions].
const suggestSchema = z.strictObject({ entry_id: id, exclude: z.array(id).default([]) });

/** `loadEmbedder` and `createAi` are only called for suggestions, so writing works without a key. */
export function createApp({ db, loadEmbedder, createAi }) {
  const app = new Hono();
  const entries = createEntries(db);
  const getArtworks = cacheArtworks(db);
  const getEmbedder = cachePromise(loadEmbedder);

  // Other websites open in the same browser must not reach the journal, neither directly
  // (Origin) nor by pointing their own domain at 127.0.0.1 (Host).
  app.use(async (c, next) => {
    const origin = c.req.header('origin');
    const allowed = isLocal(`http://${c.req.header('host')}`) && (origin === undefined || isLocal(origin));
    if (!allowed) return c.json({ error: 'Only local requests are allowed.' }, 403);
    await next();
  });

  app.get('/api/entries', (c) => c.json(entries.list()));

  app.post('/api/entries', async (c) => {
    const input = await readBody(c, newEntrySchema);
    if (!input) return badRequest(c);
    return c.json(entries.create(input), 201);
  });

  app.get('/api/entries/:id{[0-9]+}', (c) => {
    const entry = entries.get(Number(c.req.param('id')));
    return entry ? c.json(entry) : notFound(c);
  });

  app.patch('/api/entries/:id{[0-9]+}', async (c) => {
    const changes = await readBody(c, changesSchema);
    if (!changes) return badRequest(c);
    if (changes.artwork_id && !entries.hasArtwork(changes.artwork_id)) {
      return c.json({ error: 'That artwork is not in the index.' }, 400);
    }
    const entry = entries.update(Number(c.req.param('id')), changes);
    return entry ? c.json(entry) : notFound(c);
  });

  app.delete('/api/entries/:id{[0-9]+}', (c) =>
    entries.remove(Number(c.req.param('id'))) ? c.body(null, 204) : notFound(c),
  );

  app.post('/api/suggest', async (c) => {
    const input = await readBody(c, suggestSchema);
    if (!input) return badRequest(c);
    const entry = entries.get(input.entry_id);
    if (!entry) return notFound(c);
    const text = `${entry.title}\n\n${entry.body}`.trim();
    if (!text) return c.json({ error: 'The entry is empty.' }, 400);

    const ask = createAi();
    const exclude = new Set(input.exclude);
    const artworks = getArtworks().filter((artwork) => !exclude.has(artwork.id));
    const { picks } = await suggest(text, { artworks, embedText: await getEmbedder(), ask });
    entries.keepSuggestions(entry.id, picks);
    return c.json({ picks });
  });

  app.notFound(notFound);

  app.onError((err, c) => {
    if (err instanceof AiError) return c.json({ error: err.message }, 502);
    if (err instanceof IndexTooSmallError) return c.json({ error: err.message }, 503);
    // Messages of unexpected errors can quote entry text, so only the type and location are logged.
    const frames = err.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? [];
    console.error([`${c.req.method} ${c.req.path} failed: ${err.name}`, ...frames.slice(0, 5)].join('\n'));
    return c.json({ error: 'Something went wrong on the server.' }, 500);
  });

  return app;
}

const badRequest = (c) => c.json({ error: 'Invalid request.' }, 400);
const notFound = (c) => c.json({ error: 'Not found.' }, 404);

function isLocal(url) {
  return URL.canParse(url) && LOCAL_HOSTS.has(new URL(url).hostname);
}

/** Returns the validated JSON body, or null. */
async function readBody(c, schema) {
  const json = await c.req.json().catch(() => undefined);
  const result = schema.safeParse(json);
  return result.success ? result.data : null;
}

/** Keeps the artworks in memory until another process, such as build-index, changes the database. */
function cacheArtworks(db) {
  let version;
  let artworks;
  return () => {
    const current = db.pragma('data_version', { simple: true });
    if (current !== version) {
      artworks = loadArtworks(db);
      version = current;
    }
    return artworks;
  };
}

/** Runs `load` once, but tries again after a failure. */
function cachePromise(load) {
  let promise;
  return () => {
    promise ??= load().catch((err) => {
      promise = undefined;
      throw err;
    });
    return promise;
  };
}
