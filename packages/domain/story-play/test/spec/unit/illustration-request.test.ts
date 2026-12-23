// Specification: the admission of an illustration request: the payer, play authority, a live
// story and a published passage, the live record that is replayed, the quote the participant
// confirmed, and the start that never turns a committed request into a refusal (SP-208 to SP-213).
import { getTableConfig } from 'drizzle-orm/pg-core';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { SpendingService } from '../../../src/spending/spending.service.js';
import type { IllustrationJob } from '../../../src/story-play-config.types.js';
import { createModelExecutionServices } from '@offscreen/model-execution';
import { fakeUsage, type FakeUsage } from '@offscreen/usage/testing';
import { storyIllustration } from '../../../src/db/tables/illustrations.js';
import { requestIllustration } from '../../../src/illustrations/request.js';
import { configOver, QUOTE } from './illustration-config.js';
import {
  ILLUSTRATION,
  JOB,
  OPERATION,
  PASSAGE,
  STORY,
  USER,
  erasedScope,
  memberRow,
  rowOf,
  serverOf,
  settingRow,
  storyRow,
  storyUsage,
  writes,
  type Tables,
} from './illustration-fixtures.js';

const base = (): Tables => ({
  story: [storyRow()],
  story_member: [memberRow(true)],
  story_passage: [{ number: PASSAGE }],
  story_setting: [settingRow()],
  story_illustration: [],
});

const imageJobsOf = ({
  db,
  usage,
  clock,
}: ReturnType<typeof configOver>['config']) =>
  createModelExecutionServices({ db, usage, clock }).imageJobs;

async function requestOver(
  change: (tables: Tables) => Tables = (t) => t,
  options: {
    deployment?: 'development' | 'release';
    erased?: boolean;
    start?: () => Promise<void>;
    notify?: () => Promise<void>;
    usage?: FakeUsage;
  } = {},
  input: unknown = { storyId: STORY, passage: PASSAGE, maximum: QUOTE },
) {
  const { db, statements } = serverOf(
    change(base()),
    options.erased ? [erasedScope] : [],
  );
  const started: string[] = [];
  const { config, usage } = configOver(db, {
    ...(options.usage && { usage: options.usage }),
    ...(options.deployment && { deployment: options.deployment }),
    start: async (job) => {
      started.push(job.illustrationId);
      await options.start?.();
    },
    ...(options.notify && { notify: options.notify }),
  });
  const result = await requestIllustration(
    new SpendingService(config.db, config.usage),
    imageJobsOf(config),
    config,
    { actor: { userId: USER }, input },
  );
  return { result, statements, started, usage };
}

const nothingOpened = ({
  statements,
  usage,
}: Pick<Awaited<ReturnType<typeof requestOver>>, 'statements' | 'usage'>) => {
  assert.equal(
    writes(statements, 'insert into', 'story_illustration').length,
    0,
  );
  assert.deepEqual(usage.inputsOf('openOperation'), []);
};

it('SP-208: an input that is not a story, a passage and a maximum is invalid_input and touches nothing', async () => {
  for (const input of [
    {},
    { storyId: 'x', passage: PASSAGE, maximum: QUOTE },
    { storyId: STORY, passage: 0, maximum: QUOTE },
    { storyId: STORY, passage: PASSAGE, maximum: QUOTE, extra: true },
  ]) {
    const { result, statements } = await requestOver(undefined, {}, input);
    assert.deepEqual(result, { refused: 'invalid_input' });
    assert.equal(statements.length, 0);
  }
});

it('SP-208, SP-36: a payer Usage does not know is writing_unavailable and opens nothing', async () => {
  const run = await requestOver(undefined, { usage: fakeUsage() });
  assert.deepEqual(run.result, { refused: 'writing_unavailable' });
  nothingOpened(run);
});

it('SP-208, SP-99: a missing story, a member who cannot play, an erased story and an unpublished passage all answer not_found', async () => {
  const cases: [Parameters<typeof requestOver>[0], boolean][] = [
    [(t) => ({ ...t, story: [] }), false],
    [(t) => ({ ...t, story_member: [] }), false],
    [
      (t) => ({
        ...t,
        story_member: [memberRow(false)],
      }),
      false,
    ],
    [(t) => t, true],
    [(t) => ({ ...t, story_passage: [] }), false],
  ];
  for (const [change, erased] of cases) {
    const run = await requestOver(change, { erased });
    assert.deepEqual(run.result, { refused: 'not_found' });
    nothingOpened(run);
  }
});

it('SP-210: a passage that already has a live illustration is answered with it, replayed, and nothing is opened or started', async () => {
  const run = await requestOver((t) => ({
    ...t,
    story_illustration: [
      rowOf(storyIllustration, {
        id: ILLUSTRATION,
        story_id: STORY,
        passage_number: PASSAGE,
        job_id: JOB,
        state: 'pending',
      }),
    ],
  }));
  assert.deepEqual(run.result, {
    illustrationId: ILLUSTRATION,
    replayed: true,
  });
  nothingOpened(run);
  assert.deepEqual(run.started, []);
});

it('SP-211: a mode without a generator offers no illustration: writing_unavailable', async () => {
  const run = await requestOver(undefined, { deployment: 'release' });
  assert.deepEqual(run.result, { refused: 'writing_unavailable' });
  nothingOpened(run);
});

it('SP-209: a maximum other than the current quote is refused with the quote, and nothing is opened', async () => {
  const run = await requestOver(undefined, undefined, {
    storyId: STORY,
    passage: PASSAGE,
    maximum: '39999',
  });
  assert.deepEqual(run.result, { refused: 'maximum_changed', maximum: QUOTE });
  nothingOpened(run);
});

it('SP-36, SP-37: a story without a recorded setting is a defect, not a refusal', async () => {
  await assert.rejects(
    requestOver((t) => ({ ...t, story_setting: [] })),
    /has no setting/u,
  );
});

async function admitted(
  options: {
    start?: () => Promise<void>;
    notify?: () => Promise<void>;
    usage?: FakeUsage;
  } = {},
) {
  const { db, statements } = serverOf(base());
  const started: IllustrationJob[] = [];
  const notified: string[] = [];
  const { config, usage } = configOver(db, {
    ...(options.usage && { usage: options.usage }),
    start: async (job) => {
      started.push(job);
      await options.start?.();
    },
    notify: async (id) => {
      notified.push(id);
      await options.notify?.();
    },
  });
  const result = await requestIllustration(
    new SpendingService(config.db, config.usage),
    imageJobsOf(config),
    config,
    {
      actor: { userId: USER },
      input: { storyId: STORY, passage: PASSAGE, maximum: QUOTE },
    },
  );
  return { result, statements, started, notified, usage };
}

it('SP-212: a first request opens one funded operation and the illustration record, then starts the job and announces the story', async () => {
  const { result, statements, started, notified, usage } = await admitted();
  assert.ok('illustrationId' in result && !result.replayed);
  const { illustrationId } = result;
  const insert = writes(statements, 'insert into', 'story_illustration');
  assert.equal(insert.length, 1);
  assert.ok(insert[0]?.values.includes(illustrationId));
  assert.ok(insert[0]?.values.includes(USER));
  const opened = usage.inputsOf('openOperation');
  assert.deepEqual(
    opened.map(({ purpose, actorId, storyId, allocations }) => ({
      purpose,
      actorId,
      storyId,
      caps: allocations.map(({ maxMicrousd }) => maxMicrousd),
    })),
    [
      {
        purpose: 'story-illustration',
        actorId: USER,
        storyId: STORY,
        caps: [BigInt(QUOTE)],
      },
    ],
  );
  assert.equal(writes(statements, 'insert into', 'model_image_job').length, 1);
  assert.deepEqual(
    started.map((job) => job.illustrationId),
    [illustrationId],
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-212: a start or an announcement lost after the commit does not undo or refuse the request', async () => {
  const quiet = console.error;
  console.error = () => undefined;
  try {
    const { result } = await admitted({
      start: () => Promise.reject(new Error('down')),
      notify: () => Promise.reject(new Error('down')),
    });
    assert.ok('illustrationId' in result);
  } finally {
    console.error = quiet;
  }
});

it('SP-36: a payer with no allowance is allowance_used_up and nothing is opened', async () => {
  const usage = storyUsage();
  usage.answer('openOperation', {
    status: 'denied',
    reason: 'account_limit_exceeded',
  });
  const { result, statements } = await admitted({ usage });
  assert.deepEqual(result, { refused: 'allowance_used_up' });
  assert.equal(
    writes(statements, 'insert into', 'story_illustration').length,
    0,
  );
});

it('SP-210, SP-212: the illustration table allows one live record per passage and one record per job, and ties both to what they name', () => {
  const config = getTableConfig(storyIllustration);
  const unique = config.indexes.map((i) => i.config);
  const live = unique.find(
    (i) => i.name === 'story_illustration_live_passage_idx',
  );
  assert.equal(live?.unique, true);
  assert.deepEqual(
    live.columns.map((c) => ('name' in c ? c.name : '')),
    ['story_id', 'passage_number'],
  );
  assert.ok(
    live.where !== undefined,
    'a failed record does not hold the passage',
  );
  assert.equal(
    unique.find((i) => i.name === 'story_illustration_job_id_idx')?.unique,
    true,
  );
  assert.deepEqual(config.foreignKeys.map((f) => f.getName()).sort(), [
    'story_illustration_job_id_fkey',
    'story_illustration_story_id_passage_number_fkey',
  ]);
  assert.deepEqual(
    config.checks.map((c) => c.name),
    ['story_illustration_state_check'],
  );
});

it('SP-36: any other answer of Usage to an illustration is a defect, never a refusal', async () => {
  for (const answer of [
    { status: 'denied', reason: 'invalid_input' },
    { status: 'existing', operationId: OPERATION },
  ] as const) {
    const usage = storyUsage();
    usage.answer('openOperation', answer);
    await assert.rejects(
      admitted({ usage }),
      /^Error: (Usage refused|unexpected operation)/,
    );
  }
});
