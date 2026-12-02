// Tries the matching on one entry and prints the three picks.
//
//   npm run match -- path/to/entry.txt
import { readFileSync } from 'node:fs';
import { AiError, createAi } from '../server/ai.js';
import { loadArtworks, suggest } from '../server/match.js';
import { loadTextEmbedder } from './clip.js';
import { openDb } from './db.js';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run match -- path/to/entry.txt');
  process.exit(1);
}

try {
  const entry = readFileSync(file, 'utf8').trim();
  if (!entry) throw new AiError('The entry is empty.');
  const ask = createAi();
  const db = openDb();
  const artworks = loadArtworks(db);
  db.close();

  const { phrases, picks } = await suggest(entry, { artworks, embedText: await loadTextEmbedder(), ask });
  console.log(`Searched ${artworks.length} artworks from The Metropolitan Museum of Art.`);
  for (const { slot, reason, artwork } of picks) {
    console.log(`\n${slot.toUpperCase()}  (searched for: ${phrases[slot]})`);
    console.log(`  ${artwork.title}, ${artwork.artist}, ${artwork.date || 'undated'}`);
    console.log(`  ${reason}`);
    console.log(`  ${artwork.object_url}`);
    console.log(`  ${artwork.image_url_small}`);
  }
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
