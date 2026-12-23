// Specification: the closed refusal set (SP-39).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { STORY_PLAY_REFUSALS } from './refusals.schema.js';

it('SP-39 names each refusal once', () => {
  assert.equal(new Set(STORY_PLAY_REFUSALS).size, STORY_PLAY_REFUSALS.length);
  assert.equal(STORY_PLAY_REFUSALS.length, 14);
});
