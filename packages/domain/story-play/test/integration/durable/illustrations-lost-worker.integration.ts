// Specification: a picture whose Worker is lost after the order, SP-214 and IMJ-68 (Durable).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { deferred } from '../../fixtures/deferred.js';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { illustrationGenerator } from '../../fixtures/harness.js';
import { granted, operationOf } from '../../fixtures/illustration-cases.js';
import { offerPictures } from '../../fixtures/illustration-offers.js';

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal({ shortWaits: true });
});
afterAll(async () => {
  await temporal.close();
});

describe('SP-214 IMJ-68 a picture whose Worker is lost', () => {
  // About 2.5 s each: Temporal gives a lost Worker's step away only once its heartbeats have stopped.
  it.each([
    ['while it is awaited', 'status'],
    ['while it is finished', 'result'],
  ] as const)(
    'SP-214 IMJ-68 %s is finished by another Worker, ordered and paid once',
    async (_when, call) => {
      const base = illustrationGenerator({ delayMs: 200 });
      const reached = deferred();
      const gone = deferred<never>();
      gone.promise.catch(() => undefined);
      let calls = 0;
      const h = await provisionDurable(temporal, {
        illustrations: {
          generator: {
            ...base,
            // Only the first Worker that asks the supplier this is lost.
            [call]: async (
              ...[id, options]: Parameters<typeof base.status>
            ) => {
              calls += 1;
              if (calls === 1) {
                reached.resolve(undefined);
                await gone.promise;
              }
              return await base[call](id, options);
            },
          },
        },
      });
      try {
        const owner = await h.participant();
        const { storyId } = await h.startedStory(owner, 1);
        await offerPictures(h, storyId);
        const { illustrationId } = granted(
          await h.play.requestPicture(owner, {
            storyId,
            passage: 1,
            offer: 1,
            lastAttempt: null,
          }),
        );
        await h.startIllustration(illustrationId);
        await reached.promise;
        h.loseWorkers(() => {
          gone.reject(new Error('the case of the lost Worker is over'));
        });
        await h.replaceWorker();

        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
        await h.awaitIllustrationClosed(illustrationId);
        assert.ok(calls > 1);
        assert.equal(base.submits, 1);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.outcome, 'delivered');
        assert.equal(Number(operation.cost), 0.04);
      } finally {
        await h.cleanup();
      }
    },
  );
});
