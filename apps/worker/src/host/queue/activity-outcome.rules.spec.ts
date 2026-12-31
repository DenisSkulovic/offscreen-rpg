import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  ApplicationFailure,
  CancelledFailure,
  type RetryPolicy,
} from '@temporalio/common';
import {
  activityContext,
  POLICY,
  type Attempt,
} from '../../../test/fixtures/activity.js';
import { decideActivityEnd } from './activity-outcome.rules.js';

const NOW = 1_000_000;

const end = (attempt: Attempt, error: unknown = new Error('failed')) =>
  decideActivityEnd(error, activityContext({ now: NOW, ...attempt }), NOW);
const outcome = (attempt: Attempt, error?: unknown) =>
  end(attempt, error).outcome;

const unlimited: RetryPolicy = { ...POLICY, maximumAttempts: 0 };
const listing = (...nonRetryableErrorTypes: string[]): RetryPolicy => ({
  ...unlimited,
  nonRetryableErrorTypes,
});

test('WRK-12: a failure marked non-retryable is dead-lettered, any other is retried', () => {
  assert.equal(
    outcome({}, ApplicationFailure.nonRetryable('never')),
    'dead_lettered',
  );
  assert.equal(outcome({}, ApplicationFailure.retryable('again')), 'retried');
  for (const error of [new Error('again'), 'thrown text', undefined]) {
    assert.equal(end({}, error).outcome, 'retried');
  }
});

test('WRK-92: a BENIGN failure that will be offered again is deferred; one that will not is dead-lettered', () => {
  const benign = ApplicationFailure.create({
    message: 'not ready',
    category: 'BENIGN',
  });
  assert.equal(outcome({}, benign), 'deferred');
  assert.equal(outcome({ policy: unlimited }, benign), 'deferred');
  assert.equal(outcome({ attempt: 3 }, benign), 'dead_lettered');
  assert.equal(outcome({ policy: listing('BadInput') }, benign), 'deferred');
});

test('WRK-13: a failure type the retry policy lists is dead-lettered', () => {
  const policy = listing('BadInput', 'TypeError');
  assert.equal(
    outcome({ policy }, ApplicationFailure.retryable('no', 'BadInput')),
    'dead_lettered',
  );
  assert.equal(outcome({ policy }, new TypeError('no')), 'dead_lettered');
  for (const error of [
    ApplicationFailure.retryable('no', 'Other'),
    ApplicationFailure.retryable('no'),
    new RangeError('no'),
    'TypeError',
  ]) {
    assert.equal(outcome({ policy }, error), 'retried');
  }
});

test('WRK-13: a reset, a pause and a drain are failures of the types the SDK reports', () => {
  for (const [cancellation, type] of [
    [{ reset: true }, 'ActivityReset'],
    [{ paused: true }, 'ActivityPause'],
    [{ workerShutdown: true }, 'WorkerShutdown'],
  ] as const) {
    const error = new CancelledFailure('cancelled');
    assert.equal(
      outcome({ cancellation, policy: listing(type) }, error),
      'dead_lettered',
    );
    assert.equal(
      outcome({ cancellation, policy: unlimited }, error),
      'retried',
    );
    assert.equal(
      outcome({ cancellation, policy: listing('CancelledFailure') }, error),
      'retried',
    );
  }
});

test('WRK-13: the last attempt the policy allows is dead-lettered, and zero allows any number', () => {
  assert.equal(outcome({ attempt: 2 }), 'retried');
  assert.equal(outcome({ attempt: 3 }), 'dead_lettered');
  assert.equal(outcome({ attempt: 4 }), 'dead_lettered');
  assert.equal(outcome({ attempt: 900, policy: unlimited }), 'retried');
  assert.equal(outcome({ attempt: 900, policy: {} }), 'retried');
});

/** Whether the next attempt still fits when `left` milliseconds remain before the deadline. */
const fits = (attempt: number, policy: RetryPolicy, left: number) =>
  outcome({
    attempt,
    policy,
    scheduleToClose: 1_000_000,
    scheduledAgoMs: 1_000_000 - left,
  }) === 'retried';

/** The backoff before the next attempt, as the deadline shows it. */
const assertBackoff = (attempt: number, policy: RetryPolicy, ms: number) => {
  assert.equal(fits(attempt, policy, ms), true);
  assert.equal(fits(attempt, policy, ms - 1), false);
};

test('WRK-13: a next attempt that could not start before the deadline ends the retries', () => {
  const policy: RetryPolicy = {
    initialInterval: 1_000,
    backoffCoefficient: 3,
    maximumInterval: 20_000,
  };
  assertBackoff(1, policy, 1_000);
  assertBackoff(2, policy, 3_000);
  assertBackoff(3, policy, 9_000);
  // Capped at the maximum interval.
  assertBackoff(4, policy, 20_000);
});

test("WRK-13: unstated intervals take the server's defaults: 1 s, doubling, at most 100 times the first", () => {
  assertBackoff(1, {}, 1_000);
  assertBackoff(3, {}, 4_000);
  assertBackoff(20, {}, 100_000);
  assertBackoff(20, { initialInterval: 10 }, 1_000);
  assertBackoff(1, { initialInterval: 0 }, 1_000);
  assertBackoff(20, { maximumInterval: 0 }, 100_000);
});

test('WRK-13: without a schedule-to-close deadline no attempt is past it', () => {
  assert.equal(
    outcome({
      policy: unlimited,
      scheduleToClose: 0,
      scheduledAgoMs: 1_000_000_000,
    }),
    'retried',
  );
});

const requested = { cancelRequested: true };
const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

test('WRK-11 WRK-13: only a requested cancellation that the Activity honoured ends it cancelled', () => {
  for (const error of [new CancelledFailure('cancelled'), abort()]) {
    assert.deepEqual(end({ cancellation: requested }, error), {
      outcome: 'cancelled',
      drainStopped: false,
    });
    assert.equal(outcome({}, error), 'retried');
    assert.equal(outcome({ cancellation: {} }, error), 'retried');
  }
  // A requested cancellation that the Activity does not honour is its failure.
  assert.equal(outcome({ cancellation: requested }), 'retried');
  for (const more of [{ reset: true }, { paused: true }]) {
    assert.equal(
      outcome(
        { cancellation: { ...requested, ...more } },
        new CancelledFailure('cancelled'),
      ),
      'retried',
    );
  }
});

test('WRK-21 WRK-40: a unit the drain stopped is marked, retried or dead-lettered by its attempts', () => {
  const cancellation = { workerShutdown: true };
  const error = new CancelledFailure('cancelled');
  assert.deepEqual(end({ cancellation }, error), {
    outcome: 'retried',
    drainStopped: true,
  });
  assert.deepEqual(end({ cancellation, attempt: 3 }, error), {
    outcome: 'dead_lettered',
    drainStopped: true,
  });
  assert.equal(
    end({ cancellation: { paused: true } }, error).drainStopped,
    false,
  );
  assert.equal(end({}).drainStopped, false);
});
