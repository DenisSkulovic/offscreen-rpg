// Specification: what recovery does with an attempt, from its row, the clock and the engine's
// answer (SP-110 to SP-113). What it then reads, settles and writes is proved in
// recovery.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  ATTEMPT_RUN_TIMEOUT_MS,
  decideFailure,
  hasEnded,
  decidePlan,
} from '../../../src/writing/recovery/recovery.rules.js';

const AT = '2026-06-01T12:00:00.000Z';
const after = (ms: number) => new Date(Date.parse(AT) + ms);
const row = {
  state: 'running',
  startDeadline: AT,
  executionRef: 'run-1',
} as const;

it('SP-113 an attempt never started is started before its deadline, and from then on fails once the engine has no execution of it', () => {
  const admitted = { ...row, state: 'admitted', executionRef: null } as const;
  assert.deepEqual(decidePlan(admitted, after(-1)), { now: 'start' });
  assert.deepEqual(decidePlan(admitted, after(0)), { onceEnded: 'expire' });
});

it('SP-110 a sealed attempt is published under its own execution once that has ended', () => {
  assert.deepEqual(decidePlan({ ...row, state: 'sealed' }, after(0)), {
    onceEnded: 'publish',
    execution: 'run-1',
  });
});

it('SP-112 a running attempt is settled and failed once its execution has ended', () => {
  assert.deepEqual(decidePlan(row, after(0)), {
    onceEnded: 'settle',
    execution: 'run-1',
  });
});

it('SP-110 an attempt bound to no execution is left', () => {
  for (const state of ['running', 'sealed'] as const) {
    assert.deepEqual(
      decidePlan({ ...row, state, executionRef: null }, after(0)),
      {
        now: 'leave',
      },
    );
  }
});

it('SP-111 an execution has ended on the engine’s word, or when it does not know the run past the run timeout', () => {
  const bound = { executionRef: 'run-1', updatedAt: AT };
  const late = after(ATTEMPT_RUN_TIMEOUT_MS);
  assert.equal(hasEnded('ended', bound, after(0)), true);
  assert.equal(hasEnded('running', bound, late), false);
  assert.equal(
    hasEnded('unknown', bound, after(ATTEMPT_RUN_TIMEOUT_MS - 1)),
    false,
  );
  assert.equal(hasEnded('unknown', bound, late), true);
  // Never bound: only the engine's word that no execution exists counts.
  assert.equal(
    hasEnded('unknown', { ...bound, executionRef: null }, late),
    false,
  );
});

it('SP-112 SP-46 an ended attempt whose outcomes are known failed for its deadline when it ran that long, else for its model', () => {
  assert.equal(decideFailure(AT, 1_000, after(999)), 'model_failure');
  assert.equal(decideFailure(AT, 1_000, after(1_000)), 'deadline');
  assert.equal(decideFailure(null, 1_000, after(1_000)), 'model_failure');
});
