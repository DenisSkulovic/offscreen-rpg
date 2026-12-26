// Specification: which refusals prove that nothing was started (SP-39).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { provesNothingStarted } from './refusals.rules.js';
import { STORY_PLAY_REFUSAL_STATUS } from './refusals.schema.js';

it('SP-272 every refusal at its own status but start_conflict proves that nothing was started', () => {
  const unproven = Object.entries(STORY_PLAY_REFUSAL_STATUS)
    .filter(([code, status]) => !provesNothingStarted({ code, status }))
    .map(([code]) => code);
  assert.deepEqual(unproven, ['start_conflict']);
});

it('SP-272 a code at another status, and a code outside the set, prove nothing', () => {
  for (const answer of [
    { code: 'out_of_date', status: 500 },
    { code: 'internal_error', status: 500 },
    { code: 'toString', status: 404 },
    { code: 'timeout', status: 0 },
  ]) {
    assert.ok(!provesNothingStarted(answer), answer.code);
  }
});
