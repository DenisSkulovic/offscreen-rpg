import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalDigest, canonicalJson } from './canonical.rules.js';

test('STL-36 canonical text sorts keys as text, drops undefined members and keeps array order', () => {
  assert.equal(
    canonicalJson({ b: 1, a: [2, 1], c: undefined, '9': null, '10': true }),
    '{"10":true,"9":null,"a":[2,1],"b":1}',
  );
});

test('STL-30 the digest is the SHA-256 of the canonical UTF-8 text', () => {
  assert.equal(
    canonicalDigest({ b: 'é', a: 1 }),
    '09ad9fd2fb648cb2f62141215828ea00a62c299db05d20aa9ade2f527a301cc6',
  );
});

test('STL-36 a value without one canonical text has no identity', () => {
  assert.throws(() => canonicalDigest({ n: 1.5 }));
  assert.throws(() => canonicalDigest({ n: 2 ** 53 }), /Non-integer/);
  assert.throws(() => canonicalDigest({ at: new Date(0) }), /not canonical/);
});
