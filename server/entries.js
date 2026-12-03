// Reads and writes journal entries. Each returned entry carries its cover as `artwork`, or null,
// and while it has no cover, all its `suggestions` as [{ slot, reason, artwork }].
const ARTWORK_COLUMNS = `id, met_object_id, title, artist, date, classification, department,
  credit_line, image_url, image_url_small, object_url`;

export function createEntries(db) {
  const selectAll = db.prepare('SELECT * FROM entries ORDER BY created_at DESC, id DESC');
  const selectOne = db.prepare('SELECT * FROM entries WHERE id = ?');
  const selectArtwork = db.prepare(`SELECT ${ARTWORK_COLUMNS} FROM artworks WHERE id = ?`);
  const insert = db.prepare(
    'INSERT INTO entries (title, body, created_at, updated_at) VALUES (@title, @body, @now, @now)',
  );
  const save = db.prepare(
    `UPDATE entries SET title = @title, body = @body, updated_at = @updated_at, artwork_id = @artwork_id
     WHERE id = @id`,
  );
  const remove = db.prepare('DELETE FROM entries WHERE id = ?');
  const selectSuggestions = db.prepare(
    'SELECT slot, reason, artwork_id FROM suggestions WHERE entry_id = ? ORDER BY id',
  );
  const insertSuggestion = db.prepare(
    'INSERT OR IGNORE INTO suggestions (entry_id, slot, reason, artwork_id) VALUES (?, ?, ?, ?)',
  );
  const clearSuggestions = db.prepare('DELETE FROM suggestions WHERE entry_id = ?');

  const withArtwork = ({ artwork_id, ...entry }) => ({
    ...entry,
    artwork: artwork_id === null ? null : selectArtwork.get(artwork_id),
    suggestions: selectSuggestions
      .all(entry.id)
      .map(({ artwork_id: id, ...pick }) => ({ ...pick, artwork: selectArtwork.get(id) })),
  });
  const get = (id) => {
    const row = selectOne.get(id);
    return row && withArtwork(row);
  };

  return {
    list: () => selectAll.all().map(withArtwork),
    get,
    hasArtwork: (id) => selectArtwork.get(id) !== undefined,
    create({ title, body }) {
      const { lastInsertRowid } = insert.run({ title, body, now: new Date().toISOString() });
      return get(lastInsertRowid);
    },
    /** Changes only the given fields. Choosing a cover doesn't count as editing the text. */
    update: db.transaction((id, changes) => {
      const row = selectOne.get(id);
      if (!row) return undefined;
      const next = { ...row, ...changes };
      if (next.title !== row.title || next.body !== row.body) next.updated_at = new Date().toISOString();
      save.run(next);
      if (next.artwork_id !== null) clearSuggestions.run(id);
      return get(id);
    }),
    /** Adds to the stored suggestions. Does nothing if the entry has a cover or was deleted meanwhile. */
    keepSuggestions: db.transaction((id, picks) => {
      const row = selectOne.get(id);
      if (!row || row.artwork_id !== null) return;
      for (const { slot, reason, artwork } of picks) insertSuggestion.run(id, slot, reason, artwork.id);
    }),
    remove: (id) => remove.run(id).changes > 0,
  };
}
