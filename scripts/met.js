import { Readable } from 'node:stream';
import { parse } from 'csv-parse';

const CSV_URL = 'https://media.githubusercontent.com/media/metmuseum/openaccess/master/MetObjects.csv';
const OBJECT_URL = 'https://collectionapi.metmuseum.org/public/collection/v1/objects/';
const TIMEOUT_MS = 30_000;

const KINDS = new Map([
  ['Paintings', 'painting'],
  ['Paintings-Panels', 'painting'],
  ['Paintings-Fresco', 'painting'],
  ['Drawings', 'drawing'],
  ['Prints', 'print'],
  ['Photographs', 'photograph'],
  // Left out on purpose: Sculpture-Architectural, Sculpture-Miniature, reproductions and casts.
  ...[
    'Sculpture', 'Stone Sculpture', 'Stone-Sculpture', 'Wood-Sculpture', 'Metal-Sculpture', 'Ceramics-Sculpture',
    'Sculpture-Stone', 'Sculpture-Wood', 'Sculpture-Bronze', 'Sculpture-Marble', 'Sculpture-Alabaster',
    'Sculpture-Plaster', 'Sculpture-Terracotta',
  ].map((name) => [name, 'sculpture']),
]);

// The American Wing leaves `classification` empty, so its works are recognised by object name.
const KINDS_BY_OBJECT_NAME = new Map([
  ['Painting', 'painting'],
  ['Painting, miniature', 'painting'],
  ['Watercolor', 'drawing'],
  ['Drawing', 'drawing'],
  ['Print', 'print'],
  ['Photograph', 'photograph'],
  ['Sculpture', 'sculpture'],
]);

/**
 * Returns the kind of artwork, or null if it doesn't belong in the index.
 * Every part of a combined classification must be wanted, which leaves out
 * e.g. "Prints|Ephemera" (trade cards) and "Books|Prints".
 */
export function artworkKind(classification, objectName) {
  if (!classification) return KINDS_BY_OBJECT_NAME.get(objectName) ?? null;
  const kinds = classification.split('|').map((part) => KINDS.get(part.trim()));
  return kinds.every(Boolean) ? kinds[0] : null;
}

/** The licensing rule. Nothing enters the index without passing this on the live API record. */
export function isIndexable(object) {
  return (
    object.isPublicDomain === true &&
    typeof object.primaryImageSmall === 'string' &&
    object.primaryImageSmall.trim() !== '' &&
    artworkKind(object.classification, object.objectName) !== null
  );
}

/** The Met's bot protection (or rate limit) refused us. Stop and try again later. */
export class BlockedError extends Error {}

async function get(url, expectedType) {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const type = res.headers.get('content-type') ?? '';
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  // Block pages are HTML, sometimes served with status 200.
  if (res.status === 403 || res.status === 429 || type.includes('text/html')) {
    await res.body?.cancel();
    throw new BlockedError(`${new URL(url).host} refused the request (HTTP ${res.status})`);
  }
  if (!res.ok || !type.includes(expectedType)) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status} (${type || 'no content type'})`);
  }
  return res;
}

/** Returns the object record, or null if the Met no longer has it. */
export async function fetchObject(id) {
  const res = await get(OBJECT_URL + id, 'application/json');
  return res && res.json();
}

/** Returns the image as a Blob, or null if it doesn't exist. */
export async function fetchImage(url) {
  const res = await get(url, 'image/');
  return res && res.blob();
}

/** Streams the Open Access CSV and returns public-domain works of the kinds we index. */
export async function fetchCandidates() {
  const res = await fetch(CSV_URL);
  if (!res.ok) throw new Error(`Could not download the Met Open Access CSV (HTTP ${res.status})`);

  const candidates = [];
  const body = Readable.fromWeb(res.body);
  const rows = parse({ columns: true, bom: true });
  body.on('error', (err) => rows.destroy(err));
  for await (const row of body.pipe(rows)) {
    if (row['Is Public Domain'] !== 'True') continue;
    const kind = artworkKind(row['Classification'], row['Object Name']);
    if (kind) candidates.push({ id: Number(row['Object ID']), kind });
  }
  return candidates;
}
