import { useRef, useState } from 'react';
import { getSuggestions, updateEntry } from './api.js';
import { Artwork, Cover } from './Artwork.jsx';

/** The art below the text. `entry` is undefined until a new entry has been saved. */
export default function Suggestions({ entry, canSearch, saveText, onCover }) {
  // Suggestions from an earlier visit, which the server keeps until a cover is chosen.
  const [picks, setPicks] = useState(entry?.suggestions ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmingId, setConfirmingId] = useState(null);
  const shown = useRef(new Set([entry, ...picks].flatMap((item) => item?.artwork?.id ?? [])));

  async function load() {
    setLoading(true);
    setError('');
    try {
      const { ok, id } = await saveText();
      if (!ok) return; // the editor shows why
      const result = await getSuggestions(id, [...shown.current]);
      for (const { artwork } of result.picks) shown.current.add(artwork.id);
      setPicks((earlier) => [...earlier, ...result.picks]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function selectCover(artwork) {
    setError('');
    try {
      onCover(await updateEntry(entry.id, { artwork_id: artwork.id }));
      setConfirmingId(null);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section className="suggestions" aria-label="Art for this entry">
      {entry?.artwork && <Cover artwork={entry.artwork} />}
      {picks.length > 0 && (
        <div className="picks">
          {picks.map(({ slot, artwork }) => (
            <figure key={artwork.id}>
              <Artwork artwork={artwork} />
              <p className="slot">{slot}</p>
              <div className="select-cover">
                {artwork.id === entry?.artwork?.id ? (
                  <span className="grey">selected as cover</span>
                ) : confirmingId === artwork.id ? (
                  <>
                    <button type="button" onClick={() => selectCover(artwork)}>[yes, select cover]</button>{' '}
                    <button type="button" onClick={() => setConfirmingId(null)}>[cancel]</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmingId(artwork.id)}>[select cover]</button>
                )}
              </div>
            </figure>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p className="grey" role="status">looking for art...</p>
      ) : (
        <button type="button" onClick={load} disabled={!canSearch}>
          {picks.length > 0 || entry?.artwork ? '[more suggestions]' : '[find art]'}
        </button>
      )}
    </section>
  );
}
