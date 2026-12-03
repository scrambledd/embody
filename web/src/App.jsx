import { useEffect, useState } from 'react';
import Editor from './Editor.jsx';
import EntryList from './EntryList.jsx';
import { getEntry } from './api.js';

// Screens: #/ (list), #/new and #/entries/12. Using the address keeps the browser's back button working.
export default function App() {
  const [hash, setHash] = useState(window.location.hash);

  useEffect(() => {
    const update = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  if (hash === '#/new') return <Editor key="new" />;
  const id = hash.match(/^#\/entries\/(\d+)$/)?.[1];
  return id ? <ExistingEntry key={id} id={id} /> : <EntryList />;
}

function ExistingEntry({ id }) {
  const [entry, setEntry] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    getEntry(id).then(
      (loaded) => current && setEntry(loaded),
      (err) => current && setError(err.message),
    );
    return () => {
      current = false;
    };
  }, [id]);

  if (entry) return <Editor entry={entry} />;
  return (
    <main>
      <header>
        <a href="#/">[entries]</a>
      </header>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
