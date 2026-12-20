// Specification: a story whose mode has no illustration generator, SP-209 (VERIFICATION.md, Integration).
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  ILLUSTRATION_UNIT_PRICE_MICROUSD,
  provision,
  type Harness,
} from '../harness.js';
import { isRefusal } from '../target.js';

const QUOTE = String(ILLUSTRATION_UNIT_PRICE_MICROUSD);

describe('SP-209 a story without a generator', () => {
  let bare: Harness;
  before(async () => {
    bare = await provision();
  });
  after(async () => {
    await bare.cleanup();
  });

  it('SP-209 asking is refused writing_unavailable and the passage carries no illustration', async () => {
    const owner = await bare.participant();
    const { storyId } = await bare.startedStory(owner);
    assert.deepEqual(
      await bare.play.requestIllustration(owner, {
        storyId,
        passage: 1,
        maximum: QUOTE,
      }),
      { refused: 'writing_unavailable' },
    );
    const passage = await bare.play.readPassage(owner, storyId, 1);
    assert.ok(!isRefusal(passage));
    assert.equal(passage.illustration, undefined);
  });
});
