import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));

export function openDb(file = `${DATA_DIR}journal.db`) {
  mkdirSync(DATA_DIR, { recursive: true });
  const db = new Database(file);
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

    -- Timestamps are ISO 8601 in UTC. If an artwork leaves the index, its entries lose their cover.
    CREATE TABLE IF NOT EXISTS entries (
      id         INTEGER PRIMARY KEY,
      title      TEXT NOT NULL,
      body       TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      artwork_id INTEGER REFERENCES artworks(id) ON DELETE SET NULL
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
