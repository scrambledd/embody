// Moves the art index between computers without the journal, which lives in the same database.
//
//   npm run export-index   data/journal.db -> art-index/art-index.db (committed: holds no entries)
//   npm run import-index   art-index/art-index.db -> data/journal.db (keeps entries and their covers)
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { DATA_DIR, openDb } from './db.js';

const INDEX_DIR = fileURLToPath(new URL('../art-index/', import.meta.url));

const COLUMNS = [
  'met_object_id', 'title', 'artist', 'date', 'classification', 'department',
  'credit_line', 'image_url', 'image_url_small', 'object_url', 'embedding',
];

/** Writes a new file with only the artworks and the import progress. Returns the number of artworks. */
export function exportIndex(journalFile, indexFile) {
  // Always a new file: in a copy of the journal, deleted entries could still be readable.
  rmSync(indexFile, { force: true });
  const db = new Database(indexFile);
  try {
    db.prepare('ATTACH ? AS journal').run(journalFile);
    db.exec(`
      BEGIN;
      CREATE TABLE artworks AS SELECT ${COLUMNS} FROM journal.artworks ORDER BY met_object_id;
      CREATE TABLE import_queue AS SELECT met_object_id, kind, status FROM journal.import_queue;
      COMMIT;
    `);
    return db.prepare('SELECT count(*) FROM artworks').pluck().get();
  } finally {
    db.close();
  }
}

/**
 * Adds new artworks and updates known ones. Nothing is removed, and known artworks keep their id,
 * so covers stay. Returns the number of artworks afterwards.
 */
export function importIndex(db, indexFile) {
  db.prepare('ATTACH ? AS idx').run(indexFile);
  try {
    db.transaction(() => {
      db.exec(`
        INSERT INTO main.artworks (${COLUMNS}) SELECT ${COLUMNS} FROM idx.artworks WHERE true
          ON CONFLICT (met_object_id) DO UPDATE SET ${COLUMNS.slice(1).map((name) => `${name} = excluded.${name}`)};

        -- So that build-index continues where the index stopped.
        INSERT INTO main.import_queue (met_object_id, kind, status)
          SELECT met_object_id, kind, status FROM idx.import_queue WHERE true
          ON CONFLICT (met_object_id) DO UPDATE SET status = 'done' WHERE excluded.status = 'done';
      `);
    })();
  } finally {
    db.exec('DETACH idx');
  }
  return db.prepare('SELECT count(*) FROM artworks').pluck().get();
}

if (import.meta.main) {
  const journalFile = `${DATA_DIR}journal.db`;
  const indexFile = `${INDEX_DIR}art-index.db`;
  const command = process.argv[2];
  if (command === 'export' && existsSync(journalFile)) {
    mkdirSync(INDEX_DIR, { recursive: true });
    console.log(`Wrote ${exportIndex(journalFile, indexFile)} artworks to art-index/art-index.db. It holds no journal entries.`);
  } else if (command === 'import' && existsSync(indexFile)) {
    const db = openDb();
    console.log(`The index now has ${importIndex(db, indexFile)} artworks.`);
    db.close();
  } else {
    console.error(command === 'export' ? 'There is no data/journal.db to export from.' : 'art-index/art-index.db is missing.');
    process.exitCode = 1;
  }
}
