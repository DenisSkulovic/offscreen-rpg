import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package is CommonJS, so it is read with require to see only its own names.
const require = createRequire(import.meta.url);

test('TV-25 the root exposes exactly the eleven runtime names', () => {
  const api = require('@offscreen/text-versioning');
  assert.deepEqual(Object.keys(api).sort(), [
    'CHAIN_POLICY',
    'CodecBusyError',
    'CorruptContentError',
    'MAX_TEXT_BYTES',
    'acceptDelta',
    'decodeChain',
    'decodeFrom',
    'deltaAllowed',
    'digestOf',
    'encodeDelta',
    'encodeFull',
  ]);
});

test('TV-43 the store entry exposes exactly its six operations', () => {
  const api = require('@offscreen/text-versioning/store');
  assert.deepEqual(Object.keys(api).sort(), [
    'eraseScope',
    'liveTextsByDigest',
    'prepareText',
    'putTexts',
    'readTexts',
    'scopeErased',
  ]);
});

test('TV-44 the db entry exposes exactly the two tables', () => {
  const api = require('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(api).sort(), ['storedText', 'textScope']);
});

test('TV-16 a CommonJS consumer can require the db and store entries', () => {
  const db = require('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(db).sort(), ['storedText', 'textScope']);
  const store = require('@offscreen/text-versioning/store');
  assert.equal(typeof store.putTexts, 'function');
  assert.equal(typeof store.readTexts, 'function');
});

test('TV-16 an ES-module consumer imports the named exports of every entry', async () => {
  const { CorruptContentError, digestOf } =
    await import('@offscreen/text-versioning');
  const { putTexts, readTexts } =
    await import('@offscreen/text-versioning/store');
  const { storedText } = await import('@offscreen/text-versioning/db');
  assert.equal(typeof CorruptContentError, 'function');
  assert.equal(typeof digestOf, 'function');
  assert.equal(typeof putTexts, 'function');
  assert.equal(typeof readTexts, 'function');
  assert.ok(storedText);
});
