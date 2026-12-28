// Specification: the paid description of a picture around the submission of its image job, with the real
// services over a database: what is read, what is booked and what a repeated try does (SP-350 to SP-355).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, it } from 'vitest';
import { createStoryPlayWorkerServices } from '../../src/story-play-worker.module.js';
import { describerOn } from '../fixtures/describer-model.js';
import {
  ILLUSTRATION_MAXIMUM_MICROUSD,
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

/** A story whose latest passage is to be illustrated, and the Worker's part of its job, authorized. */
async function authorized(passage = 1) {
  const { config } = h.internals;
  assert.ok(config.routes.scripted !== undefined);
  const describer = describerOn(config.routes.scripted);
  const { imageJobs } = createStoryPlayWorkerServices(
    config,
    {},
    describer.models,
  );
  assert.ok(imageJobs !== undefined);
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, passage);
  const asked = await h.play.requestIllustration(owner, {
    storyId,
    passage,
    maximum: String(ILLUSTRATION_MAXIMUM_MICROUSD),
  });
  assert.ok(!isRefusal(asked));
  const [row] = await h.rows<{ job_id: string }>(
    'select job_id from story_illustration where id = $1',
    [asked.illustrationId],
  );
  const jobId = row?.job_id ?? '';
  assert.deepEqual(await imageJobs.submission.authorize(jobId), {
    next: 'submit',
  });
  const sentBefore = generator.submits;
  return {
    describer,
    storyId,
    submit: (signal = new AbortController().signal) =>
      imageJobs.submission.submit(jobId, signal),
    imagesSent: () => generator.submits - sentBefore,
    /** The illustration and what each attempt of its operation came to. */
    end: async () => ({
      illustration: (
        await h.rows(
          'select state, failure from story_illustration where id = $1',
          [asked.illustrationId],
        )
      )[0],
      attempts: await h.rows(
        `select a.source, a.state, a.cost_usd::float as cost
           from usage_attempt a join model_image_job j on j.operation_id = a.operation_id
          where j.id = $1 order by a.source`,
        [jobId],
      ),
    }),
  };
}

const DESCRIBED = { source: 'llm', state: 'settled', cost: 0.000123 };

it('SP-350 SP-351 the passage and its Story Prompt are described in one call without tools, and the image is sent', async () => {
  const run = await authorized(2);
  assert.equal((await run.submit()).next, 'poll');
  assert.equal(run.imagesSent(), 1);
  assert.equal(run.describer.requests.length, 1);
  const request = run.describer.requests[0] ?? assert.fail('no request');
  assert.deepEqual(request.tools, []);
  const material = request.messages[0]?.content ?? '';
  assert.match(material, /^PREMISE:\n\S/);
  assert.match(material, /PASSAGE:\nPassage 2\.$/);
  assert.deepEqual(await run.end(), {
    illustration: { state: 'pending', failure: null },
    attempts: [{ source: 'image', state: 'authorized', cost: null }, DESCRIBED],
  });
});

it('SP-353 a description that the model refuses sends no image: the picture fails and nothing stays held', async () => {
  const run = await authorized();
  run.describer.reply = 'refuses';
  assert.deepEqual(await run.submit(), { next: 'end' });
  assert.equal(run.imagesSent(), 0);
  const { illustration, attempts } = await run.end();
  assert.deepEqual(illustration, {
    state: 'failed',
    failure: 'prompt_unavailable',
  });
  assert.deepEqual(
    attempts.map(({ source, state }) => [source, state]),
    [
      ['image', 'released'],
      ['llm', 'settled'],
    ],
  );
});

it('SP-354 a submission that failed after the description uses the stored answer: one call is paid, one image is sent', async () => {
  const run = await authorized();
  await h.exec(`create function refuse_sending() returns trigger language plpgsql as
    $$ begin raise exception 'injected failure: the send gate'; end $$`);
  await h.exec(`create trigger refuse_sending before update on model_image_job
    for each row when (new.submission = 'sending') execute function refuse_sending()`);
  try {
    await assert.rejects(run.submit());
  } finally {
    await h.exec('drop trigger refuse_sending on model_image_job');
    await h.exec('drop function refuse_sending()');
  }
  assert.equal(run.imagesSent(), 0);
  assert.equal((await run.submit()).next, 'poll');
  assert.equal(run.describer.requests.length, 1);
  assert.equal(run.imagesSent(), 1);
  assert.deepEqual((await run.end()).attempts, [
    { source: 'image', state: 'authorized', cost: null },
    DESCRIBED,
  ]);
});

it('SP-212 SP-354 a call proven unsent is sent by a later try, twice if need be, and only the one that was sent is paid', async () => {
  const run = await authorized();
  run.describer.unsent = 2;
  await assert.rejects(run.submit(), /released/);
  await assert.rejects(run.submit(), /released/);
  assert.equal((await run.submit()).next, 'poll');
  assert.equal(run.describer.requests.length, 1);
  assert.equal(run.imagesSent(), 1);
  const { attempts } = await run.end();
  assert.deepEqual(
    attempts
      .map(({ source, state }) => `${String(source)} ${String(state)}`)
      .sort(),
    ['image authorized', 'llm released', 'llm released', 'llm settled'],
  );
});

it('SP-354 a call that was cut off by a stop is never sent again: the next try settles it and the picture fails', async () => {
  const run = await authorized();
  const stop = new AbortController();
  run.describer.onRequest = () => {
    stop.abort(new Error('the Worker stops'));
  };
  await assert.rejects(run.submit(stop.signal), /the Worker stops/);
  assert.equal((await run.end()).illustration?.state, 'pending');
  assert.deepEqual(await run.submit(), { next: 'end' });
  assert.equal(run.describer.requests.length, 1);
  assert.equal(run.imagesSent(), 0);
  const { illustration, attempts } = await run.end();
  assert.equal(illustration?.failure, 'prompt_unavailable');
  assert.deepEqual(
    attempts.map(({ source, state }) => [source, state]),
    [
      ['image', 'released'],
      ['llm', 'settled'],
    ],
  );
});

it('SP-350 nothing is described for somebody who may no longer play', async () => {
  const run = await authorized();
  await h.exec(
    'update story_member set can_admin = false, can_play = false where story_id = $1',
    [run.storyId],
  );
  assert.deepEqual(await run.submit(), { next: 'end' });
  assert.deepEqual([run.describer.requests.length, run.imagesSent()], [0, 0]);
  const { illustration, attempts } = await run.end();
  assert.deepEqual(illustration, { state: 'failed', failure: 'stopped' });
  assert.ok(attempts.every(({ state }) => state === 'released'));
});

it('SP-355 the description and what it was written from are erased with the story', async () => {
  const run = await authorized();
  await run.submit();
  const readable = async () =>
    (
      await h.rows(
        `select 1 from model_call c join model_image_job j on j.operation_id = c.operation_id
           join stored_text t on t.id in (c.input_text_id, c.result_text_id)
          where c.scope_id = $1 and t.payload is not null`,
        [run.storyId],
      )
    ).length;
  assert.equal(await readable(), 2);
  await h.eraseWithoutRequest(run.storyId);
  assert.equal(await readable(), 0);
});
