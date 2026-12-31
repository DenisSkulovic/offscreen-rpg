// Specification: the job of a picture that has no stored prompt, as a server of C2 can still order one,
// with the real services over a database (IL-48, IMJ-23).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, it } from 'vitest';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { offerPictures } from '../fixtures/illustration-offers.js';
import {
  illustrationGenerator,
  provision,
  type Harness,
} from '../fixtures/harness.js';
import { isRefusal } from '../fixtures/target.js';

const generator = illustrationGenerator();
let h: Harness;
beforeAll(async () => {
  h = await provision({ illustrations: { generator } });
});
afterAll(async () => {
  await h.cleanup();
});

it('IL-48 a picture without a stored prompt is not drawn: its job ends unsent, nothing is charged and it fails', async () => {
  const { imageJobs } = createStoryPlayWorkerServices(h.internals.config, {});
  assert.ok(imageJobs !== undefined);
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  await offerPictures(h, storyId);
  const asked = await h.play.requestPicture(owner, {
    storyId,
    passage: 1,
    offer: 1,
    lastAttempt: null,
  });
  assert.ok(!isRefusal(asked));
  // As a picture from before offers is kept: of an offer without words.
  await h.exec(
    'insert into story_illustration_offer (story_id, passage_number, number) values ($1, 1, 3)',
    [storyId],
  );
  await h.exec('update story_illustration set offer_number = 3 where id = $1', [
    asked.illustrationId,
  ]);
  const [row] = await h.rows<{ job_id: string }>(
    'select job_id from story_illustration where id = $1',
    [asked.illustrationId],
  );
  const jobId = row?.job_id ?? '';
  assert.deepEqual(await imageJobs.submission.authorize(jobId), {
    next: 'submit',
  });

  assert.deepEqual(
    await imageJobs.submission.submit(jobId, new AbortController().signal),
    { next: 'end' },
  );

  assert.equal(generator.submits, 0);
  assert.deepEqual(
    await h.rows(
      `select i.state, i.failure, a.source, a.state as attempt, a.cost_usd::float as cost
         from story_illustration i
         join model_image_job j on j.id = i.job_id
         join usage_attempt a on a.operation_id = j.operation_id
        where i.id = $1`,
      [asked.illustrationId],
    ),
    [
      {
        state: 'failed',
        failure: 'prompt_unavailable',
        source: 'image',
        attempt: 'released',
        cost: null,
      },
    ],
  );
});
