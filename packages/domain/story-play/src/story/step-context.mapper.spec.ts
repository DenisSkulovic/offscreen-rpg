// Specification: what a step's stored capture keeps of the two prompts (SP-222, SP-146).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { stepContext } from './step-context.mapper.js';
import { capture } from '../../test/fixtures/step-capture.js';

it('SP-53 the step’s context carries the direction and never the storyteller prompt, which goes in the instructions', () => {
  const policy = { cap: '1', steps: 1, toolCalls: 1, tokens: 1, deadlineMs: 1 };
  const opening = stepContext({
    capture,
    policy,
    continuation: null,
    atHand: [],
  });
  assert.equal(opening.direction, 'A lamp.');
  assert.doesNotMatch(JSON.stringify(opening), /pirate/);
  const continuation = {
    latestPassage: 'p',
    latestScene: undefined,
    latestNumber: 1,
    chosenOption: 'o',
  };
  assert.equal(
    stepContext({ capture, policy, continuation, atHand: [] }).task.kind,
    'continuation',
  );
});

it('SP-289 the step’s context says how many calls one model step may propose', () => {
  const policy = { cap: '1', steps: 2, toolCalls: 3, tokens: 4, deadlineMs: 5 };
  const { limits } = stepContext({
    capture,
    policy,
    continuation: null,
    atHand: [],
  });
  assert.deepEqual(limits, {
    steps: 2,
    toolCalls: 3,
    tokens: 4,
    callsPerStep: 16,
  });
});
