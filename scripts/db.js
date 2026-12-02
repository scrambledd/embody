import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

export function openDb() {
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(`${DATA_DIR}journal.db`);
  db.pragma('journal_mode = WAL');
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

    -- Import progress. 'failed' objects are retried on the next run.
    CREATE TABLE IF NOT EXISTS import_queue (
      met_object_id INTEGER PRIMARY KEY,
      kind          TEXT NOT NULL,
      status        TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'done', 'skipped', 'failed'))
    );
  `);
  return db;
}
