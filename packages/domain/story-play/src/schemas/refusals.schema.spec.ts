// Specification: the closed refusal set (SP-39).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  preAdmissionRefusalSchema,
  STORY_PLAY_REFUSALS,
} from './refusals.schema.js';

it('SP-39 names each refusal once', () => {
  assert.equal(new Set(STORY_PLAY_REFUSALS).size, STORY_PLAY_REFUSALS.length);
  assert.equal(STORY_PLAY_REFUSALS.length, 14);
});

it('SP-39 every refusal but start_conflict proves that nothing was started', () => {
  assert.deepEqual(
    STORY_PLAY_REFUSALS.filter(
      (code) => !preAdmissionRefusalSchema.safeParse(code).success,
    ),
    ['start_conflict'],
  );
  assert.ok(!preAdmissionRefusalSchema.safeParse('internal_error').success);
});
