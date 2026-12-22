// Specification: the Storyteller's work limits come from the execution policy carried with the
// admission (SP-197).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { calculateTurnLimits } from '../../../src/writing-a-passage/turn-limits.rules.js';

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
