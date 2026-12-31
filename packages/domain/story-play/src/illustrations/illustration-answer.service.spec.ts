// Specification: what the story answers to the image job: who may go on, what a delivered or failed
// job means for the passage, and the notice to readers (SP-214, SP-218).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { storedRows } from '@offscreen/db/testing';
import { modelImageJob } from '@offscreen/image-jobs/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import { createIllustrationJobConsumer } from '@offscreen/illustrations';
import { storyIllustration } from '@offscreen/illustrations/db';
import { IllustrationAnswerService } from './illustration-answer.service.js';
import { createStoryPlayWorkerServices } from '../story-play-worker.module.js';
import { configOver } from '../../test/fixtures/illustration-config.js';
import {
  ILLUSTRATION,
  NOW,
  JOB,
  OPERATION,
  PASSAGE,
  STORY,
  TEXT,
  USER,
  erasedScope,
  rowOf,
  serverOf,
  settingRow,
  storyUsage,
  writes,
  type Tables,
} from '../../test/fixtures/illustration-fixtures.js';
import {
  fakeAccess,
  hostOver,
  passagesOver,
  type AccessOptions,
} from '../../test/fixtures/illustration-service-fixtures.js';

const record = () => ({
  story_illustration: [
    rowOf(storyIllustration, {
      id: ILLUSTRATION,
      story_id: STORY,
      passage_number: PASSAGE,
      actor_id: USER,
    }),
  ],
});

function answerOver(
  options: {
    erased?: boolean;
    noRecord?: boolean;
    change?: (tables: Tables) => Tables;
    access?: AccessOptions;
  } = {},
) {
  const tables: Tables = {
    story_passage: [{ number: PASSAGE, text_id: TEXT }],
    story_setting: [settingRow()],
    ...(options.noRecord ? { story_illustration: [] } : record()),
  };
  const { db, statements } = serverOf(
    (options.change ?? ((t: Tables) => t))(tables),
    options.erased ? [erasedScope] : [],
  );
  const access = fakeAccess(db, options.access);
  const host = hostOver();
  const answer = createIllustrationJobConsumer({
    db,
    clock: () => NOW,
    story: new IllustrationAnswerService(
      access,
      passagesOver(),
      createTextStore(),
      host.client,
    ),
  });
  const inTx = <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work);
  return { answer, inTx, statements, access, host };
}

const noPassage = (t: Tables) => ({ ...t, story_passage: [] });

it('SP-214: the record, the story, the passage and the requester decide whether the job may go on: continue, stop or gone', async () => {
  for (const [options, expected] of [
    [{}, 'continue'],
    [{ noRecord: true }, 'gone'],
    [{ erased: true }, 'gone'],
    [{ access: { mayPlay: false } }, 'stop'],
    [{ change: noPassage }, 'stop'],
  ] as const) {
    const h = answerOver(options);
    assert.equal(
      await h.inTx((tx) => h.answer.admit(tx, ILLUSTRATION)),
      expected,
    );
  }
});

it('SP-312: the lock is the story lock; a record that is gone has none to take', async () => {
  const present = answerOver();
  await present.inTx((tx) => present.answer.lock(tx, ILLUSTRATION));
  assert.deepEqual(present.access.locked, [STORY]);
  const absent = answerOver({ noRecord: true });
  await absent.inTx((tx) => absent.answer.lock(tx, ILLUSTRATION));
  assert.deepEqual(absent.access.locked, []);
});

it('IL-10: a delivered job makes the illustration shown and a failed one failed with the job reason, only while pending', async () => {
  for (const [outcome, state, failure] of [
    [{ kind: 'delivered' }, 'shown', null],
    [{ kind: 'failed', reason: 'deadline' }, 'failed', 'deadline'],
  ] as const) {
    const h = answerOver();
    await h.inTx((tx) => h.answer.finish(tx, ILLUSTRATION, outcome));
    const [update] = writes(h.statements, 'update', 'story_illustration');
    assert.ok(update);
    assert.deepEqual(update.values.slice(0, 2), [state, failure]);
    assert.ok(update.values.includes('pending'));
  }
});

it('SP-180: the readers of the story are told, and a record that is gone tells nobody', async () => {
  const h = answerOver();
  await h.answer.notify(ILLUSTRATION);
  assert.deepEqual(h.host.notified, [STORY]);
  const none = answerOver({ noRecord: true });
  await none.answer.notify(ILLUSTRATION);
  assert.deepEqual(none.host.notified, []);
});

it('SP-212 SP-218: ordering the job of an illustration that is gone ends it, and what Usage reserved for it is released', async () => {
  const usage = storyUsage({
    allocations: [
      {
        source: 'image',
        provider: 'scripted',
        item: 'scripted/image',
        capMicrousd: 40_000n,
      },
    ],
  });
  const job = rowOf(modelImageJob, {
    id: JOB,
    subject: ILLUSTRATION,
    route: 'scripted',
    operation_id: OPERATION,
    state: 'pending',
    submission: 'unsent',
  });
  const { db } = serverOf({ model_image_job: [job] }, [
    {
      statement: 'update "model_image_job" set',
      values: ['failed', 'gone', JOB],
      answer: storedRows([job]),
    },
  ]);
  const { config } = configOver(db, { usage });
  const { imageJobs } = createStoryPlayWorkerServices(config, {});
  assert.ok(imageJobs !== undefined);
  const result = await imageJobs.submission.order(
    JOB,
    new AbortController().signal,
  );
  assert.deepEqual(result, { kind: 'ended' });
  const held = usage.operation(OPERATION);
  assert.equal(held?.outcome, 'failed');
  assert.deepEqual(
    held.attempts.map(({ state }) => state),
    ['released'],
  );
});
