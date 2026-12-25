import { expect, test } from 'vitest';
import { failureCode, readSweepLimit } from './sweep.rules.js';

test.each([{ limit: 1 }, { limit: 25 }, { limit: 500 }])(
  'BIL-35 a sweep takes a limit of $limit',
  ({ limit }) => {
    const read = readSweepLimit(limit);

    expect(read).toBe(limit);
  },
);

test.each([
  { limit: 0 },
  { limit: -1 },
  { limit: 501 },
  { limit: 1.5 },
  { limit: Number.NaN },
  { limit: Number.POSITIVE_INFINITY },
])('BIL-35 BIL-132 a limit of $limit is a RangeError', ({ limit }) => {
  const read = () => readSweepLimit(limit);

  expect(read).toThrow(
    new RangeError('limit must be a whole number from 1 to 500'),
  );
});

test("BIL-118 an item Stripe refused failed with the error's code", () => {
  const code = failureCode({ kind: 'failed', code: 'no_such' });

  expect(code).toBe('no_such');
});

test('BIL-118 an item without a final answer of Stripe failed with retry_later', () => {
  const code = failureCode({ kind: 'retry_later' });

  expect(code).toBe('retry_later');
});

test('BIL-119 an event given up failed with event_given_up', () => {
  const code = failureCode({ kind: 'processed', outcome: 'failed' });

  expect(code).toBe('event_given_up');
});

test("BIL-120 an operation that waits for Stripe's search index has not failed", () => {
  const code = failureCode({ kind: 'awaiting_search' });

  expect(code).toBeUndefined();
});

test.each([
  { answer: undefined },
  { answer: 'settled' },
  { answer: { kind: 'abandoned' } },
  { answer: { kind: 'skipped' } },
  { answer: { kind: 'processed', outcome: 'synced' } },
  { answer: { kind: 'redirect', url: 'https://example.com' } },
])('BIL-117 an item that answered $answer has not failed', ({ answer }) => {
  const code = failureCode(answer);

  expect(code).toBeUndefined();
});
