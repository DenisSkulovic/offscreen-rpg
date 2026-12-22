// Specification: an illustration job that is interrupted or meets its deadline, SP-215 and MEX-39 (Durable).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { provisionDurable } from '../durable-harness.js';
import { illustrationGenerator } from '../harness.js';
import {
  QUOTE,
  granted,
  withCase,
  operationOf,
  stored,
  leaveOnly,
  awaitAccepted,
} from '../illustration-cases.js';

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
    const h = await provisionDurable({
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
      assert.equal(operation.attempt_state, 'authorized');
      assert.equal(operation.cost, null);
      assert.equal(operation.flags, '1');
    } finally {
      await h.cleanup();
    }
  });

  it('MEX-39 a completion later than the deadline settles unknown with the request id and publishes nothing', async () => {
    await withCase(
      { delayMs: 120_000 },
      async ({ h, generator, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 3_000);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.state, 'failed');
        assert.equal(done.failure, 'deadline');
        assert.ok(done.requestId !== null);
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.cost, null);
        assert.equal(operation.flags, '1');
        assert.equal(operation.effect_id, done.requestId);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        // MEX-39: the job is cancelled once at the provider; the hold stays regardless.
        assert.deepEqual(generator.cancelled, [done.requestId]);
      },
    );
  });

  it('MEX-39 a cancellation the provider cannot answer, or that throws, still ends the illustration as deadline with the hold kept', async () => {
    for (const make of [
      (g: ReturnType<typeof illustrationGenerator>) => g,
      (g: ReturnType<typeof illustrationGenerator>) => ({
        ...g,
        cancel: () => Promise.reject(new Error('the provider is down')),
      }),
    ]) {
      const base = illustrationGenerator({
        delayMs: 120_000,
        cancel: 'unavailable',
      });
      const h = await provisionDurable({
        illustrations: { generator: make(base) },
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
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 3_000);
        const done = await h.awaitIllustration(illustrationId);
        assert.equal(done.failure, 'deadline');
        const operation = await operationOf(h, illustrationId);
        assert.equal(operation.attempt_state, 'authorized');
        assert.equal(operation.flags, '1');
      } finally {
        await h.cleanup();
      }
    }
  });

  it('MEX-29 a job with less than its send margin left is never sent: the attempt is released and nothing is spent', async () => {
    await withCase({}, async ({ h, illustrationId, generator }) => {
      await leaveOnly(h, illustrationId, 60_000);
      await h.startIllustration(illustrationId);
      const done = await h.awaitIllustration(illustrationId);
      assert.equal(done.state, 'failed');
      assert.equal(done.failure, 'deadline');
      assert.equal(done.submission, 'not_sent');
      assert.equal(generator.submits, 0);
      const operation = await operationOf(h, illustrationId);
      assert.equal(operation.attempt_state, 'released');
      assert.equal(operation.cost, null);
    });
  });
});
