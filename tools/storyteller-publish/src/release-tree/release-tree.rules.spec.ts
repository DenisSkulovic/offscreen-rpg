import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeUtf8Fatal } from './release-tree.rules.js';

test('PUB-4 a body keeps a leading byte order mark and a manifest drops it', () => {
  const bytes = Buffer.from('\ufeffa', 'utf8');
  assert.equal(decodeUtf8Fatal(bytes, 'keep'), '\ufeffa');
  assert.equal(decodeUtf8Fatal(bytes, 'strip'), 'a');
});

test('PUB-4 a NUL byte and invalid UTF-8 are refused', () => {
  assert.throws(() => decodeUtf8Fatal(Buffer.from('a\0b'), 'keep'), {
    code: 'nul-byte',
  });
  assert.throws(() => decodeUtf8Fatal(Buffer.from([0xff]), 'keep'), {
    code: 'invalid-utf8',
  });
});
