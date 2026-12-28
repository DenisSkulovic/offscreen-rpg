// Specification: whether an attempt can fail and with which reason (SP-46, SP-82, SP-131), and what a
// publication does with a sealed attempt, from the locked rows and Usage's answers (SP-80, SP-82).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  canFail,
  decideAfterClose,
  decideDelivery,
  decideFailureReason,
  describeUncommitted,
  settledOutcome,
  toStepKind,
} from './attempt.rules.js';

const mine = { state: 'sealed', executionRef: 'run-1' } as const;
const open = undefined;

it('SP-80 an attempt its own execution sealed goes on; any other execution or state is refused', () => {
  assert.equal(settledOutcome(mine, open, 'run-1'), undefined);
  assert.deepEqual(settledOutcome(mine, open, 'run-2'), { state: 'refused' });
  for (const state of ['admitted', 'running'] as const) {
    assert.deepEqual(settledOutcome({ ...mine, state }, open, 'run-1'), {
      state: 'refused',
    });
  }
});

it('SP-257 an answer for an attempt that is failed, fenced or published says it was found ended', () => {
  for (const state of ['failed', 'fenced'] as const) {
    assert.deepEqual(settledOutcome({ ...mine, state }, open, 'run-1'), {
      state: 'refused',
      foundEnded: true,
    });
  }
  assert.deepEqual(
    settledOutcome({ ...mine, state: 'published' }, { passage: 3 }, 'run-1'),
    { state: 'published', passage: 3, foundEnded: true },
  );
});

it('SP-82 a step that has its passage answers with it, whoever asks', () => {
  for (const [attempt, execution] of [
    [mine, 'run-2'],
    [{ ...mine, state: 'running' }, 'run-1'],
  ] as const) {
    assert.deepEqual(settledOutcome(attempt, { passage: 3 }, execution), {
      state: 'published',
      passage: 3,
    });
  }
});

it('SP-363 a step with a published setup answers with its number, whoever asks', () => {
  assert.deepEqual(settledOutcome(mine, { setup: 2 }, 'run-2'), {
    state: 'published',
    setup: 2,
  });
});

it('SP-80 publication needs the operation clear: closed it is cancelled, anything else is a defect and never waits', () => {
  assert.deepEqual(
    [decideDelivery('clear'), decideDelivery('closed')],
    ['publish', 'cancel'],
  );
  assert.throws(() => decideDelivery('blocked'), /is blocked/);
  assert.throws(() => decideDelivery('absent'), /is absent/);
  assert.throws(() => decideDelivery('refused'), /is refused/);
});

it('SP-80 SP-81 a publication stands only on its own close: one that lost to another is cancelled, a refused one is a defect', () => {
  assert.equal(decideAfterClose('closed'), 'keep');
  assert.equal(decideAfterClose('conflict'), 'cancel');
  assert.throws(
    () => decideAfterClose('refused'),
    /delivered close refused: refused/,
  );
  assert.match(
    describeUncommitted('commit_unknown'),
    /outcome is unknown; publish again/,
  );
});

it('SP-46 SP-82 SP-131 only an admitted, running or failed attempt can fail, with the reason on record first', () => {
  assert.deepEqual(
    (
      [
        'admitted',
        'running',
        'failed',
        'sealed',
        'published',
        'fenced',
      ] as const
    ).filter((state) => canFail({ state })),
    ['admitted', 'running', 'failed'],
  );
  const none = { failureReason: null, cancelRequestedAt: null };
  assert.equal(decideFailureReason(none, 'deadline'), 'deadline');
  assert.equal(
    decideFailureReason(
      { ...none, cancelRequestedAt: '2026-06-01' },
      'deadline',
    ),
    'cancelled',
  );
  assert.equal(
    decideFailureReason({ ...none, failureReason: 'paused' }, 'deadline'),
    'paused',
  );
});

it('SP-224 a report names the stored kind of its step, a setup too', () => {
  assert.equal(toStepKind('opening'), 'opening');
  assert.equal(toStepKind('setup'), 'setup');
  assert.equal(toStepKind('continuation'), 'continuation');
  assert.throws(() => toStepKind('choice'));
});
