// Specification: what the story answers to the image job: who may go on, the prompt from the
// published passage, what a delivered or failed job means for the passage, and the notice to
// readers (SP-214, SP-216, SP-218).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { storedRows } from '@offscreen/db/testing';
import { modelImageJob } from '@offscreen/model-execution/db';
import { createTextStore } from '@offscreen/text-versioning/store';
import { storyIllustration } from '../db/tables/illustration.table.js';
import { IllustrationAnswerService } from './illustration-answer.service.js';
import { IllustrationJobService } from './passage-illustration/jobs/illustration-job.service.js';
import { createStoryPlayWorkerServices } from '../story-play-worker.module.js';
import { configOver } from '../../test/fixtures/illustration-config.js';
import {
  ILLUSTRATION,
  JOB,
  OPERATION,
  PASSAGE,
  STORY,
  USER,
  erasedScope,
  passageOf,
  rowOf,
  serverOf,
  storyUsage,
  writes,
  type Tables,
} from '../../test/fixtures/illustration-fixtures.js';
import {
  fakeAccess,
  hostOver,
  passagesOver,
  recordsOver,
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

async function answerOver(
  text: string,
  options: {
    erased?: boolean;
    noRecord?: boolean;
    erasedText?: boolean;
    change?: (tables: Tables) => Tables;
    access?: AccessOptions;
  } = {},
) {
  const { tables, extra } = await passageOf(text, {
    erased: options.erasedText,
  });
  const all = (options.change ?? ((t: Tables) => t))({
    ...tables,
    ...(options.noRecord ? { story_illustration: [] } : record()),
  });
  const { db, statements } = serverOf(
    all,
    options.erased ? [erasedScope, ...extra] : extra,
  );
  const access = fakeAccess(db, options.access);
  const host = hostOver();
  const answer = new IllustrationJobService(
    recordsOver(db),
    new IllustrationAnswerService(
      access,
      passagesOver(),
      createTextStore(),
      host.client,
    ),
  );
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
    const h = await answerOver('text', options);
    assert.equal(
      await h.inTx((tx) => h.answer.admit(tx, ILLUSTRATION)),
      expected,
    );
  }
});

const promptOver = async (
  text: string,
  options: Parameters<typeof answerOver>[1] = {},
) => {
  const h = await answerOver(text, options);
  return h.inTx((tx) => h.answer.prompt(tx, ILLUSTRATION));
};

it('SP-313: the prompt is the published passage text behind a fixed prefix', async () => {
  assert.equal(
    await promptOver('The fox crossed the river.'),
    'Illustration of this story passage: The fox crossed the river.',
  );
});

it('SP-313: control characters other than a line feed are replaced by spaces', async () => {
  assert.equal(
    await promptOver('one\u0007two\nthree\u007Ffour'),
    'Illustration of this story passage: one two\nthree four',
  );
});

it('SP-313: a long passage is cut to the prompt bound at a character boundary', async () => {
  const prompt = await promptOver('é'.repeat(3000));
  assert.ok(prompt !== undefined);
  assert.ok(Buffer.byteLength(prompt, 'utf8') <= 2000);
  assert.ok(!prompt.includes('\uFFFD'));
  assert.ok(prompt.startsWith('Illustration of this story passage: éé'));
});

it('SP-313: a passage whose text is erased, blank or missing, or a record that is gone, gives no prompt', async () => {
  for (const [text, options] of [
    ['gone', { erasedText: true }],
    ['   \n ', {}],
    ['text', { change: noPassage }],
    ['text', { noRecord: true }],
  ] as const) {
    assert.equal(await promptOver(text, options), undefined);
  }
});

it('SP-312: the lock is the story lock; a record that is gone has none to take', async () => {
  const present = await answerOver('text');
  await present.inTx((tx) => present.answer.lock(tx, ILLUSTRATION));
  assert.deepEqual(present.access.locked, [STORY]);
  const absent = await answerOver('text', { noRecord: true });
  await absent.inTx((tx) => absent.answer.lock(tx, ILLUSTRATION));
  assert.deepEqual(absent.access.locked, []);
});

it('SP-216: a delivered job makes the illustration shown and a failed one failed with the job reason, only while pending', async () => {
  for (const [outcome, state, failure] of [
    [{ kind: 'delivered' }, 'shown', null],
    [{ kind: 'failed', reason: 'deadline' }, 'failed', 'deadline'],
  ] as const) {
    const h = await answerOver('text');
    await h.inTx((tx) => h.answer.finish(tx, ILLUSTRATION, outcome));
    const [update] = writes(h.statements, 'update', 'story_illustration');
    assert.ok(update);
    assert.deepEqual(update.values.slice(0, 2), [state, failure]);
    assert.ok(update.values.includes('pending'));
  }
});

it('SP-216: the readers of the story are told, and a record that is gone tells nobody', async () => {
  const h = await answerOver('text');
  await h.answer.notify(ILLUSTRATION);
  assert.deepEqual(h.host.notified, [STORY]);
  const none = await answerOver('text', { noRecord: true });
  await none.answer.notify(ILLUSTRATION);
  assert.deepEqual(none.host.notified, []);
});

it('SP-212 SP-218: authorizing the job of an illustration that is gone ends it, and what Usage reserved for it is released', async () => {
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
  const result = await imageJobs.submission.authorize(JOB);
  assert.deepEqual(result, { next: 'end' });
  const held = usage.operation(OPERATION);
  assert.equal(held?.outcome, 'failed');
  assert.deepEqual(
    held.attempts.map(({ state }) => state),
    ['released'],
  );
});
