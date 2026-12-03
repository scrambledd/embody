import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

export function openDb(file = `${DATA_DIR}journal.db`) {
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.transaction(createTables).immediate(db);
  return db;
}

function createTables(db) {
  // The first version of this table only had room for three suggestions per entry.
  const columns = db.pragma('table_info(suggestions)').map((column) => column.name);
  const outdated = columns.length > 0 && !columns.includes('id');
  if (outdated) db.exec('ALTER TABLE suggestions RENAME TO old_suggestions');

  db.exec(`
    CREATE TABLE IF NOT EXISTS artworks (
      id              INTEGER PRIMARY KEY,
      met_object_id   INTEGER NOT NULL UNIQUE,
      title           TEXT NOT NULL,
      artist          TEXT NOT NULL,
      date            TEXT NOT NULL,
      classification  TEXT NOT NULL,
      department      TEXT NOT NULL,
      credit_line     TEXT NOT NULL,
      image_url       TEXT NOT NULL,
      image_url_small TEXT NOT NULL CHECK (image_url_small <> ''),
      object_url      TEXT NOT NULL,
      embedding       BLOB NOT NULL
    );

    -- Timestamps are ISO 8601 in UTC. If an artwork leaves the index, its entries lose their cover.
    CREATE TABLE IF NOT EXISTS entries (
      id         INTEGER PRIMARY KEY,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      artwork_id INTEGER REFERENCES artworks(id) ON DELETE SET NULL
    );

    -- All suggestions of an entry, oldest first, kept only until it gets a cover.
    CREATE TABLE IF NOT EXISTS suggestions (
      id         INTEGER PRIMARY KEY,
      entry_id   INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      slot       TEXT NOT NULL,
      artwork_id INTEGER NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
      UNIQUE (entry_id, artwork_id)
    );

    -- Import progress. 'failed' objects are retried on the next run.
    CREATE TABLE IF NOT EXISTS import_queue (
      met_object_id INTEGER PRIMARY KEY,
      kind          TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'done', 'skipped', 'failed'))
    );
  `);

  if (outdated) {
    db.exec(`
      INSERT INTO suggestions (entry_id, slot, artwork_id)
        SELECT entry_id, slot, artwork_id FROM old_suggestions ORDER BY entry_id, slot;
      DROP TABLE old_suggestions;
    `);
  }

  // Suggestions used to come with a reason written by the AI; the slot name is shown instead.
  if (db.pragma('table_info(suggestions)').some((column) => column.name === 'reason')) {
    db.exec('ALTER TABLE suggestions DROP COLUMN reason');
  }
}
