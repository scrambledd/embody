// Builds the art index in data/journal.db. Safe to stop and re-run: finished objects are skipped.
//
//   npm run build-index                  everything
//   npm run build-index -- --limit 500   only the first 500 objects in the queue
//   npm run build-index -- --refresh     first pick up changes from the Met's latest dataset
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { loadImageEmbedder } from './clip.js';
import { openDb } from './db.js';
import { BlockedError, fetchCandidates, fetchImage, fetchObject, isIndexable } from './met.js';

// The Met documents 80 requests/second, but its bot protection blocks far slower clients.
const MS_PER_OBJECT = 1000;
const MAX_FAILURES_IN_A_ROW = 10;

const { values: args } = parseArgs({
  options: { limit: { type: 'string' }, refresh: { type: 'boolean', default: false } },
});
const limit = args.limit === undefined ? -1 : Number(args.limit); // -1 means no limit in SQLite
if (args.limit !== undefined && !(Number.isInteger(limit) && limit > 0)) {
  console.error('--limit must be a positive whole number');
  process.exit(1);
}

const db = openDb();

if (args.refresh || db.prepare('SELECT count(*) FROM import_queue').pluck().get() === 0) {
  await updateQueue();
}

// Rotate between the kinds in a fixed, shuffled order, so a small import is varied
// and the same --limit always means the same objects.
const todo = db
  .prepare(
    `SELECT met_object_id FROM (
       SELECT met_object_id, status, rank, kind FROM (
         SELECT *, row_number() OVER (
           PARTITION BY kind ORDER BY (met_object_id * 2654435761) % 4294967296, met_object_id
         ) AS rank FROM import_queue
       ) ORDER BY rank, kind LIMIT ?
     ) WHERE status IN ('pending', 'failed') ORDER BY rank, kind`,
  )
  .pluck()
  .all(limit);

const setStatus = db.prepare('UPDATE import_queue SET status = ? WHERE met_object_id = ?');
const insertArtwork = db.prepare(`
  INSERT OR REPLACE INTO artworks
    (met_object_id, title, artist, date, classification, department,
     credit_line, image_url, image_url_small, object_url, embedding)
  VALUES
    (@met_object_id, @title, @artist, @date, @classification, @department,
     @credit_line, @image_url, @image_url_small, @object_url, @embedding)`);
const saveArtwork = db.transaction((artwork) => {
  insertArtwork.run(artwork);
  setStatus.run('done', artwork.met_object_id);
});

let stopping = false;
process.once('SIGINT', () => {
  stopping = true;
  console.log('\nStopping after the current object (Ctrl+C again to force)...');
});

const counts = { done: 0, skipped: 0, failed: 0 };
if (todo.length > 0) await importObjects();
else console.log('Nothing to import.');

const total = db.prepare('SELECT count(*) FROM artworks').pluck().get();
console.log(`Added ${counts.done}, skipped ${counts.skipped}, failed ${counts.failed}. Index now has ${total} artworks.`);
db.close();

async function importObjects() {
  console.log('Loading the CLIP model (downloaded on first run)...');
  const embedImage = await loadImageEmbedder();
  console.log(`Importing ${todo.length} objects, roughly ${Math.ceil((todo.length * MS_PER_OBJECT) / 60_000)} min or more...`);

  let failuresInARow = 0;
  for (const [i, id] of todo.entries()) {
    if (stopping) break;
    const nextStart = Date.now() + MS_PER_OBJECT;
    try {
      const result = await importObject(id, embedImage);
      counts[result]++;
      failuresInARow = 0;
    } catch (err) {
      if (err instanceof BlockedError) {
        console.error(`${err.message}. Progress is saved; wait a while, then run the same command again.`);
        process.exitCode = 1;
        break;
      }
      setStatus.run('failed', id);
      counts.failed++;
      console.warn(`Object ${id} failed: ${err.message}`);
      if (++failuresInARow >= MAX_FAILURES_IN_A_ROW) {
        console.error('Too many failures in a row, stopping. Progress is saved; run the same command again later.');
        process.exitCode = 1;
        break;
      }
    }
    if ((i + 1) % 25 === 0) console.log(`${i + 1}/${todo.length}`);
    await sleep(Math.max(0, nextStart - Date.now()));
  }
}

async function importObject(id, embedImage) {
  const object = await fetchObject(id);
  const image = object && isIndexable(object) ? await fetchImage(object.primaryImageSmall) : null;
  if (!image) {
    setStatus.run('skipped', id);
    return 'skipped';
  }
  const embedding = await embedImage(image);
  saveArtwork({
    met_object_id: id,
    title: object.title || 'Untitled',
    artist: object.artistDisplayName || 'Unknown artist',
    date: object.objectDate ?? '',
    classification: object.classification || object.objectName,
    department: object.department ?? '',
    credit_line: object.creditLine ?? '',
    image_url: object.primaryImage ?? '',
    image_url_small: object.primaryImageSmall,
    object_url: object.objectURL || `https://www.metmuseum.org/art/collection/search/${id}`,
    embedding: Buffer.from(embedding.buffer),
  });
  return 'done';
}

async function updateQueue() {
  console.log("Reading the Met's Open Access dataset (about 340 MB, not stored)...");
  const candidates = await fetchCandidates();
  // A broken or changed file must not wipe the index below.
  if (candidates.length < 10_000) {
    throw new Error(`Only ${candidates.length} candidates in the dataset; its format may have changed.`);
  }
  db.transaction(() => {
    db.exec('CREATE TEMP TABLE latest (id INTEGER PRIMARY KEY)');
    const addLatest = db.prepare('INSERT OR IGNORE INTO latest VALUES (?)');
    const enqueue = db.prepare('INSERT OR IGNORE INTO import_queue (met_object_id, kind) VALUES (?, ?)');
    for (const { id, kind } of candidates) {
      addLatest.run(id);
      enqueue.run(id, kind);
    }
    // Works the Met no longer lists as public domain must not stay in the index.
    db.exec(`
      DELETE FROM artworks WHERE met_object_id NOT IN (SELECT id FROM latest);
      DELETE FROM import_queue WHERE met_object_id NOT IN (SELECT id FROM latest);
      UPDATE import_queue SET status = 'pending' WHERE status = 'skipped';
      DROP TABLE latest;
    `);
  })();
  console.log(`${candidates.length} candidate artworks.`);
}
