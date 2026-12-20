import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('TV-25 the root exposes exactly the eleven runtime names', async () => {
  const api = await import('@offscreen/text-versioning');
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

test('TV-43 the store entry exposes exactly its six operations', async () => {
  const api = await import('@offscreen/text-versioning/store');
  assert.deepEqual(Object.keys(api).sort(), [
    'eraseScope',
    'liveTextsByDigest',
    'prepareText',
    'putTexts',
    'readTexts',
    'scopeErased',
  ]);
});

test('TV-44 the db entry exposes exactly the two tables', async () => {
  const api = await import('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(api).sort(), ['storedText', 'textScope']);
});

test('TV-16 a CommonJS consumer can require the db and store entries', () => {
  const require = createRequire(import.meta.url);
  const db = require('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(db).sort(), ['storedText', 'textScope']);
  const store = require('@offscreen/text-versioning/store');
  assert.equal(typeof store.putTexts, 'function');
  assert.equal(typeof store.readTexts, 'function');
});
