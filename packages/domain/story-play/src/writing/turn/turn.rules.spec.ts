// Specification: how a turn's end becomes the attempt's outcome and reason (SP-46, SP-60). That the
// turn tells it whether its last work was a refused submission is proved in retrying.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { TurnCode } from '@offscreen/agents/turn';
import { calculateTurnLimits, decideTurnEnd } from './turn.rules.js';

const endOf = (code: TurnCode, submissionRefused = false) =>
  decideTurnEnd({
    turnCode: code,
    modelFailure: undefined,
    endedOnRefusedSubmission: submissionRefused,
  });

const failed = (reason: string) => ({ kind: 'failed', reason });

it('SP-46 a turn that met its deadline, was cancelled, lost its model or proposed calls that cannot be read says so, whatever it last submitted', () => {
  for (const [code, reason] of [
    ['deadline', 'deadline'],
    ['cancelled', 'cancelled'],
    ['generation-failed', 'model_failure'],
    ['effect-failed', 'model_failure'],
    ['invalid-proposal', 'invalid_proposal'],
  ] as const) {
    assert.deepEqual(endOf(code), failed(reason));
    assert.deepEqual(endOf(code, true), failed(reason));
  }
});

it('SP-275 SP-60 work that ran out is a work limit, and an invalid proposal only when its last work was a refused submission', () => {
  for (const code of [
    'step-limit',
    'context-limit',
    'generation-limit',
    'capacity-limit',
  ] as const) {
    assert.deepEqual(endOf(code), failed('work_limit'));
    assert.deepEqual(endOf(code, true), failed('invalid_proposal'));
  }
});

it('SP-172 SP-46 an unknown outcome fails the attempt, whatever it last submitted, and only a sealed turn is sealed', () => {
  for (const code of ['unknown-effect', 'generation-unresolved'] as const) {
    assert.deepEqual(endOf(code), failed('model_failure'));
    assert.deepEqual(endOf(code, true), failed('model_failure'));
  }
  assert.deepEqual(endOf('ok'), { kind: 'sealed' });
});

it('SP-197: steps, tool calls, output tokens and the deadline are the admitted policy', () => {
  const deadlineAt = Date.parse('2026-12-20T10:05:00Z');
  const limits = calculateTurnLimits(
    { steps: 7, toolCalls: 11, tokens: 1_000 },
    deadlineAt,
  );
  assert.equal(limits.maxSteps, 7);
  assert.equal(limits.maxToolAttempts, 11);
  assert.equal(limits.maxCumulativeOutputTokens, 1_000);
  assert.equal(limits.deadlineAt, deadlineAt);
  assert.ok(
    limits.finalOutputTokens < limits.maxCumulativeOutputTokens,
    'the final step is reserved within the same allowance',
  );
});
