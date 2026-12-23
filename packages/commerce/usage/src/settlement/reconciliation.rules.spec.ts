// Specification: when the provider record of an estimated cost is read again (USG-75), decided from
// plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decidePostponement } from './reconciliation.rules.js';

const HOUR = 3_600_000;

const ENDED = Date.parse('2026-06-01T00:00:00.000Z');

const waiting = {
  state: 'settled' as const,
  endedAt: '2026-06-01T00:00:00.000Z',
  reconcileAfter: '2026-06-01T01:00:00.000Z',
};

test('USG-75 the next read is at twice the time since the attempt ended, at most 24 hours after it, and none after that', () => {
  const next = (since: number) => {
    const { answer } = decidePostponement(waiting, {
      now: ENDED + since,
      otherIdentity: false,
    });
    return answer.status === 'postponed'
      ? Date.parse(answer.readAfter) - ENDED
      : answer.status;
  };
  assert.equal(next(1_000), 2_000);
  assert.equal(next(3 * HOUR), 6 * HOUR);
  assert.equal(next(12 * HOUR), 24 * HOUR);
  assert.equal(next(20 * HOUR), 24 * HOUR);
  assert.equal(next(24 * HOUR - 1), 24 * HOUR);
  assert.equal(next(24 * HOUR), 'ended');
  assert.equal(next(72 * HOUR), 'ended');
});

const ended = { status: 'ended' } as const;

test('USG-75 a postponed read has its time; a late one, or one of another identity, ends the reads', () => {
  const now = ENDED + HOUR;
  assert.deepEqual(decidePostponement(waiting, { now, otherIdentity: false }), {
    answer: { status: 'postponed', readAfter: '2026-06-01T02:00:00.000Z' },
    write: true,
  });
  assert.deepEqual(decidePostponement(waiting, { now, otherIdentity: true }), {
    answer: ended,
    write: true,
  });
  assert.deepEqual(
    decidePostponement(waiting, {
      now: ENDED + 24 * HOUR,
      otherIdentity: false,
    }),
    { answer: ended, write: true },
  );
});

test('USG-75 an attempt with no read due gets none back, and one that is not settled is refused', () => {
  const facts = { now: ENDED + HOUR, otherIdentity: false };
  assert.deepEqual(
    decidePostponement({ ...waiting, reconcileAfter: null }, facts),
    { answer: ended, write: false },
  );
  assert.deepEqual(
    decidePostponement(
      { state: 'authorized', endedAt: null, reconcileAfter: null },
      facts,
    ),
    { answer: { status: 'denied', reason: 'not_settled' }, write: false },
  );
});
