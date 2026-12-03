import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDb } from '../scripts/db.js';
import { AiError } from './ai.js';
import { createApp } from './app.js';

function setup({ artworkCount = 100, createAi = () => fakeAsk } = {}) {
  const db = openDb(':memory:');
  const insert = db.prepare(`
    INSERT INTO artworks VALUES (?, ?, 'Work', 'Someone', '1880', 'Paintings', '', '',
      '', 'https://example.org/small.jpg', 'https://example.org/object', ?)`);
  for (let i = 1; i <= artworkCount; i++) {
    const vector = Float32Array.of(Math.cos(i / 100), Math.sin(i / 100));
    insert.run(i, 1000 + i, Buffer.from(vector.buffer));
  }
  const app = createApp({ db, loadEmbedder: async () => async () => Float32Array.of(1, 0), createAi });
  const send = async (method, path, body, headers = {}) => {
    const response = await app.request(`http://localhost${path}`, {
      method,
      headers: { host: 'localhost:3001', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, data: text ? JSON.parse(text) : null };
  };
  return { db, send };
}

// Answers the phrases question, then picks the first candidate of each slot.
async function fakeAsk({ prompt, schema }) {
  if (!prompt.includes('<candidates')) return schema.parse({ literal: 'a', mood: 'b', wildcard: 'c' });
  const first = (slot) => prompt.match(new RegExp(`<candidates slot="${slot}"[^>]*>\\n(\\d+):`))[1];
  return schema.parse(
    Object.fromEntries(['literal', 'mood', 'wildcard'].map((slot) => [slot, { id: first(slot), reason: 'x' }])),
  );
}

test('creates, lists, edits and deletes entries', async () => {
  const { send } = setup();
  const created = await send('POST', '/api/entries', { title: 'Regn', body: 'Jag gick hem i regnet.' });
  assert.equal(created.status, 201);
  assert.equal(created.data.artwork, null);
  const path = `/api/entries/${created.data.id}`;

  const edited = await send('PATCH', path, { title: 'Rain' });
  assert.equal(edited.data.title, 'Rain');
  assert.equal(edited.data.body, 'Jag gick hem i regnet.');
  assert.deepEqual((await send('GET', '/api/entries')).data, [edited.data]);

  assert.equal((await send('DELETE', path)).status, 204);
  assert.equal((await send('GET', path)).status, 404);
  assert.equal((await send('PATCH', path, { title: 'x' })).status, 404);
  assert.equal((await send('DELETE', path)).status, 404);
});

test('sets and clears a cover, and drops it when the artwork leaves the index', async () => {
  const { db, send } = setup();
  const { data: entry } = await send('POST', '/api/entries', { body: 'text' });
  const path = `/api/entries/${entry.id}`;

  const covered = (await send('PATCH', path, { artwork_id: 5 })).data;
  assert.equal(covered.artwork.met_object_id, 1005);
  assert.equal('embedding' in covered.artwork, false);
  assert.equal(covered.updated_at, entry.updated_at);
  assert.equal((await send('PATCH', path, { artwork_id: 999 })).status, 400);
  assert.equal((await send('PATCH', path, { artwork_id: null })).data.artwork, null);

  await send('PATCH', path, { artwork_id: 5 });
  db.exec('DELETE FROM artworks WHERE id = 5');
  assert.equal((await send('GET', path)).data.artwork, null);
});

test('rejects invalid bodies', async () => {
  const { send } = setup();
  assert.equal((await send('POST', '/api/entries', 'not json')).status, 400);
  assert.equal((await send('POST', '/api/entries', { title: 1 })).status, 400);
  assert.equal((await send('POST', '/api/suggest', {})).status, 400);
});

test('suggests three artworks, and leaves out the ones already shown', async () => {
  const { send } = setup();
  const { data: entry } = await send('POST', '/api/entries', { body: 'text' });
  const first = await send('POST', '/api/suggest', { entry_id: entry.id });
  assert.equal(first.status, 200);
  const shown = first.data.picks.map((pick) => pick.artwork.id);
  assert.equal(new Set(shown).size, 3);

  const second = await send('POST', '/api/suggest', { entry_id: entry.id, exclude: shown });
  assert.equal(second.data.picks.length, 3);
  assert.ok(second.data.picks.every((pick) => !shown.includes(pick.artwork.id)));
});

test('keeps all suggestions until a cover is chosen', async () => {
  const { db, send } = setup();
  const { data: entry } = await send('POST', '/api/entries', { body: 'text' });
  const path = `/api/entries/${entry.id}`;
  const suggest = async (exclude) => (await send('POST', '/api/suggest', { entry_id: entry.id, exclude })).data.picks;
  const stored = async () => (await send('GET', path)).data.suggestions;
  assert.deepEqual(await stored(), []);

  const first = await suggest([]);
  assert.deepEqual(await stored(), first);
  const second = await suggest(first.map((pick) => pick.artwork.id));
  assert.deepEqual(await stored(), [...first, ...second]);
  await send('PATCH', path, { title: 'edited' });
  assert.deepEqual(await stored(), [...first, ...second]);

  await send('PATCH', path, { artwork_id: second[0].artwork.id });
  assert.deepEqual(await stored(), []);
  await suggest([]);
  assert.deepEqual(await stored(), []);

  await send('PATCH', path, { artwork_id: null });
  await suggest([]);
  await send('DELETE', path);
  assert.equal(db.prepare('SELECT count(*) FROM suggestions').pluck().get(), 0);
});

test('explains why suggestions are not possible', async () => {
  const { send } = setup({ artworkCount: 0 });
  const { data: empty } = await send('POST', '/api/entries', { body: '  ' });
  const { data: entry } = await send('POST', '/api/entries', { body: 'text' });
  assert.equal((await send('POST', '/api/suggest', { entry_id: 999 })).status, 404);
  assert.equal((await send('POST', '/api/suggest', { entry_id: empty.id })).status, 400);
  assert.equal((await send('POST', '/api/suggest', { entry_id: entry.id })).status, 503);

  const noKey = setup({ createAi: () => { throw new AiError('key is missing'); } });
  const { data: other } = await noKey.send('POST', '/api/entries', { body: 'text' });
  assert.deepEqual(await noKey.send('POST', '/api/suggest', { entry_id: other.id }), {
    status: 502,
    data: { error: 'key is missing' },
  });
});

test('never logs or returns the message of an unexpected error', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const { send } = setup({ createAi: () => { throw new Error('secret\nentry text'); } });
  const { data: entry } = await send('POST', '/api/entries', { body: 'text' });
  const { status, data } = await send('POST', '/api/suggest', { entry_id: entry.id });
  assert.equal(status, 500);
  assert.doesNotMatch(JSON.stringify(data), /secret|entry text/);
  assert.equal(log.mock.callCount(), 1);
  assert.doesNotMatch(log.mock.calls[0].arguments.join(' '), /secret|entry text/);
});

test('refuses requests from other websites', async () => {
  const { send } = setup();
  const status = async (headers) => (await send('GET', '/api/entries', undefined, headers)).status;
  assert.equal(await status({ origin: 'http://localhost:5173' }), 200);
  assert.equal(await status({ origin: 'https://evil.example' }), 403);
  assert.equal(await status({ origin: 'null' }), 403);
  assert.equal(await status({ host: 'evil.example:3001' }), 403);
});
