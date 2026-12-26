// Specification of the turn's budget (AGT-12, AGT-13, AGT-31, AGT-33, AGT-36 to AGT-38).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { DEADLINE, LIMITS } from '../../test/fixtures/turn.js';
import type { StepUsage } from '../ports/ports.types.js';
import type { TurnLimits } from './admission.types.js';
import { BudgetState, type Step } from './budget.state.js';

const budget = (
  limits: Partial<TurnLimits> = {},
  toolTerminal = false,
): BudgetState => new BudgetState({ ...LIMITS, ...limits }, toolTerminal);

function planned(state: BudgetState, now = 0): Step {
  const step = state.plan(now);
  assert.ok(typeof step !== 'string', JSON.stringify(step));
  return step;
}
/** The step that follows one that reported `usage`. */
function after(state: BudgetState, usage: StepUsage | undefined) {
  state.count(usage, planned(state));
  return state.plan(0);
}
const finalOf = (step: Step | string) => {
  assert.ok(typeof step !== 'string', JSON.stringify(step));
  return step.final;
};

test('AGT-31 AGT-33 the last step the limits allow is final and none follows it', () => {
  const state = budget({ maxSteps: 2 });
  assert.deepEqual(planned(state), {
    number: 1,
    final: false,
    inputOffered: 32_768,
    outputOffered: 896,
  });
  assert.deepEqual(planned(state), {
    number: 2,
    final: true,
    inputOffered: 32_768,
    outputOffered: 1024,
  });
  assert.equal(state.plan(0), 'step-limit');
  assert.equal(state.usage().steps, 2);
});

test('AGT-109 the step is final once the ordinary tool attempts are spent', () => {
  const state = budget({ maxToolAttempts: 2 });
  state.reserve(1);
  assert.equal(planned(state).final, false);
  state.reserve(1);
  assert.equal(planned(state).final, true);
});

test('AGT-110 the step is final when the time left is within the final reserve', () => {
  assert.equal(planned(budget(), DEADLINE - 1001).final, false);
  assert.equal(planned(budget(), DEADLINE - 1000).final, true);
});

test('AGT-105 a step asked to finish is final', () => {
  const state = budget();
  state.finishNext();
  assert.equal(planned(state).final, true);
});

test('AGT-36 AGT-116 AGT-117 reported usage is summed and each step is offered what remains', () => {
  const state = budget({
    maxCumulativeInputTokens: 10_000,
    maxCumulativeOutputTokens: 1000,
    finalOutputTokens: 100,
  });
  const second = after(state, { inputTokens: 1000, outputTokens: 200 });
  assert.deepEqual(second, {
    number: 2,
    final: false,
    inputOffered: 9000,
    outputOffered: 700,
  });
  assert.ok(typeof second !== 'string');
  state.count({ inputTokens: 1500, outputTokens: 50 }, second);
  assert.deepEqual(state.usage(), {
    steps: 2,
    toolAttempts: 0,
    inputTokens: 2500,
    outputTokens: 250,
  });
});

test('AGT-112 the step is final when the input left is under twice the latest step input', () => {
  const limits = { maxCumulativeInputTokens: 1000 };
  const usage = (inputTokens: number) => ({ inputTokens, outputTokens: 1 });
  assert.equal(finalOf(after(budget(limits), usage(333))), false);
  assert.equal(finalOf(after(budget(limits), usage(334))), true);
  // Exactly twice the latest step's input is still enough for an ordinary step.
  const exact = budget({ maxCumulativeInputTokens: 999 });
  assert.equal(finalOf(after(exact, usage(333))), false);
  const spent = after(budget(limits), usage(400));
  assert.deepEqual(spent, {
    number: 2,
    final: true,
    inputOffered: 600,
    outputOffered: 1023,
  });
});

test('AGT-111 AGT-116 the step is final when the ordinary output is spent, and is offered all the output left', () => {
  const limits = { maxCumulativeOutputTokens: 200, finalOutputTokens: 50 };
  const usage = (outputTokens: number) => ({ inputTokens: 1, outputTokens });
  assert.equal(finalOf(after(budget(limits), usage(149))), false);
  assert.deepEqual(after(budget(limits), usage(150)), {
    number: 2,
    final: true,
    inputOffered: 32_767,
    outputOffered: 50,
  });
});

test('AGT-37 an unreported count is counted as everything the step was offered', () => {
  const state = budget({
    maxCumulativeOutputTokens: 300,
    finalOutputTokens: 100,
  });
  const second = after(state, { inputTokens: 5 });
  assert.ok(typeof second !== 'string');
  assert.equal(second.final, true);
  assert.equal(second.outputOffered, 100);
  state.count({ inputTokens: 5, outputTokens: 5 }, second);
  assert.equal(state.usage().outputTokens, 205);
  const silent = budget();
  assert.equal(after(silent, undefined), 'generation-limit');
  assert.equal(silent.usage().inputTokens, 32_768);
  assert.equal(silent.usage().outputTokens, 896);
});

test('AGT-37 a count that is not a whole number of tokens is not a report', () => {
  for (const bad of [-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2]) {
    const state = budget();
    state.count({ inputTokens: bad, outputTokens: bad }, planned(state));
    assert.equal(state.usage().inputTokens, 32_768, String(bad));
    assert.equal(state.usage().outputTokens, 896, String(bad));
  }
  const zero = budget();
  zero.count({ inputTokens: 0, outputTokens: 0 }, planned(zero));
  assert.equal(zero.usage().inputTokens, 0);
  assert.equal(zero.usage().outputTokens, 0);
});

test('AGT-38 no step is sent once an allowance is spent', () => {
  const input = budget({ maxCumulativeInputTokens: 1000 });
  assert.equal(
    after(input, { inputTokens: 1000, outputTokens: 1 }),
    'generation-limit',
  );
  assert.equal(input.usage().steps, 1);
  const output = budget();
  assert.equal(
    after(output, { inputTokens: 1, outputTokens: 1024 }),
    'generation-limit',
  );
  assert.equal(output.usage().steps, 1);
});

test('AGT-31 AGT-33 AGT-114 a tool terminal has one final step per reserved submission, then step-limit', () => {
  const state = budget({ maxSteps: 6, submissionAttempts: 2 }, true);
  state.finishNext();
  assert.equal(planned(state).final, true);
  assert.equal(planned(state).final, true);
  assert.equal(state.plan(0), 'step-limit');
});

test('AGT-31 AGT-93 AGT-109 a tool terminal keeps its reserved steps and attempts out of the ordinary work', () => {
  const steps = budget({ maxSteps: 4, submissionAttempts: 1 }, true);
  assert.equal(planned(steps).final, false);
  assert.equal(planned(steps).final, false);
  assert.equal(planned(steps).final, false);
  assert.equal(planned(steps).final, true);
  const attempts = budget({ maxToolAttempts: 4, submissionAttempts: 2 }, true);
  attempts.reserve(1);
  assert.equal(planned(attempts).final, false);
  attempts.reserve(1);
  assert.equal(planned(attempts).final, true);
});

test('AGT-13 AGT-93 reserved attempts give ordinals and leave the reserve to the final phase', () => {
  const state = budget({ maxToolAttempts: 5, submissionAttempts: 2 }, true);
  assert.equal(state.attemptsLeft(false), 3);
  assert.equal(state.attemptsLeft(true), 5);
  assert.equal(state.reserve(2), 0);
  assert.equal(state.reserve(1), 2);
  assert.equal(state.toolAttempts, 3);
  assert.equal(state.usage().toolAttempts, 3);
  assert.equal(state.attemptsLeft(false), 0);
  assert.equal(state.attemptsLeft(true), 2);
  // Without a tool terminal nothing is reserved.
  assert.equal(
    budget({ maxToolAttempts: 5, submissionAttempts: 2 }).attemptsLeft(false),
    5,
  );
});
