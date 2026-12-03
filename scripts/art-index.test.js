import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import Database from 'better-sqlite3';
import { exportIndex, importIndex } from './art-index.js';
import { openDb } from './db.js';

const addArtwork = (db, id, metId, title) => {
  db.prepare(`INSERT INTO artworks VALUES (?, ?, ?, 'Someone', '', 'Prints', '', '', '', 'small', 'object', x'00')`).run(id, metId, title);
  db.prepare(`INSERT OR REPLACE INTO import_queue VALUES (?, 'Prints', 'done')`).run(metId);
};

test('exports artworks without any journal text, and imports them without losing covers', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'embody-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const indexFile = join(dir, 'art-index.db');

  const source = openDb(join(dir, 'source.db'));
  addArtwork(source, 1, 1001, 'New title');
  addArtwork(source, 2, 1002, 'Another');
  source.exec(`
    INSERT INTO import_queue VALUES (1003, 'Prints', 'pending');
    INSERT INTO entries VALUES (1, 'private-title', 'private-body', '', '', 1);
    INSERT INTO suggestions VALUES (1, 1, 'private-slot', 2);
  `);
  assert.equal(exportIndex(join(dir, 'source.db'), indexFile), 2);
  source.close();

  const index = new Database(indexFile, { readonly: true });
  const tables = index.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").pluck().all();
  index.close();
  assert.deepEqual(tables, ['artworks', 'import_queue']);
  assert.equal(readFileSync(indexFile).includes('private-'), false);

  // Another journal, where the same artwork has another id and is a cover.
  const target = openDb(join(dir, 'target.db'));
  addArtwork(target, 7, 1001, 'Old title');
  addArtwork(target, 8, 1009, 'Only here');
  target.exec("INSERT INTO entries VALUES (1, 'mine', 'text', '', '', 7)");
  for (let i = 0; i < 2; i++) assert.equal(importIndex(target, indexFile), 3);
  assert.deepEqual(
    target.prepare('SELECT e.title AS entry, a.id, a.title FROM entries e JOIN artworks a ON a.id = e.artwork_id').all(),
    [{ entry: 'mine', id: 7, title: 'New title' }],
  );
  assert.deepEqual(
    target.prepare('SELECT met_object_id, status FROM import_queue ORDER BY 1').raw().all(),
    [[1001, 'done'], [1002, 'done'], [1003, 'pending'], [1009, 'done']],
  );
  target.close();
});
