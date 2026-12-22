// Specification: the admission of an illustration request: the payer, play authority, a live
// story and a published passage, the live record that is replayed, the quote the participant
// confirmed, and the start that never turns a committed request into a refusal (SP-208 to SP-213).
import { getTableConfig } from 'drizzle-orm/pg-core';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { IllustrationJob } from '../../../src/commands/shared.js';
import { usageAccount, usageLimit, usageOperation } from '@offscreen/usage/db';
import { storyIllustration } from '../../../src/db/tables/illustrations.js';
import { requestIllustration } from '../../../src/illustrations/request.js';
import { configOver, QUOTE } from './illustration-config.js';
import {
  ILLUSTRATION,
  NOW,
  STORY,
  USER,
  rowOf,
  serverOf,
  writes,
  type Extra,
  type Tables,
} from './illustration-fixtures.js';

const base = (): Tables => ({
  usage_account: [rowOf(usageAccount, { id: 'account-1', user_id: USER })],
  story: [{ id: STORY }],
  story_member: [
    { id: 'member-1', can_admin: false, can_read: true, can_play: true },
  ],
  story_passage: [{ number: 1 }],
  story_setting: [{ story_id: STORY, mode: 'scripted', inspect: false }],
  story_illustration: [],
});

async function requestOver(
  change: (tables: Tables) => Tables = (t) => t,
  options: {
    deployment?: 'development' | 'release';
    erased?: boolean;
    start?: () => Promise<void>;
    notify?: () => Promise<void>;
  } = {},
  input: unknown = { storyId: STORY, passage: 1, maximum: QUOTE },
) {
  const extra: Extra = (s) =>
    options.erased && s.text.includes('from text_scope')
      ? [{ erased: true }]
      : undefined;
  const { db, statements } = serverOf(change(base()), extra);
  const started: string[] = [];
  const { config } = configOver(db, {
    ...(options.deployment && { deployment: options.deployment }),
    start: async (job) => {
      started.push(job.illustrationId);
      await options.start?.();
    },
    ...(options.notify && { notify: options.notify }),
  });
  const result = await requestIllustration(config, { userId: USER }, input);
  return { result, statements, started };
}

const nothingOpened = (statements: Parameters<typeof writes>[0]) => {
  assert.equal(
    writes(statements, 'insert into', 'story_illustration').length,
    0,
  );
  assert.equal(writes(statements, 'insert into', 'usage_operation').length, 0);
};

it('SP-208: an input that is not a story, a passage and a maximum is invalid_input and touches nothing', async () => {
  for (const input of [
    {},
    { storyId: 'x', passage: 1, maximum: QUOTE },
    { storyId: STORY, passage: 0, maximum: QUOTE },
    { storyId: STORY, passage: 1, maximum: QUOTE, extra: true },
  ]) {
    const { result, statements } = await requestOver(undefined, {}, input);
    assert.deepEqual(result, { refused: 'invalid_input' });
    assert.equal(statements.length, 0);
  }
});

it('SP-208, SP-36: a payer Usage does not know is writing_unavailable and opens nothing', async () => {
  const { result, statements } = await requestOver((t) => ({
    ...t,
    usage_account: [],
  }));
  assert.deepEqual(result, { refused: 'writing_unavailable' });
  nothingOpened(statements);
});

it('SP-208, SP-99: a missing story, a member who cannot play, an erased story and an unpublished passage all answer not_found', async () => {
  const cases: [Parameters<typeof requestOver>[0], boolean][] = [
    [(t) => ({ ...t, story: [] }), false],
    [(t) => ({ ...t, story_member: [] }), false],
    [
      (t) => ({
        ...t,
        story_member: [
          { id: 'm', can_admin: false, can_read: true, can_play: false },
        ],
      }),
      false,
    ],
    [(t) => t, true],
    [(t) => ({ ...t, story_passage: [] }), false],
  ];
  for (const [change, erased] of cases) {
    const { result, statements } = await requestOver(change, { erased });
    assert.deepEqual(result, { refused: 'not_found' });
    nothingOpened(statements);
  }
});

it('SP-210: a passage that already has a live illustration is answered with it, replayed, and nothing is opened or started', async () => {
  const { result, statements, started } = await requestOver((t) => ({
    ...t,
    story_illustration: [
      rowOf(storyIllustration, {
        id: ILLUSTRATION,
        story_id: STORY,
        passage_number: 1,
        job_id: 'job-1',
        state: 'pending',
      }),
    ],
  }));
  assert.deepEqual(result, { illustrationId: ILLUSTRATION, replayed: true });
  nothingOpened(statements);
  assert.deepEqual(started, []);
});

it('SP-211: a mode without a generator offers no illustration: writing_unavailable', async () => {
  const { result, statements } = await requestOver(undefined, {
    deployment: 'release',
  });
  assert.deepEqual(result, { refused: 'writing_unavailable' });
  nothingOpened(statements);
});

it('SP-209: a maximum other than the current quote is refused with the quote, and nothing is opened', async () => {
  const { result, statements } = await requestOver(undefined, undefined, {
    storyId: STORY,
    passage: 1,
    maximum: '39999',
  });
  assert.deepEqual(result, { refused: 'maximum_changed', maximum: QUOTE });
  nothingOpened(statements);
});

it('SP-36, SP-37: a story without a recorded setting is a defect, not a refusal', async () => {
  await assert.rejects(
    requestOver((t) => ({ ...t, story_setting: [] })),
    /has no setting/u,
  );
});

const ACCOUNT = '00000000-0000-4000-8000-000000000008';

const limit = (
  id: string,
  accountId: string | null,
  window: 'lifetime' | 'day',
) =>
  rowOf(usageLimit, {
    id,
    mode: 'scripted',
    account_id: accountId,
    window,
    amount_microusd: 1_000_000_000n,
    version: 1,
  });

/** The statements Usage's admission reads by raw SQL, answered as its database would. */
const usageReads: Extra = (s) => {
  if (s.text.includes('clock_timestamp')) {
    return [{ at: NOW.toISOString().replace('Z', '000Z') }];
  }
  if (s.text.includes("date_trunc('week'")) {
    return [
      {
        day: '2026-06-01',
        week_start: '2026-06-01',
        month_start: '2026-06-01',
        day_start: '2026-05-31T21:00:00.000000Z',
        day_end: '2026-06-01T21:00:00.000000Z',
        week_begin: '2026-05-31T21:00:00.000000Z',
        week_end: '2026-06-07T21:00:00.000000Z',
        month_begin: '2026-05-31T21:00:00.000000Z',
        month_end: '2026-06-30T21:00:00.000000Z',
      },
    ];
  }
  if (s.text.startsWith('select') && s.text.includes('"usage_operation"')) {
    return [];
  }
  return undefined;
};

async function admitted(
  options: {
    start?: () => Promise<void>;
    notify?: () => Promise<void>;
    limits?: Tables['usage_limit'];
  } = {},
) {
  const tables: Tables = {
    ...base(),
    usage_account: [rowOf(usageAccount, { id: ACCOUNT, user_id: USER })],
    usage_limit: options.limits ?? [
      limit('l1', ACCOUNT, 'lifetime'),
      limit('l2', null, 'lifetime'),
      limit('l3', null, 'day'),
    ],
    usage_operation: [
      rowOf(usageOperation, { id: '00000000-0000-4000-8000-0000000000c1' }),
    ],
  };
  const { db, statements } = serverOf(tables, usageReads);
  const started: IllustrationJob[] = [];
  const notified: string[] = [];
  const { config } = configOver(db, {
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
    config,
    { userId: USER },
    {
      storyId: STORY,
      passage: 1,
      maximum: QUOTE,
    },
  );
  return { result, statements, started, notified };
}

it('SP-212: a first request opens one funded operation and the illustration record, then starts the job and announces the story', async () => {
  const { result, statements, started, notified } = await admitted();
  assert.ok('illustrationId' in result && !result.replayed);
  const { illustrationId } = result;
  const insert = writes(statements, 'insert into', 'story_illustration');
  assert.equal(insert.length, 1);
  assert.ok(insert[0]?.values.includes(illustrationId));
  assert.ok(insert[0]?.values.includes(USER));
  assert.equal(writes(statements, 'insert into', 'usage_operation').length, 1);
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
  assert.deepEqual((await admitted({ limits: [] })).result, {
    refused: 'allowance_used_up',
  });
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
  const operation = rowOf(usageOperation, { id: ILLUSTRATION });
  const existing: Extra = (s) =>
    s.text.includes('"usage_operation"') ? [operation] : usageReads(s);
  for (const [accountId, extra] of [
    ['', usageReads],
    [ACCOUNT, existing],
  ] as const) {
    const { db } = serverOf(
      {
        ...base(),
        usage_account: [rowOf(usageAccount, { id: accountId, user_id: USER })],
        usage_operation: [operation],
      },
      extra,
    );
    await assert.rejects(
      requestIllustration(
        configOver(db).config,
        { userId: USER },
        { storyId: STORY, passage: 1, maximum: QUOTE },
      ),
      /^Error: (Usage refused|unexpected operation)/,
    );
  }
});
