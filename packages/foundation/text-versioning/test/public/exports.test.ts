import assert from 'node:assert/strict';
import * as root from '@offscreen/text-versioning';
import * as tables from '@offscreen/text-versioning/db';
import * as store from '@offscreen/text-versioning/store';
import { test } from 'vitest';

// The built package, as a consumer resolves it.

test('TV-25 the root exposes exactly its eight runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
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
  assert.deepEqual(Object.keys(store).sort(), ['createTextStore']);
});

test('TV-44 the db entry exposes exactly the two tables', () => {
  assert.deepEqual(Object.keys(tables).sort(), ['storedText', 'textScope']);
});

test('TV-16 an ES-module consumer imports the named exports of every entry', () => {
  assert.equal(typeof root.CorruptContentError, 'function');
  assert.equal(typeof root.calculateDigest, 'function');
  assert.equal(typeof store.createTextStore().putTexts, 'function');
  assert.ok(tables.storedText);
});
