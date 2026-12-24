import assert from 'node:assert/strict';
import { test } from 'vitest';
import { maximumObjectBytes } from '@offscreen/object-storage';
import { parseClaim } from './claim-reference.rules.js';
import { decodeError } from '../test/fixtures/decode-error.js';

const hash = '0123456789abcdef'.repeat(4);
const json = (claim: unknown) => Buffer.from(JSON.stringify(claim));
const malformed = decodeError('malformed claim reference');

test('TP-11 TP-22 a reference of a digest and a size from 1 to the ceiling is read', () => {
  for (const size of [1, maximumObjectBytes]) {
    assert.deepEqual(parseClaim(json({ sha256: hash, size })), {
      sha256: hash,
      size,
    });
  }
});

test('TP-11 TP-22 a digest that is not 64 lowercase hex characters fails', () => {
  for (const sha256 of [
    'abc',
    hash.slice(1),
    `${hash}0`,
    `x${hash}`,
    `${hash}x`,
    hash.toUpperCase(),
    `${hash.slice(1)}g`,
    [hash],
  ]) {
    assert.throws(() => parseClaim(json({ sha256, size: 1 })), malformed);
  }
});

test('TP-11 TP-22 a size that is not a whole number from 1 to the ceiling fails', () => {
  for (const size of [-1, 0, 1.5, '1', maximumObjectBytes + 1]) {
    assert.throws(() => parseClaim(json({ sha256: hash, size })), malformed);
  }
  assert.throws(() => parseClaim(json({ sha256: hash })), malformed);
  assert.throws(() => parseClaim(json({ size: 1 })), malformed);
});

test('TP-11 a reference that is not an object, not JSON, or has no data, fails with PayloadDecodeError', () => {
  for (const data of ['5', 'null', '"text"', 'not json', '']) {
    assert.throws(() => parseClaim(Buffer.from(data)), malformed);
  }
  assert.throws(() => parseClaim(undefined), malformed);
  assert.throws(() => parseClaim(null), malformed);
});
