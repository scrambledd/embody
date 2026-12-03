import { useEffect, useState } from 'react';
import { Cover } from './Artwork.jsx';
import { getEntries } from './api.js';
import { formatDate, groupByMonth } from './dates.js';

export default function EntryList() {
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    getEntries().then(
      (loaded) => current && setEntries(loaded),
      (err) => current && setError(err.message),
    );
    return () => {
      current = false;
    };
  }, []);

  return (
    <main>
      <header className="right">
        <a href="#/new">[new entry]</a>
      </header>
      {error && <p role="alert">{error}</p>}
      {entries?.length === 0 && <p className="grey">No entries yet.</p>}
      {groupByMonth(entries ?? []).map((group) => (
        <section key={group.label}>
          <h1>{group.label}</h1>
          {group.entries.map((entry) => (
            <article key={entry.id}>
              {entry.artwork && <Cover artwork={entry.artwork} />}
              <a className="entry" href={`#/entries/${entry.id}`}>
                {entry.title.trim() && <h2>{entry.title}</h2>}
                <time className="grey" dateTime={entry.created_at}>
                  {formatDate(entry.created_at)}
                </time>
                <p className="text">{entry.body}</p>
              </a>
            </article>
          ))}
        </section>
      ))}
    </main>
  );
}
