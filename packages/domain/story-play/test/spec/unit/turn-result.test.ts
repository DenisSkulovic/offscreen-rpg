// Specification: how a turn's end becomes the attempt's outcome and reason (SP-46, SP-60). That the
// turn tells it whether its last work was a refused submission is proved in retrying.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { TurnCode } from '@offscreen/agents/turn';
import { resultOf, withRunOut } from '../../../src/attempt/turn-result.js';

const endOf = (code: TurnCode, submissionRefused = false) =>
  withRunOut(resultOf(code), code, submissionRefused);

const failed = (reason: string) => ({ kind: 'failed', reason });

it('SP-46 a turn that met its deadline, was cancelled or lost its model says so, whatever it last submitted', () => {
  for (const [code, reason] of [
    ['deadline', 'deadline'],
    ['cancelled', 'cancelled'],
    ['generation-failed', 'model_failure'],
    ['effect-failed', 'model_failure'],
  ] as const) {
    assert.deepEqual(endOf(code), failed(reason));
    assert.deepEqual(endOf(code, true), failed(reason));
  }
});

it('SP-46 SP-60 work that ran out is a work limit, and an invalid proposal only when its last work was a refused submission', () => {
  for (const code of [
    'step-limit',
    'context-limit',
    'generation-limit',
    'capacity-limit',
    'invalid-proposal',
  ] as const) {
    assert.deepEqual(endOf(code), failed('work_limit'));
    assert.deepEqual(endOf(code, true), failed('invalid_proposal'));
  }
});

it('SP-42 SP-46 an unknown outcome holds the attempt and a sealed one is sealed, never a failure', () => {
  assert.deepEqual(endOf('unknown-effect', true), {
    kind: 'held',
    reason: 'unknown_tool_effect',
  });
  assert.deepEqual(endOf('generation-unresolved', true), {
    kind: 'held',
    reason: 'unknown_model_outcome',
  });
  assert.deepEqual(endOf('ok'), { kind: 'sealed' });
});
