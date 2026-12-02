import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiError, createAi } from './ai.js';
import { findCandidates, rank, suggest } from './match.js';

// Artwork 1 points straight at [1, 0]; higher ids turn steadily away from it.
const artworks = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1,
  title: `Work ${i + 1}`,
  artist: 'Someone',
  date: '1880',
  classification: 'Paintings',
  vector: Float32Array.of(Math.cos(i / 100), Math.sin(i / 100)),
}));
const query = Float32Array.of(1, 0);

test('ranks by similarity', () => {
  assert.deepEqual(rank(artworks, query).slice(0, 3).map((a) => a.id), [1, 2, 3]);
});

test('never offers an artwork in two slots, and takes the wildcard from further down', () => {
  const found = findCandidates(artworks, { literal: query, mood: query, wildcard: query });
  const ids = Object.values(found).flat().map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(found.literal[0].id, 1);
  assert.equal(found.wildcard[0].id, 12 + 12 + 20 + 1);
});

test('reports an index that is too small', () => {
  const queries = { literal: query, mood: query, wildcard: query };
  assert.throws(() => findCandidates(artworks.slice(0, 30), queries), /too small/);
});

test('returns three different picks, and rejects ids that were not candidates', async () => {
  let calls = 0;
  const ask = async ({ schema }) => {
    if (++calls === 1) return schema.parse({ literal: 'a', mood: 'b', wildcard: 'c' });
    const answer = {
      literal: { id: '2', reason: 'x' },
      mood: { id: '13', reason: 'y' },
      wildcard: { id: '45', reason: 'z' },
    };
    assert.equal(schema.safeParse({ ...answer, literal: { id: '99', reason: 'x' } }).success, false);
    return schema.parse(answer);
  };
  const { picks } = await suggest('entry', { artworks, embedText: async () => query, ask });
  assert.deepEqual(picks.map((p) => [p.slot, p.artwork.id]), [['literal', 2], ['mood', 13], ['wildcard', 45]]);
  assert.equal('vector' in picks[0].artwork, false);
});

test('explains a missing key or unknown provider', () => {
  assert.throws(() => createAi({}), /ANTHROPIC_API_KEY is missing/);
  assert.throws(() => createAi({ AI_PROVIDER: 'openai', ANTHROPIC_API_KEY: 'x' }), /OPENAI_API_KEY is missing/);
  assert.throws(() => createAi({ AI_PROVIDER: 'other' }), AiError);
});
