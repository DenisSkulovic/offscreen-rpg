import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package is CommonJS, so it is read with require to see only its own names.
const require = createRequire(import.meta.url);

test('TV-25 the root exposes exactly its eight runtime names', () => {
  const api = require('@offscreen/text-versioning');
  assert.deepEqual(Object.keys(api).sort(), [
    'CHAIN_POLICY',
    'CodecBusyError',
    'CorruptContentError',
    'MAX_TEXT_BYTES',
    'acceptDelta',
    'calculateDigest',
    'createTextEncoding',
    'deltaAllowed',
  ]);
});

test('TV-43 the store entry exposes exactly its factory', () => {
  const api = require('@offscreen/text-versioning/store');
  assert.deepEqual(Object.keys(api).sort(), ['createTextStore']);
});

test('TV-44 the db entry exposes exactly the two tables', () => {
  const api = require('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(api).sort(), ['storedText', 'textScope']);
});

test('TV-16 a CommonJS consumer can require the db and store entries', () => {
  const db = require('@offscreen/text-versioning/db');
  assert.deepEqual(Object.keys(db).sort(), ['storedText', 'textScope']);
  const { createTextStore } = require('@offscreen/text-versioning/store');
  const store = createTextStore();
  assert.equal(typeof store.putTexts, 'function');
  assert.equal(typeof store.readTexts, 'function');
});

test('TV-16 an ES-module consumer imports the named exports of every entry', async () => {
  const { CorruptContentError, calculateDigest } =
    await import('@offscreen/text-versioning');
  const { createTextStore } = await import('@offscreen/text-versioning/store');
  const { storedText } = await import('@offscreen/text-versioning/db');
  assert.equal(typeof CorruptContentError, 'function');
  assert.equal(typeof calculateDigest, 'function');
  assert.equal(typeof createTextStore().putTexts, 'function');
  assert.ok(storedText);
});

test('TV-16 CommonJS require() of the built entry round-trips a delta chain', async () => {
  const cjs = require('@offscreen/text-versioning');
  const codec = cjs.createTextEncoding();
  const t0 = 'word '.repeat(4_000);
  const t1 = `${t0} more`;
  const root = await codec.encodeFull(t0);
  const delta = await codec.encodeDelta(t1, t0);
  const digest = cjs.calculateDigest(t1);
  assert.equal(await codec.decodeChain([root, delta], digest), t1);
});
