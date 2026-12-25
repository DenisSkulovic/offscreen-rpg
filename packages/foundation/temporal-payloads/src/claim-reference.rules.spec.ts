import { maximumObjectBytes } from '@offscreen/object-storage';
import { expect, test } from 'vitest';

import { decodeFailure } from '../test/fixtures/decode-failure.js';
import { parseClaim } from './claim-reference.rules.js';

const HASH = '0123456789abcdef'.repeat(4);
const MALFORMED = decodeFailure('malformed claim reference');

function toData(claim: unknown): Buffer {
  return Buffer.from(JSON.stringify(claim));
}

test.each([{ size: 1 }, { size: maximumObjectBytes }])(
  'TP-11 TP-22 a reference of a digest and a size of $size is read',
  ({ size }) => {
    const claim = parseClaim(toData({ sha256: HASH, size }));

    expect(claim).toStrictEqual({ sha256: HASH, size });
  },
);

test.each([
  { digest: 'too short', sha256: 'abc' },
  { digest: 'a character short', sha256: HASH.slice(1) },
  { digest: 'a character long', sha256: `${HASH}0` },
  { digest: 'led by a stray character', sha256: `x${HASH}` },
  { digest: 'trailed by a stray character', sha256: `${HASH}x` },
  { digest: 'in uppercase', sha256: HASH.toUpperCase() },
  { digest: 'not hex', sha256: `${HASH.slice(1)}g` },
  { digest: 'in a list', sha256: [HASH] },
])('TP-11 TP-22 TP-31 a digest that is $digest fails', ({ sha256 }) => {
  expect(() => parseClaim(toData({ sha256, size: 1 }))).toThrow(
    expect.objectContaining(MALFORMED),
  );
});

test.each([
  { fault: 'a negative size', claim: { sha256: HASH, size: -1 } },
  { fault: 'a size of zero', claim: { sha256: HASH, size: 0 } },
  { fault: 'a fraction for a size', claim: { sha256: HASH, size: 1.5 } },
  { fault: 'text for a size', claim: { sha256: HASH, size: '1' } },
  {
    fault: 'a size over the ceiling',
    claim: { sha256: HASH, size: maximumObjectBytes + 1 },
  },
  { fault: 'no size', claim: { sha256: HASH } },
  { fault: 'no digest', claim: { size: 1 } },
])('TP-11 TP-22 TP-31 a reference with $fault fails', ({ claim }) => {
  expect(() => parseClaim(toData(claim))).toThrow(
    expect.objectContaining(MALFORMED),
  );
});

test.each([
  { stored: 'a number', data: Buffer.from('5') },
  { stored: 'null', data: Buffer.from('null') },
  { stored: 'a text', data: Buffer.from('"text"') },
  { stored: 'not JSON', data: Buffer.from('not json') },
  { stored: 'empty data', data: Buffer.from('') },
  { stored: 'undefined', data: undefined },
  { stored: 'a missing value', data: null },
])('TP-31 a reference that is $stored fails', ({ data }) => {
  expect(() => parseClaim(data)).toThrow(expect.objectContaining(MALFORMED));
});
