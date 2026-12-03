import { useEffect, useRef, useState } from 'react';
import { createSaver, isBlank } from './api.js';
import { formatDate } from './dates.js';
import Suggestions from './Suggestions.jsx';

const AUTOSAVE_MS = 800;

/** Without `entry` this is a new one, which is only kept if something is written. */
export default function Editor({ entry: initialEntry }) {
  const [entry, setEntry] = useState(initialEntry);
  const [text, setText] = useState({ title: initialEntry?.title ?? '', body: initialEntry?.body ?? '' });
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [startedAt] = useState(() => initialEntry?.created_at ?? new Date().toISOString());

  const deleted = useRef(false);
  const latest = useRef(text);
  const mounted = useRef(false);
  const [saver] = useState(() =>
    createSaver(initialEntry, (created) => {
      if (!mounted.current) return;
      setEntry(created);
      // So that reloading the page opens this entry. Doesn't trigger a screen change.
      window.history.replaceState(null, '', `#/entries/${created.id}`);
    }),
  );

  async function saveNow() {
    if (deleted.current) return { ok: false };
    try {
      const id = await saver.save(latest.current);
      setError('');
      return { ok: true, id };
    } catch (err) {
      setError(`Not saved. ${err.message}`);
      return { ok: false };
    }
  }

  useEffect(() => {
    latest.current = text;
    const timer = setTimeout(saveNow, AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const isEmptyNewEntry = () => !initialEntry && isBlank(latest.current);

  // Leaving in any way saves what is left, or drops a new entry whose text was erased again.
  useEffect(() => {
    mounted.current = true;
    const flush = () => {
      if (deleted.current) return;
      (isEmptyNewEntry() ? saver.remove() : saver.save(latest.current)).catch(() => {});
    };
    window.addEventListener('pagehide', flush);
    return () => {
      mounted.current = false;
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [saver]);

  // Warn before closing the tab while the last save has failed.
  useEffect(() => {
    if (!error) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [error]);

  async function leave() {
    if (isEmptyNewEntry()) await remove();
    else if ((await saveNow()).ok) window.location.hash = '#/';
  }

  async function remove() {
    deleted.current = true;
    try {
      await saver.remove();
      window.location.hash = '#/';
    } catch (err) {
      deleted.current = false;
      setError(`Not deleted. ${err.message}`);
    }
  }

  const edit = (field) => (event) => setText({ ...text, [field]: event.target.value });

  return (
    <main>
      <header className="editor-header">
        <button type="button" className="to-entries" onClick={leave}>[entries]</button>
        <time dateTime={startedAt}>{formatDate(startedAt)}</time>
        <span className="right">
          {confirming ? (
            <>
              <button type="button" onClick={remove}>[yes, delete]</button>{' '}
              <button type="button" onClick={() => setConfirming(false)}>[keep]</button>
            </>
          ) : (
            <button type="button" onClick={() => (isEmptyNewEntry() ? remove() : setConfirming(true))}>
              [delete]
            </button>
          )}{' '}
          <button type="button" className="gold" onClick={leave}>[done]</button>
        </span>
      </header>
      <input className="title" value={text.title} onChange={edit('title')} placeholder="Title" aria-label="Title" spellCheck={false} />
      <hr />
      {/* The hidden copy of the text in ::after makes the textarea as tall as its content. */}
      <div className={entry?.artwork ? 'grow compact' : 'grow'} data-text={text.body}>
        <textarea
          value={text.body}
          onChange={edit('body')}
          placeholder="start writing..."
          aria-label="Journal text"
          rows={1}
          spellCheck={false} // marks correct words as wrong when languages are mixed
          autoFocus={!initialEntry}
        />
      </div>
      {error && <p role="alert">{error}</p>}
      <Suggestions entry={entry} canSearch={!isBlank(text)} saveText={saveNow} onCover={setEntry} />
    </main>
  );
}
