import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureCode, readSweepLimit } from './sweep.rules.js';

test('BIL-35 a sweep limit is a whole number from 1 to 500', () => {
  assert.equal(readSweepLimit(1), 1);
  assert.equal(readSweepLimit(500), 500);
  for (const limit of [0, -1, 501, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => readSweepLimit(limit), RangeError, String(limit));
  }
});

test('BIL-24 an item failed when Stripe refused, gave no final answer or its event is given up', () => {
  assert.equal(failureCode({ status: 'failed', code: 'no_such' }), 'no_such');
  assert.equal(failureCode({ status: 'retry_later' }), 'retry_later');
  assert.equal(
    failureCode({ status: 'processed', outcome: 'failed' }),
    'event_given_up',
  );
  for (const done of [
    undefined,
    'settled',
    { status: 'abandoned' },
    { status: 'awaiting_search' },
    { status: 'skipped' },
    { status: 'processed', outcome: 'synced' },
    { status: 'redirect', url: 'https://example.com' },
  ] as const) {
    assert.equal(failureCode(done), null);
  }
});
