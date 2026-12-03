import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artworkKind, isIndexable } from './met.js';

const painting = {
  isPublicDomain: true,
  primaryImageSmall: 'https://images.metmuseum.org/x.jpg',
  classification: 'Paintings',
  objectName: 'Painting',
};

test('accepts a public-domain painting with an image', () => {
  assert.equal(isIndexable(painting), true);
});

test('rejects anything not explicitly public domain', () => {
  for (const isPublicDomain of [false, undefined, null, 'true', 1]) {
    assert.equal(isIndexable({ ...painting, isPublicDomain }), false);
  }
});

test('rejects works without a small image', () => {
  for (const primaryImageSmall of ['', ' ', undefined, null]) {
    assert.equal(isIndexable({ ...painting, primaryImageSmall }), false);
  }
});

test('keeps only paintings, drawings, prints, photographs and sculptures', () => {
  assert.equal(artworkKind('Prints', 'Print'), 'print');
  assert.equal(artworkKind('Photographs|Prints', ''), 'photograph');
  for (const sculpture of ['Sculpture', 'Stone Sculpture', 'Sculpture-Bronze']) {
    assert.equal(artworkKind(sculpture, 'Statue'), 'sculpture');
  }
  for (const other of ['Sculpture-Architectural', 'Sculpture-Miniature', 'Reproductions-Sculpture', 'Vases', 'Textiles-Printed', 'Prints|Ephemera', 'Books|Prints', 'Photographic Equipment']) {
    assert.equal(artworkKind(other, 'Painting'), null);
  }
});

test('falls back to the object name only when classification is empty', () => {
  assert.equal(artworkKind('', 'Watercolor'), 'drawing');
  assert.equal(artworkKind('', 'Sculpture'), 'sculpture');
  assert.equal(artworkKind('', 'Vase'), null);
  assert.equal(artworkKind(undefined, undefined), null);
});
