import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { openDb } from './db.js';

test('upgrades the first suggestions table without losing its rows', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'embody-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'journal.db');

  openDb(file).close();
  const old = new Database(file);
  old.exec(`
    DROP TABLE suggestions;
    CREATE TABLE suggestions (
      entry_id   INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      slot       TEXT NOT NULL,
      reason     TEXT NOT NULL,
      artwork_id INTEGER NOT NULL REFERENCES artworks(id) ON DELETE CASCADE,
      PRIMARY KEY (entry_id, slot)
    );
    INSERT INTO entries VALUES (1, 'Title', 'Body', '2026-12-03', '2026-12-03', NULL);
    INSERT INTO artworks VALUES (5, 1005, 'Work', 'Someone', '', 'Prints', '', '', '', 'small', 'object', x'00');
    INSERT INTO suggestions VALUES (1, 'mood', 'because', 5);
  `);
  old.close();

  for (let i = 0; i < 2; i++) {
    const db = openDb(file);
    assert.deepEqual(db.prepare('SELECT * FROM suggestions').all(), [
      { id: 1, entry_id: 1, slot: 'mood', reason: 'because', artwork_id: 5 },
    ]);
    assert.equal(db.prepare('SELECT title FROM entries').pluck().get(), 'Title');
    db.close();
  }
});
