// Specification: the three-passage journey through the real workflows (VERIFICATION.md, Durable).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { submitting, type DurableHarness } from '../../fixtures/harness.js';
import { isRefusal, type Result } from '../../fixtures/target.js';

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

let temporal: TemporalHost;
let h: DurableHarness;
beforeAll(async () => {
  temporal = await startTemporal();
  h = await provisionDurable(temporal);
});
afterAll(async () => {
  await h.cleanup();
  await temporal.close();
});

describe('the durable journey', () => {
  it('SP-50 SP-120 SP-121 prompt start, passage 1, choose, passage 2, choose, passage 3, scripted, through the real workflows', async () => {
    const owner = await h.participant();
    const { storyId } = granted(
      await h.play.start(owner, {
        clientKey: randomUUID(),
        mode: 'scripted',
        maximum: h.policy.opening.scripted.cap,
        prompt: 'A lamp that burns without oil.',
      }),
    );

    for (let passage = 1; passage <= 3; passage += 1) {
      const attemptId = h.started.at(-1);
      assert.ok(attemptId !== undefined);
      await h.execute(
        attemptId,
        h.storyteller(submitting({ text: `Passage ${String(passage)}.` })),
      );
      assert.deepEqual(await h.awaitEnd(attemptId), {
        state: 'published',
        passage,
      });
      const view = granted(await h.play.readStory(owner, storyId));
      assert.equal(view.passage?.number, passage);
      assert.equal(view.passage.text, `Passage ${String(passage)}.`);
      assert.equal(view.mode, 'scripted');
      assert.equal((await h.operationOf(attemptId))?.state, 'delivered');
      if (passage < 3) {
        const maximum = await h.maximumFor(owner, storyId);
        granted(
          await h.play.choose(owner, { storyId, passage, option: 0, maximum }),
        );
      }
    }
    assert.deepEqual(
      granted(await h.play.listPassages(owner, storyId)).items.map(
        (p) => p.number,
      ),
      [3, 2, 1],
    );
  });
});
