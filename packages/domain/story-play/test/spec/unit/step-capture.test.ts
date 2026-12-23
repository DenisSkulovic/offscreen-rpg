// Specification: what a step's stored capture keeps of the two prompts (SP-222, SP-146).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toStepCapture } from '../../../src/steps/admission/step-capture.mapper.js';
import { stepContext } from '../../../src/story/step-context.mapper.js';

const capture = {
  storyId: 's',
  libraryId: 'l',
  configurationRevision: 1,
  direction: 'A lamp.',
  storytellerPrompt: 'Speak like a pirate.',
  profile: {
    profileId: 'p',
    revisionId: 'r',
    revision: 1,
    skillVersionIds: [],
  },
  references: [],
};

it('SP-222 SP-146 a stored capture holds neither prompt, only whether the story has its own', () => {
  const kept = toStepCapture(capture);
  assert.doesNotMatch(JSON.stringify(kept), /pirate|A lamp/);
  assert.equal(kept.ownStorytellerPrompt, true);
  const without = toStepCapture({ ...capture, storytellerPrompt: null });
  assert.equal(without.ownStorytellerPrompt, false);
});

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
  const continuation = { latestPassage: 'p', chosenOption: 'o' };
  assert.equal(
    stepContext({ capture, policy, continuation, atHand: [] }).task.kind,
    'continuation',
  );
});
