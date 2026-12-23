// Specification: a story erased around its illustration's job, SP-218 (Durable).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  withCase,
  stored,
  awaitDeleted,
  leaveOnly,
  awaitAccepted,
} from '../../fixtures/illustration-cases.js';

describe('SP-218 erasure around an illustration', () => {
  it('SP-204 SP-216 SP-218 a story erased before the job finishes stores nothing, closes its operation failed and leaves no record', async () => {
    await withCase(
      { delayMs: 3000 },
      async ({ h, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        const [operation] = await h.rows<{ outcome: string | null }>(
          `select outcome from usage_operation
            where story_id = $1 and purpose = 'story-illustration'`,
          [storyId],
        );
        assert.equal(operation?.outcome, 'failed');
      },
    );
  });

  it('SP-204 SP-218 a job meeting the erasure queues its provider job for disposal, and the recovery pass confirms it and ends the disposal', async () => {
    await withCase(
      { delayMs: 3000 },
      async ({ h, generator, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        const queued = await h.rows<{ request_id: string; mode: string }>(
          'select request_id, route as mode from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
          [illustrationId],
        );
        assert.equal(queued.length, 1);
        assert.equal(queued[0]?.mode, 'scripted');
        await h.runRecovery();
        assert.deepEqual(generator.disposed, [queued[0].request_id]);
        assert.deepEqual(
          await h.rows(
            'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
            [illustrationId],
          ),
          [],
        );
      },
    );
  });

  it('SP-218 a story erased after its image is shown queues the image and job; the recovery pass deletes the image and the disposal', async () => {
    await withCase(
      {},
      async ({ h, generator, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
        assert.ok((await stored(h, storage, illustrationId)) !== undefined);
        await h.eraseWithoutRequest(storyId);
        assert.equal(
          (
            await h.rows(
              'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
              [illustrationId],
            )
          ).length,
          1,
        );
        assert.ok((await stored(h, storage, illustrationId)) !== undefined);
        await h.runRecovery();
        assert.equal(await stored(h, storage, illustrationId), undefined);
        assert.equal(generator.disposed.length, 1);
        assert.deepEqual(
          await h.rows(
            'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
            [illustrationId],
          ),
          [],
        );
      },
    );
  });

  it('SP-218 a provider that is not finished with the job leaves the disposal for a later pass', async () => {
    await withCase(
      { dispose: 'not_finished' },
      async ({ h, generator, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        assert.equal(
          (await h.awaitIllustration(illustrationId)).state,
          'shown',
        );
        await h.eraseWithoutRequest(storyId);
        await h.runRecovery();
        assert.equal(generator.disposed.length, 1);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        assert.equal(
          (
            await h.rows(
              'select 1 from model_image_job_disposal where id = (select id from model_image_job where subject = $1)',
              [illustrationId],
            )
          ).length,
          1,
        );
      },
    );
  });

  it('SP-218 a story erased before the job ends by a provider failure leaves no record', async () => {
    await withCase(
      { delayMs: 2000, result: 'failure' },
      async ({ h, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await new Promise((resolve) => setTimeout(resolve, 500));
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        const [operation] = await h.rows<{ outcome: string | null }>(
          `select outcome from usage_operation
            where story_id = $1 and purpose = 'story-illustration'`,
          [storyId],
        );
        assert.equal(operation?.outcome, 'failed');
      },
    );
  });

  it('SP-218 MEX-39 a story erased before the job reaches its deadline leaves no record', async () => {
    await withCase(
      { delayMs: 120_000 },
      async ({ h, storyId, illustrationId }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await leaveOnly(h, illustrationId, 6_000);
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
      },
    );
  });
});
