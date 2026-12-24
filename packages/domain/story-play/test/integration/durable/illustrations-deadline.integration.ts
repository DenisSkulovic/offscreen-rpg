// Specification: an illustration job that is interrupted or meets its deadline, SP-215 and MEX-39 (Durable).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  provisionDurable,
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import { illustrationGenerator } from '../../fixtures/harness.js';
import {
  QUOTE,
  granted,
  withCase,
  assertCostsQuote,
  operationOf,
  stored,
  leaveOnly,
  awaitAccepted,
} from '../../fixtures/illustration-cases.js';

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal();
});
afterAll(async () => {
  await temporal.close();
});

describe('SP-215 MEX-39 an illustration job interrupted or out of time', () => {
  it('SP-215 a job left at sending when the workflow restarts is never sent again: the hold stays and the illustration fails', async () => {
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
      const { illustrationId } = granted(
        await h.play.requestIllustration(owner, {
          storyId,
          passage: 1,
          maximum: QUOTE,
        }),
      );
      await h.startIllustration(illustrationId);
      for (;;) {
        const [row] = await h.rows<{ submission: string }>(
          'select submission from model_image_job where subject = $1',
          [illustrationId],
        );
        if (row?.submission === 'sending') {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
      assert.equal(attempts, 1);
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

  it('MEX-39 a completion later than the deadline settles at the quote and publishes nothing', async () => {
    await withCase(
      temporal,
      { delayMs: 120_000 },
      async ({ h, generator, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 1_000);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'deadline');
        assert.ok(done.requestId !== null);
        const operation = await operationOf(h, illustrationId);
        assertCostsQuote(operation);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        // MEX-39: the job is cancelled once at the provider, and costs its quote regardless.
        assert.deepEqual(generator.cancelled, [done.requestId]);
      },
    );
  });
});
