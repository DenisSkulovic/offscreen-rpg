// Specification: whether an attempt can fail and with which reason (SP-46, SP-82, SP-131), and what a
// publication does with a sealed attempt, from the locked rows and Usage's answers (SP-80, SP-82).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  canFail,
  decideAfterClose,
  decideDelivery,
  decideFailureReason,
  describeUncommitted,
  settledOutcome,
  toStepKind,
} from '../../../src/attempts/attempt.rules.js';

const mine = { state: 'sealed', executionRef: 'run-1' } as const;
const open = { publishedPassage: null };

it('SP-80 an attempt its own execution sealed goes on; any other execution or state is refused', () => {
  assert.equal(settledOutcome(mine, open, 'run-1'), undefined);
  assert.deepEqual(settledOutcome(mine, open, 'run-2'), { state: 'refused' });
  for (const state of ['admitted', 'running', 'failed', 'fenced'] as const) {
    assert.deepEqual(settledOutcome({ ...mine, state }, open, 'run-1'), {
      state: 'refused',
    });
  }
});

it('SP-82 a step that has its passage answers with it, whoever asks', () => {
  for (const [attempt, execution] of [
    [mine, 'run-2'],
    [{ ...mine, state: 'published' }, 'run-1'],
    [{ ...mine, state: 'failed' }, 'run-1'],
  ] as const) {
    assert.deepEqual(
      settledOutcome(attempt, { publishedPassage: 3 }, execution),
      { state: 'published', passage: 3 },
    );
  }
});

it('SP-80 publication needs the operation clear: closed it is cancelled, anything else is a defect and never waits', () => {
  assert.deepEqual(
    [decideDelivery('clear'), decideDelivery('closed')],
    ['publish', 'cancel'],
  );
  assert.throws(() => decideDelivery('blocked'), /is blocked/);
  assert.throws(() => decideDelivery('absent'), /is absent/);
  assert.throws(() => decideDelivery('denied'), /is denied/);
});

it('SP-80 SP-81 a publication stands only on its own close: one that lost to another is cancelled, a refused one is a defect', () => {
  assert.equal(decideAfterClose('closed'), 'keep');
  assert.equal(decideAfterClose('conflict'), 'cancel');
  assert.throws(
    () => decideAfterClose('denied'),
    /delivered close refused: denied/,
  );
  assert.match(
    describeUncommitted('commitUnknown'),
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

it('SP-224 every step after the opening is reported as a continuation', () => {
  assert.equal(toStepKind('opening'), 'opening');
  assert.equal(toStepKind('choice'), 'continuation');
});
