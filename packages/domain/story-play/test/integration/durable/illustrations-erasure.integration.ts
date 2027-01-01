// Specification: a story erased around its illustration's job, SP-218 (Durable).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  startTemporal,
  type TemporalHost,
} from '../../fixtures/durable-harness.js';
import {
  withCase,
  stored,
  awaitAccepted,
  awaitDeleted,
} from '../../fixtures/illustration-cases.js';
import { createPictureChore } from '../../../src/story-play-chores.module.js';

let temporal: TemporalHost;
beforeAll(async () => {
  temporal = await startTemporal();
});
afterAll(async () => {
  await temporal.close();
});

describe('SP-218 erasure around an illustration', () => {
  it('SP-204 IL-10 SP-218 a story erased before the job finishes stores nothing, closes its operation failed, leaves no record and queues the provider job for disposal', async () => {
    await withCase(
      temporal,
      { delayMs: 3000 },
      async ({ h, storyId, illustrationId, storage }) => {
        await h.startIllustration(illustrationId);
        await awaitAccepted(h, illustrationId);
        await h.eraseWithoutRequest(storyId);
        await awaitDeleted(h, illustrationId);
        assert.equal(await stored(h, storage, illustrationId), undefined);
        const [operation] = await h.rows<{ outcome: string | null }>(
          `select outcome from usage_operation
            where subject_id = $1 and purpose = 'story-illustration'`,
          [storyId],
        );
        assert.equal(operation?.outcome, 'failed');
        assert.deepEqual(
          await h.rows(
            `select j.request_id is not null as reached, j.route
               from model_image_job_disposal d join model_image_job j on j.id = d.id
              where j.subject = $1`,
            [illustrationId],
          ),
          [{ reached: true, route: 'scripted' }],
        );
      },
    );
  });

  it('SP-218 a story erased after its image is shown queues the image and job; the picture pass deletes the image and the disposal', async () => {
    await withCase(
      temporal,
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
        await createPictureChore(
          { db: h.db, storage, deployment: 'development' },
          { scripted: generator },
        )(new AbortController().signal);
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
});
