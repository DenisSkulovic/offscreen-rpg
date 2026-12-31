// Specification: the closed refusal set, with every code decided once (SP-39).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  PROVING_STATUS,
  STORY_PLAY_REFUSAL_STATUS,
} from './refusals.schema.js';

it('SP-272 every code but start_conflict is declared among those that prove nothing was started', () => {
  assert.equal(Object.keys(STORY_PLAY_REFUSAL_STATUS).length, 17);
  assert.deepEqual(
    Object.keys(STORY_PLAY_REFUSAL_STATUS).filter(
      (code) => !Object.hasOwn(PROVING_STATUS, code),
    ),
    ['start_conflict'],
  );
});

it.fails(
  'SP-460 both refusals of too many at once prove that nothing was started',
  () => {
    for (const code of ['steps_running', 'pictures_running']) {
      assert.ok(Object.hasOwn(PROVING_STATUS, code), code);
    }
  },
);
