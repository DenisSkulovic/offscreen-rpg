// Specification: what a step's stored capture keeps of the prompts and the profile (SP-222, SP-146).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toStepCapture } from './step-capture.mapper.js';
import { capture } from '../../../test/fixtures/step-capture.js';

it('SP-222 SP-146 a stored capture holds neither prompt nor the profile’s instructions, only whether the story has its own', () => {
  const kept = toStepCapture(capture);
  assert.doesNotMatch(JSON.stringify(kept), /pirate|A lamp|plainly/);
  assert.equal(kept.ownStorytellerPrompt, true);
  const without = toStepCapture({ ...capture, storytellerPrompt: null });
  assert.equal(without.ownStorytellerPrompt, false);
});
