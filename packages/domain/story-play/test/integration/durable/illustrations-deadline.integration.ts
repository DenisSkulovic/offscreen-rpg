// Specification: an illustration job that is interrupted or meets its deadline, IL-9 and IMJ-30 (Durable).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { illustrationGenerator } from '../../fixtures/harness.js';
import {
  granted,
  withCase,
  assertCostsQuote,
  operationOf,
  stored,
  endDeadline,
  awaitAccepted,
} from '../../fixtures/illustration-cases.js';
import { offerPictures } from '../../fixtures/illustration-offers.js';

let temporal: TemporalHost;
beforeAll(async () => {
  // The pause before a second submission is proven where it is set, in the image jobs (IMJ).
  temporal = await startTemporal({ shortWaits: true });
});
afterAll(async () => {
  await temporal.close();
});

describe('IL-9 IMJ-30 an illustration job interrupted or out of time', () => {
  it('IL-9 a job left at sending is never sent again when its submission is tried again: it costs its quote and the illustration fails', async () => {
    let attempts = 0;
    const base = illustrationGenerator();
    const crashing = {
      ...base,
      submit: () => {
        attempts += 1;
        return Promise.reject(new Error('the worker was lost while sending'));
      },
    };
    const h = await provisionDurable(temporal, {
      illustrations: { generator: crashing },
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
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.submission, 'unknown');
      assert.equal(done.failure, 'submission_unknown');
      assert.equal(attempts, 1);
      const operation = await operationOf(h, illustrationId);
      assertCostsQuote(operation);
    } finally {
      await h.cleanup();
    }
  });

  it('IMJ-30 a completion later than the deadline settles at the quote and publishes nothing', async () => {
    await withCase(
      temporal,
      { delayMs: 120_000 },
      async ({ h, generator, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await endDeadline(h, illustrationId);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'deadline');
        assert.ok(done.requestId !== null);
        const operation = await operationOf(h, illustrationId);
        assertCostsQuote(operation);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        // IMJ-30: the job is cancelled once at the provider, and costs its quote regardless.
        assert.deepEqual(generator.cancelled, [done.requestId]);
      },
    );
  });
});
