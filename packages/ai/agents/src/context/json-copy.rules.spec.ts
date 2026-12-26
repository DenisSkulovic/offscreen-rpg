// Specification of the strict reading of untrusted message data (AGT-22 to AGT-24, AGT-74).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ContextRejectedError } from './context.errors.js';
import { isPlain, jsonCopy, record, rejectionOf } from './json-copy.rules.js';
import { CONTEXT_CAPS } from './model-context.rules.js';

const caps = { ...CONTEXT_CAPS, jsonDepth: 3, jsonNodes: 5 };
const rejects = (run: () => unknown, reason: 'limit' | 'incompatible') => {
  assert.throws(
    run,
    (error) => error instanceof ContextRejectedError && error.reason === reason,
  );
};

test('AGT-74 a value of exactly the depth and node caps is copied, one more of either is over', () => {
  assert.deepEqual(jsonCopy({ a: { b: 1 } }, caps), { a: { b: 1 } });
  rejects(() => jsonCopy({ a: { b: [1] } }, caps), 'limit');
  assert.deepEqual(jsonCopy([1, 2, 3, 4], caps), [1, 2, 3, 4]);
  rejects(() => jsonCopy([1, 2, 3, 4, 5], caps), 'limit');
});

test('AGT-103 only plain JSON data is copied', () => {
  const copied = [null, true, 0, 'a'];
  assert.deepEqual(jsonCopy(copied, caps), copied);
  const refused: unknown[] = [
    undefined,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1n,
    new Date(0),
    'a\ud800',
    { 'a\ud800': 1 },
    { a: undefined },
    JSON.parse('{"__proto__": 1}'),
  ];
  for (const value of refused) {
    rejects(() => jsonCopy(value, caps), 'incompatible');
  }
});

test('AGT-103 a record is a plain object holding no defined key beyond those allowed', () => {
  assert.deepEqual(record({ a: 1, b: undefined }, ['a']), {
    a: 1,
    b: undefined,
  });
  rejects(() => record({ a: 1, b: 2 }, ['a']), 'incompatible');
  rejects(() => record([], ['a']), 'incompatible');
  assert.equal(isPlain(Object.create(null)), true);
  assert.equal(isPlain(new Map()), false);
});

test('AGT-24 AGT-103 a rejection is read as its reason and anything else thrown goes on', () => {
  assert.equal(rejectionOf(new ContextRejectedError('limit')), 'limit');
  const other = new Error('other');
  assert.throws(
    () => rejectionOf(other),
    (error) => error === other,
  );
});
