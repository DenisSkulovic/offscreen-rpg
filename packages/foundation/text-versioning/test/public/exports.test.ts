import * as root from '@offscreen/text-versioning';
import * as tables from '@offscreen/text-versioning/db';
import * as store from '@offscreen/text-versioning/store';
import { expect, test } from 'vitest';

// The built package, as a consumer resolves it.

test('TV-25 the root exposes exactly its eight runtime names', () => {
  expect(Object.keys(root).sort()).toStrictEqual([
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
  expect(Object.keys(store).sort()).toStrictEqual(['createTextStore']);
});

test('TV-44 the db entry exposes exactly the two tables', () => {
  expect(Object.keys(tables).sort()).toStrictEqual(['storedText', 'textScope']);
});

test('TV-25 TV-43 TV-44 an ES-module consumer imports the named exports of every entry', () => {
  const textStore = store.createTextStore();

  expect(root.CorruptContentError).toBeTypeOf('function');
  expect(root.calculateDigest).toBeTypeOf('function');
  expect(textStore).toHaveProperty('putTexts', expect.any(Function));
  expect(tables.storedText).toBeInstanceOf(Object);
});
