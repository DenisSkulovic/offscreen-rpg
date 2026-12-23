// Specification: what a step's stored capture keeps of the two prompts (SP-222, SP-146).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toStepCapture } from './step-capture.mapper.js';
import { capture } from '../../../test/fixtures/step-capture.js';

it('SP-222 SP-146 a stored capture holds neither prompt, only whether the story has its own', () => {
  const kept = toStepCapture(capture);
  assert.doesNotMatch(JSON.stringify(kept), /pirate|A lamp/);
  assert.equal(kept.ownStorytellerPrompt, true);
  const without = toStepCapture({ ...capture, storytellerPrompt: null });
  assert.equal(without.ownStorytellerPrompt, false);
});
