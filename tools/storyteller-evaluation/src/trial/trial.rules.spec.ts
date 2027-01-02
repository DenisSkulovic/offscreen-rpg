import { expect, test } from 'vitest';

import { decideTrialEnd, toBroken } from './trial.rules.js';
import type { StepFacts } from './trial.rules.js';

/** A measured step that ended well and asked for every reply. */
function makeFacts(changes: Partial<StepFacts> = {}): StepFacts {
  return {
    measured: 2,
    failure: undefined,
    hasRunOut: false,
    left: 0,
    ...changes,
  };
}

test('EVL-24 a step that ended well and asked for every reply lets the trial go on', () => {
  expect(decideTrialEnd(makeFacts())).toBeUndefined();
});

test.each([{ failure: undefined }, { failure: 'model_failure' }])(
  'EVL-25 a step whose replies ran out breaks the trial, its failure being $failure',
  ({ failure }) => {
    const end = decideTrialEnd(makeFacts({ failure, hasRunOut: true }));

    expect(end).toStrictEqual({ kind: 'broken', reason: 'replies_ran_out' });
  },
);

test('EVL-54 a step that leaves replies over breaks the trial', () => {
  const end = decideTrialEnd(makeFacts({ left: 1 }));

  expect(end).toStrictEqual({ kind: 'broken', reason: 'replies_left_over' });
});

test('EVL-55 a failed step of the history breaks the trial', () => {
  const end = decideTrialEnd(
    makeFacts({ measured: undefined, failure: 'work_limit' }),
  );

  expect(end).toStrictEqual({
    kind: 'broken',
    reason: 'history_failed: work_limit',
  });
});

test.each([{ left: 0 }, { left: 2 }])(
  'EVL-48 a failed measured step that leaves $left replies ends the trial as failed',
  ({ left }) => {
    const end = decideTrialEnd(makeFacts({ failure: 'work_limit', left }));

    expect(end).toStrictEqual({
      kind: 'failed',
      step: 2,
      reason: 'work_limit',
    });
  },
);

test.each([
  { error: new Error('no profile'), reason: 'no profile' },
  { error: 'no profile', reason: 'no profile' },
  {
    error: new Error('Workflow execution failed', {
      cause: new Error('Activity task failed', { cause: new Error('no row') }),
    }),
    reason: 'Workflow execution failed: Activity task failed: no row',
  },
  {
    error: new Error('Worker terminated', {
      cause: { workerError: new Error('no memory'), innerError: new Error() },
    }),
    reason: 'Worker terminated: no memory',
  },
])('EVL-59 a broken trial says "$reason"', ({ error, reason }) => {
  expect(toBroken(error)).toStrictEqual({ kind: 'broken', reason });
});
