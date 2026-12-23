// Specification: what a passage's illustration offers or shows to an actor (SP-213), the image of
// a shown illustration (SP-217) and the erasure of a story's illustrations (SP-218).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';
import { createStoredImageServices } from '@offscreen/model-execution';
import { createAttemptEndServices } from '../../../src/story-play.module.js';
import { modelImageJob } from '@offscreen/model-execution/db';
import { storyIllustration } from '../../../src/db/tables/illustrations.js';
import { eraseStory } from '../../../src/progress/erase-story.js';
import {
  illustrationOf,
  readIllustration,
} from '../../../src/illustrations/read.js';
import { configOver, QUOTE } from './illustration-config.js';
import {
  JOB,
  PASSAGE,
  STORY,
  USER,
  erasedScope,
  memberRow,
  rowOf,
  serverOf,
  settingRow,
  storyRow,
  writes,
  type Extra,
  type Tables,
} from './illustration-fixtures.js';

const actor = { userId: USER };

const illustration = (values: Record<string, unknown>) => ({
  width: null,
  height: null,
  ...rowOf(storyIllustration, {
    id: 'illustration-1',
    story_id: STORY,
    passage_number: PASSAGE,
    job_id: JOB,
    ...values,
  }),
});

function tablesOf(
  rows: readonly Record<string, unknown>[],
  canPlay = true,
): Tables {
  return {
    story: [storyRow()],
    story_member: [memberRow(canPlay)],
    story_setting: [settingRow()],
    story_illustration: rows,
  };
}

async function offeredOver(
  tables: Tables,
  deployment: 'development' | 'release' = 'development',
) {
  const { db } = serverOf(tables);
  const { config } = configOver(db, { deployment });
  return db.transaction((tx) =>
    illustrationOf(tx, config, actor, { storyId: STORY, number: PASSAGE }),
  );
}

it('SP-213: nothing is offered where the story mode has no generator', async () => {
  assert.equal(await offeredOver(tablesOf([]), 'release'), undefined);
});

it('SP-213: a pending illustration is shown as pending, and a shown one with its size, to a reader who cannot play', async () => {
  assert.deepEqual(
    await offeredOver(tablesOf([illustration({ state: 'pending' })], false)),
    { state: 'pending' },
  );
  assert.deepEqual(
    await offeredOver(
      tablesOf(
        [{ ...illustration({ state: 'shown' }), width: 640, height: 480 }],
        false,
      ),
    ),
    { state: 'shown', width: 640, height: 480 },
  );
});

it('SP-213: a player is offered none with the quote, or a failed one with the quote; a reader who cannot play is offered nothing', async () => {
  assert.deepEqual(await offeredOver(tablesOf([])), {
    state: 'none',
    maximum: QUOTE,
  });
  assert.deepEqual(
    await offeredOver(tablesOf([illustration({ state: 'failed' })])),
    { state: 'failed', maximum: QUOTE },
  );
  assert.equal(await offeredOver(tablesOf([], false)), undefined);
  assert.equal(
    await offeredOver(tablesOf([illustration({ state: 'failed' })], false)),
    undefined,
  );
});

const BYTES = new Uint8Array([1, 2, 3]);

function jobRow(values: Record<string, unknown> = {}) {
  return rowOf(modelImageJob, {
    id: JOB,
    state: 'delivered',
    content_type: 'image/png',
    byte_size: BYTES.length,
    image_sha256: createHash('sha256').update(BYTES).digest('hex'),
    ...values,
  });
}

async function readOver(options: {
  tables?: Partial<Tables>;
  job?: Record<string, unknown>;
  stored?: Uint8Array | false;
  extra?: Extra;
  input?: unknown;
  deployment?: 'development' | 'release';
}) {
  const tables: Tables = {
    ...tablesOf([illustration({ state: 'shown' })]),
    model_image_job: [jobRow(options.job)],
    ...options.tables,
  };
  const { db, statements } = serverOf(tables, options.extra);
  const { config, storage } = configOver(db);
  if (options.stored !== false) {
    await storage.putIfAbsent(
      `image-jobs/${JOB}`,
      options.stored ?? BYTES,
      'image/png',
    );
  }
  const images =
    config.illustrations &&
    createStoredImageServices({ db, ...config.illustrations }).images;
  const result = await readIllustration(
    config,
    images,
    actor,
    options.input ?? { storyId: STORY, passage: PASSAGE },
  );
  return { result, statements };
}

it('SP-217: the shown illustration of the passage is read with its bytes and content type', async () => {
  const { result, statements } = await readOver({});
  assert.deepEqual(result, { bytes: BYTES, contentType: 'image/png' });
  const select = statements.find(
    (s) =>
      s.text.startsWith('select') && s.text.includes('"story_illustration"'),
  );
  assert.ok(select?.values.includes('shown'));
});

it('SP-217, SP-99: an invalid address, a missing, erased or foreign story and a removed member all answer not_found', async () => {
  const notFound = { refused: 'not_found' };
  assert.deepEqual((await readOver({ input: {} })).result, notFound);
  assert.deepEqual(
    (await readOver({ tables: { story: [], story_member: [] } })).result,
    notFound,
  );
  assert.deepEqual(
    (await readOver({ tables: { story_member: [] } })).result,
    notFound,
  );
  assert.deepEqual(
    (
      await readOver({
        extra: [erasedScope],
      })
    ).result,
    notFound,
  );
});

it('SP-217: a passage without a shown illustration answers not_found', async () => {
  const { result } = await readOver({
    tables: { story_illustration: [] },
  });
  assert.deepEqual(result, { refused: 'not_found' });
});

it('SP-217: a job that is not delivered, bytes that are missing and bytes that do not match the digest answer not_found', async () => {
  const notFound = { refused: 'not_found' };
  const quiet = console.error;
  console.error = () => undefined;
  try {
    assert.deepEqual(
      (await readOver({ job: { state: 'pending' } })).result,
      notFound,
    );
    assert.deepEqual((await readOver({ stored: false })).result, notFound);
    assert.deepEqual(
      (await readOver({ stored: new Uint8Array([9, 9, 9]) })).result,
      notFound,
    );
  } finally {
    console.error = quiet;
  }
});

async function eraseOver(
  options: {
    story?: boolean;
    illustrations?: readonly Record<string, unknown>[];
    reached?: boolean;
    notify?: () => Promise<void>;
  } = {},
) {
  const tables: Tables = {
    story: options.story === false ? [] : [storyRow()],
    story_illustration: options.illustrations ?? [illustration({})],
    model_image_job:
      options.reached === false
        ? []
        : [jobRow({ request_id: 'request-1', route: 'scripted' })],
  };
  const { db, statements } = serverOf(tables);
  const notified: string[] = [];
  const { config } = configOver(db, {
    notify: async (id) => {
      notified.push(id);
      await options.notify?.();
    },
  });
  await eraseStory(createAttemptEndServices(config), config, STORY);
  return { statements, notified };
}

it('SP-218: erasing a story deletes its illustration records, queues the disposal of the jobs that reached the provider and announces the story', async () => {
  const { statements, notified } = await eraseOver();
  assert.equal(
    writes(statements, 'delete from', 'story_illustration').length,
    1,
  );
  const queued = statements.filter((s) =>
    s.text.startsWith('insert into "model_image_job_disposal"'),
  );
  assert.equal(queued.length, 1);
  assert.ok(queued[0]?.values.includes(JOB));
  assert.deepEqual(notified, [STORY]);
});

it('SP-218: a job that never reached the provider has nothing to dispose, and a story without illustrations queues nothing', async () => {
  for (const options of [{ reached: false }, { illustrations: [] }]) {
    const { statements } = await eraseOver(options);
    assert.equal(
      statements.filter((s) => s.text.includes('model_image_job_disposal'))
        .length,
      0,
    );
  }
});

it('SP-218: a story that does not exist erases nothing', async () => {
  const { statements, notified } = await eraseOver({ story: false });
  assert.equal(
    writes(statements, 'delete from', 'story_illustration').length,
    0,
  );
  assert.deepEqual(notified, [STORY]);
});

it('SP-218: a failing announcement does not undo the erasure', async () => {
  const quiet = console.error;
  console.error = () => undefined;
  try {
    const { statements } = await eraseOver({
      notify: () => Promise.reject(new Error('down')),
    });
    assert.equal(
      writes(statements, 'delete from', 'story_illustration').length,
      1,
    );
  } finally {
    console.error = quiet;
  }
});
