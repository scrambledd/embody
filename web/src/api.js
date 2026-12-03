// Calls the local server. Errors have a message that can be shown as it is.

// Changes run one at a time, and reads wait for them, so the list never shows an old version
// of an entry that is still being saved.
let changes = Promise.resolve();
function change(run) {
  const result = changes.then(run);
  changes = result.catch(() => {});
  return result;
}

export const getEntries = () => changes.then(() => read('/entries'));
export const getEntry = (id) => changes.then(() => read(`/entries/${id}`));
export const updateEntry = (id, fields) => change(() => request('PATCH', `/entries/${id}`, fields));
export const getSuggestions = (id, exclude) => request('POST', '/suggest', { entry_id: id, exclude });

/** Whether there is no text at all. Such a new entry is never kept. */
export const isBlank = ({ title, body }) => !`${title}${body}`.trim();

/**
 * Saves and deletes one entry. `save(text)` creates it the first time there is text and returns its id;
 * `remove()` does nothing if it was never created.
 */
export function createSaver(entry, onCreate) {
  let id = entry?.id;
  let saved = { title: entry?.title ?? '', body: entry?.body ?? '' };
  const save = ({ title, body }) =>
    change(async () => {
      if (title === saved.title && body === saved.body) return id;
      if (id === undefined) {
        if (isBlank({ title, body })) return undefined;
        const created = await request('POST', '/entries', { title, body });
        id = created.id;
        onCreate(created);
      } else {
        await request('PATCH', `/entries/${id}`, { title, body });
      }
      saved = { title, body };
      return id;
    });
  const remove = () =>
    change(async () => {
      if (id !== undefined) await request('DELETE', `/entries/${id}`);
      id = undefined;
    });
  return { save, remove };
}

// With `npm run dev` the page can open a few seconds before the server is ready.
async function read(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request('GET', path);
    } catch (err) {
      if (!(err instanceof UnreachableError) || attempt === 6) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

class UnreachableError extends Error {
  constructor() {
    super('Could not reach the Embody server. Is it running?');
  }
}

async function request(method, path, data) {
  const body = data && JSON.stringify(data);
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      body,
      headers: body && { 'Content-Type': 'application/json' },
      // Lets a save finish while the tab closes. Browsers only allow this for up to 64 KB.
      keepalive: method !== 'GET' && path !== '/suggest' && new Blob([body ?? '']).size < 60_000,
    });
  } catch {
    throw new UnreachableError();
  }
  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  // Vite's proxy answers without JSON when the server is down.
  if (!result) throw new UnreachableError();
  if (!response.ok) throw new Error(result.error);
  return result;
}
