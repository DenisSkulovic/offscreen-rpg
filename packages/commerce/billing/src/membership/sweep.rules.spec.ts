import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSweepLimit } from './sweep.rules.js';

test('BIL-35 a sweep limit is a whole number from 1 to 500', () => {
  assert.equal(readSweepLimit(1), 1);
  assert.equal(readSweepLimit(500), 500);
  for (const limit of [0, -1, 501, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => readSweepLimit(limit), RangeError, String(limit));
  }
});
