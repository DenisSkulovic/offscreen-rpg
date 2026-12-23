// Specification: how an estimated cost is corrected and when its provider record is read again
// (USG-74, USG-75), decided from plain values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decidePostponement,
  nextReadAt,
} from '../../src/settlement/reconciliation.rules.js';
import {
  decideCorrection,
  type EstimatedAttempt,
} from '../../src/settlement/settlement.rules.js';

/** An attempt settled at an estimate of 0.0002 USD. */
const estimate = (values: Partial<EstimatedAttempt> = {}) => ({
  state: 'settled' as const,
  costUsd: '0.0002',
  costMicrousd: 200n,
  costBasis: 'estimated' as const,
  ...values,
});

test('USG-74 USG-41 a correction moves the cost by the difference, up or down, rounded up once', () => {
  for (const [costUsd, stored, costMicrousd, deltaMicrousd] of [
    ['0.0003501', '0.0003501', 351n, 151n],
    ['0.00005', '0.00005', 50n, -150n],
    ['0', '0', 0n, -200n],
    ['0.000200', '0.0002', 200n, 0n],
  ] as const) {
    assert.deepEqual(
      decideCorrection(estimate(), costUsd),
      { kind: 'corrected', costUsd: stored, costMicrousd, deltaMicrousd },
      costUsd,
    );
  }
});

test('USG-74 a reported cost never changes: the same one is there already, another conflicts', () => {
  const reported = estimate({ costBasis: 'reported' });
  assert.deepEqual(decideCorrection(reported, '0.00020'), { kind: 'existing' });
  assert.deepEqual(decideCorrection(reported, '0.0003'), { kind: 'conflict' });
});

test('USG-74 only a settled attempt is corrected, and only by a cost Usage can hold', () => {
  for (const state of ['reserved', 'authorized', 'released'] as const) {
    const attempt = estimate({
      state,
      costUsd: null,
      costMicrousd: null,
      costBasis: null,
    });
    assert.deepEqual(decideCorrection(attempt, '0.0003'), {
      kind: 'refused',
      reason: 'not_settled',
    });
  }
  assert.deepEqual(decideCorrection(estimate(), '1e13'), {
    kind: 'refused',
    reason: 'invalid_input',
  });
});

const HOUR = 3_600_000;
const ENDED = Date.parse('2026-06-01T00:00:00.000Z');

test('USG-75 the next read is at twice the time since the attempt ended, at most 24 hours after it, and none after that', () => {
  const next = (since: number) => {
    const at = nextReadAt(ENDED, ENDED + since);
    return at === null ? null : at - ENDED;
  };
  assert.equal(next(1_000), 2_000);
  assert.equal(next(3 * HOUR), 6 * HOUR);
  assert.equal(next(12 * HOUR), 24 * HOUR);
  assert.equal(next(20 * HOUR), 24 * HOUR);
  assert.equal(next(24 * HOUR - 1), 24 * HOUR);
  assert.equal(next(24 * HOUR), null);
  assert.equal(next(72 * HOUR), null);
});

const waiting = {
  state: 'settled' as const,
  endedAt: '2026-06-01T00:00:00.000Z',
  reconcileAfter: '2026-06-01T01:00:00.000Z',
};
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
