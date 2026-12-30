// Specification: a participant's request, a passage's offer and image, the restart of pending
// illustrations and the discarding of a story's records (SP-208, SP-212, SP-213, SP-217, SP-218, SP-221, SP-240).
import { quietLogger } from '../../test/fixtures/illustration-config.js';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { fakeUsage, type FakeUsage } from '@offscreen/usage/testing';
import { createIllustrationServices } from '@offscreen/illustrations';
import {
  storyIllustration,
  storyIllustrationOffer,
} from '@offscreen/illustrations/db';
import {
  ILLUSTRATION,
  JOB,
  NOW,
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
import { createModelExecutionServices } from '@offscreen/model-execution';
import { IMAGE_JOB_LIFETIME_MS } from '@offscreen/image-jobs';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { Db } from '@offscreen/db';
import { IllustrationService } from './illustration.service.js';
import { route } from '../../test/fixtures/writer-route.js';
import { SpendingService } from '../spending/spending.service.js';
import {
  fakeAccess,
  fakeJobs,
  hostOver,
  passagesOver,
  type AccessOptions,
  type HostOptions,
  type JobsOptions,
} from '../../test/fixtures/illustration-service-fixtures.js';

interface ServiceOptions {
  readonly access?: AccessOptions;
  readonly jobs?: JobsOptions;
  readonly host?: HostOptions;
  readonly usage?: FakeUsage | undefined;
}

function serviceOver(db: Db, options: ServiceOptions = {}) {
  const usage = options.usage ?? storyUsage();
  const access = fakeAccess(db, options.access);
  const jobs = fakeJobs(options.jobs);
  const host = hostOver(options.host);
  const spending = new SpendingService(
    db,
    usage.services,
    createModelExecutionServices({
      db,
      usage: usage.services,
      clock: () => NOW,
      logger: quietLogger,
    }),
    access,
  );
  const { records } = createIllustrationServices({
    db,
    clock: () => NOW,
    operations: usage.services.operations,
    imageJobs: jobs,
    routes: ROUTES,
  });
  const service = new IllustrationService(
    access,
    records,
    passagesOver(),
    createTextStore(),
    spending,
    host.client,
  );
  return { service, records, usage, access, jobs, host };
}

const actor = { userId: USER };

const ROUTES = {
  scripted: route({
    capMicrousd: {
      setup: '1',
      opening: '1',
      continuation: '1',
      illustration: '100000',
    },
  }),
};

const INPUT = { storyId: STORY, passage: PASSAGE };

const base = (): Tables => ({
  story_passage: [{ number: PASSAGE, text_id: TEXT }],
  story_setting: [settingRow()],
  story_illustration: [],
});

const illustration = (values: Record<string, unknown>) => ({
  width: null,
  height: null,
  ...rowOf(storyIllustration, {
    id: ILLUSTRATION,
    story_id: STORY,
    passage_number: PASSAGE,
    job_id: JOB,
    ...values,
  }),
});

async function requestOver(
  options: ServiceOptions & {
    change?: (tables: Tables) => Tables;
    erased?: boolean;
    input?: unknown;
  } = {},
) {
  const { db, statements } = serverOf(
    (options.change ?? ((t: Tables) => t))(base()),
    options.erased ? [erasedScope] : [],
  );
  const over = serviceOver(db, options);
  const result = await over.service.request(actor, options.input ?? INPUT);
  return { ...over, result, statements };
}

/** A refusal is thrown inside the finance transaction, so whatever it did is rolled back. */
function rolledBack({ statements }: Awaited<ReturnType<typeof requestOver>>) {
  assert.equal(statements.at(-1)?.text.toLowerCase(), 'rollback');
}

function nothingOpened({
  statements,
  usage,
  jobs,
  host,
}: Awaited<ReturnType<typeof requestOver>>) {
  assert.equal(
    writes(statements, 'insert into', 'story_illustration').length,
    0,
  );
  assert.deepEqual(usage.inputsOf('openOperation'), []);
  assert.deepEqual(jobs.opened, []);
  assert.deepEqual([host.started, host.notified], [[], []]);
}

it('SP-208: an input that is not a story and a passage is invalid_request and touches nothing', async () => {
  for (const input of [
    {},
    { ...INPUT, storyId: 'x' },
    { ...INPUT, passage: 0 },
    { ...INPUT, extra: true },
  ]) {
    const run = await requestOver({ input });
    assert.deepEqual(run.result, { refused: 'invalid_request' });
    assert.equal(run.statements.length, 0);
  }
});

it('SP-208, SP-36: a payer Usage does not know is writing_unavailable and opens nothing', async () => {
  const run = await requestOver({ usage: fakeUsage() });
  assert.deepEqual(run.result, { refused: 'writing_unavailable' });
  nothingOpened(run);
});

it('SP-208, SP-99: a story the actor may not play, an erased story and an unpublished passage all answer not_found', async () => {
  for (const options of [
    { access: { playable: false } },
    { erased: true },
    { change: (t: Tables) => ({ ...t, story_passage: [] }) },
  ]) {
    const run = await requestOver(options);
    assert.deepEqual(run.result, { refused: 'not_found' });
    nothingOpened(run);
  }
});

it('IL-1: a passage that already has a live illustration is answered with it, replayed, and nothing is opened or started', async () => {
  const run = await requestOver({
    change: (t) => ({
      ...t,
      story_illustration: [illustration({ state: 'pending' })],
    }),
  });
  assert.deepEqual(run.result, {
    illustrationId: ILLUSTRATION,
    replayed: true,
  });
  nothingOpened(run);
});

it('SP-208, IL-37: a passage that offers its own pictures answers a request without one with not_found and opens nothing', async () => {
  const run = await requestOver({
    change: (t) => ({
      ...t,
      story_illustration_offer: [
        rowOf(storyIllustrationOffer, {
          story_id: STORY,
          passage_number: PASSAGE,
          number: 1,
        }),
      ],
    }),
  });
  assert.deepEqual(run.result, { refused: 'not_found' });
  nothingOpened(run);
});

it('SP-211: a mode without a generator offers no illustration: writing_unavailable', async () => {
  const run = await requestOver({ jobs: { offered: false } });
  assert.deepEqual(run.result, { refused: 'writing_unavailable' });
  nothingOpened(run);
  rolledBack(run);
});

it('SP-36, SP-37: a story without a recorded setting is a defect, not a refusal', async () => {
  await assert.rejects(
    requestOver({ change: (t) => ({ ...t, story_setting: [] }) }),
    /has no setting/u,
  );
});

it('SP-212: a first request opens one funded operation, the job and the illustration record, then starts the job and announces the story', async () => {
  const run = await requestOver();
  assert.ok('illustrationId' in run.result && !run.result.replayed);
  const { illustrationId } = run.result;
  const [insert, ...more] = writes(
    run.statements,
    'insert into',
    'story_illustration',
  );
  assert.equal(more.length, 0);
  assert.ok(insert?.values.includes(illustrationId));
  assert.ok(insert?.values.includes(USER));
  assert.ok(insert?.values.includes(JOB));
  assert.deepEqual(
    run.usage
      .inputsOf('openOperation')
      .map(({ purpose, actorId, storyId, maxAttempts, allocations }) => ({
        purpose,
        actorId,
        storyId,
        maxAttempts,
        caps: allocations.map(({ maxMicrousd }) => maxMicrousd),
      })),
    [
      {
        purpose: 'story-illustration',
        actorId: USER,
        storyId: STORY,
        maxAttempts: 4,
        caps: [40_000n, 100_000n],
      },
    ],
  );
  assert.equal(run.jobs.opened.length, 1);
  assert.equal(
    run.usage.inputsOf('openOperation')[0]?.deadline,
    new Date(NOW.getTime() + IMAGE_JOB_LIFETIME_MS).toISOString(),
  );
  assert.deepEqual(run.host.started, [`${illustrationId} ${JOB}`]);
  assert.deepEqual(run.host.notified, [STORY]);
});

it('SP-212: a start or an announcement lost after the commit is logged and does not refuse the request', async () => {
  const quiet = console.error;
  const logged: unknown[] = [];
  console.error = (message: unknown) => void logged.push(message);
  try {
    const run = await requestOver({
      host: {
        start: () => Promise.reject(new Error('down')),
        notify: () => Promise.reject(new Error('down')),
      },
    });
    assert.ok('illustrationId' in run.result);
    assert.deepEqual(logged, [
      `story play: illustration ${run.result.illustrationId} was not started`,
      `story play: story ${STORY} was not announced`,
    ]);
  } finally {
    console.error = quiet;
  }
});

const refusedBy = (reason: 'account_limit_exceeded' | 'invalid_input') => {
  const usage = storyUsage();
  usage.answer('openOperation', { kind: 'refused', code: reason });
  return usage;
};

it('SP-36: a payer with no allowance is allowance_used_up and nothing is opened', async () => {
  const run = await requestOver({
    usage: refusedBy('account_limit_exceeded'),
  });
  assert.deepEqual(run.result, { refused: 'allowance_used_up' });
  assert.deepEqual(run.jobs.opened, []);
  rolledBack(run);
});

it('SP-36: any other answer of Usage to an illustration is a defect, never a refusal', async () => {
  const existing: FakeUsage = storyUsage();
  existing.answer('openOperation', {
    kind: 'existing',
    operationId: OPERATION,
  });
  for (const usage of [refusedBy('invalid_input'), existing]) {
    await assert.rejects(
      requestOver({ usage }),
      /^Error: (Usage refused the operation: |unexpected operation)/u,
    );
  }
});

async function offeredOver(
  rows: readonly Record<string, unknown>[],
  options: ServiceOptions = {},
) {
  const { db } = serverOf({ ...base(), story_illustration: rows });
  const { service } = serviceOver(db, options);
  return db.transaction((tx) =>
    service.offerFor(tx, actor, { storyId: STORY, number: PASSAGE }),
  );
}

const reader = { access: { mayPlay: false } };

it('SP-213: nothing is offered where the story mode has no generator', async () => {
  assert.equal(await offeredOver([], { jobs: { offered: false } }), undefined);
});

it('SP-213: a pending illustration is shown as pending, and a shown one with its size, to a reader who cannot play', async () => {
  assert.deepEqual(
    await offeredOver([illustration({ state: 'pending' })], reader),
    { state: 'pending' },
  );
  assert.deepEqual(
    await offeredOver(
      [{ ...illustration({ state: 'shown' }), width: 640, height: 480 }],
      reader,
    ),
    { state: 'shown', width: 640, height: 480 },
  );
});

it('SP-213: a player is offered none, or a failed one; a reader who cannot play is offered nothing', async () => {
  const failed = [illustration({ state: 'failed' })];
  assert.deepEqual(await offeredOver([]), {
    state: 'none',
  });
  assert.deepEqual(await offeredOver(failed), {
    state: 'failed',
  });
  assert.equal(await offeredOver([], reader), undefined);
  assert.equal(await offeredOver(failed, reader), undefined);
});

const DIGEST = 'a'.repeat(64);
const IMAGE = { bytes: new Uint8Array([1, 2, 3]), contentType: 'image/png' };

async function readOver(
  options: ServiceOptions & {
    rows?: readonly Record<string, unknown>[];
    erased?: boolean;
    input?: unknown;
    holds?: (digest: string) => boolean;
  } = {},
) {
  const { db, statements } = serverOf(
    {
      story_illustration: options.rows ?? [
        { ...illustration({ state: 'shown' }), image_sha256: DIGEST },
      ],
    },
    options.erased ? [erasedScope] : [],
  );
  const over = serviceOver(db, { jobs: { image: IMAGE }, ...options });
  const result = await over.service.readImage(
    actor,
    options.input ?? { storyId: STORY, passage: PASSAGE },
    options.holds,
  );
  return { ...over, result, statements };
}

it('SP-217: the shown illustration of the passage is read with its bytes and content type', async () => {
  const run = await readOver();
  assert.deepEqual(run.result, { ...IMAGE, digest: DIGEST });
  assert.deepEqual(run.jobs.reads, [JOB]);
  const select = run.statements.find((s) =>
    s.text.includes('"story_illustration"'),
  );
  assert.ok(select?.values.includes('shown'));
});

it('SP-217, SP-99: an invalid address, a story the actor cannot read, an erased story and no shown illustration answer not_found and read no image', async () => {
  for (const options of [
    { input: {} },
    { access: { mayRead: false } },
    { erased: true },
    { rows: [] },
  ]) {
    const run = await readOver(options);
    assert.deepEqual(run.result, { refused: 'not_found' });
    assert.deepEqual(run.jobs.reads, []);
  }
});

it('SP-347: a reader who holds the recorded digest is told it is unchanged, and no image is read', async () => {
  const named: string[] = [];
  const run = await readOver({
    holds: (digest) => named.push(digest) > 0,
  });
  assert.deepEqual(run.result, { digest: DIGEST, unchanged: true });
  assert.deepEqual(named, [DIGEST]);
  assert.deepEqual(run.jobs.reads, []);
});

it('SP-347: a reader who holds another image is given the stored one', async () => {
  const run = await readOver({ holds: () => false });
  assert.deepEqual(run.result, { ...IMAGE, digest: DIGEST });
  assert.deepEqual(run.jobs.reads, [JOB]);
});

it('SP-347, SP-217: a refused read is refused the same to a reader who holds the image, and is never asked', async () => {
  for (const options of [
    { access: { mayRead: false } },
    { erased: true },
    { rows: [] },
  ]) {
    const named: string[] = [];
    const run = await readOver({
      ...options,
      holds: (digest) => named.push(digest) > 0,
    });
    assert.deepEqual(run.result, { refused: 'not_found' });
    assert.deepEqual(named, []);
  }
});

it('SP-217: an image the job does not give answers not_found', async () => {
  const run = await readOver({ jobs: { image: 'not_found' } });
  assert.deepEqual(run.result, { refused: 'not_found' });
});

it('SP-240: an image the job cannot read for now is unavailable, never not_found', async () => {
  await assert.rejects(readOver({ jobs: { image: 'unavailable' } }), {
    name: 'StoryPlayUnavailable',
    code: 'unavailable',
  });
});

const PENDING = [
  { jobId: 'job-one', subject: 'one' },
  { jobId: 'job-two', subject: 'two' },
];

it('SP-221: Image Jobs is asked to start the pending jobs of Story Play up to the row limit, each under its illustration', async () => {
  const over = serviceOver(serverOf({}).db, { jobs: { pending: PENDING } });
  const { signal } = new AbortController();
  await over.records.startPending({ rows: 7, signal }, (job) =>
    over.host.client.startIllustration(job),
  );
  assert.deepEqual(over.jobs.restarts, [['story-illustration', 7, signal]]);
  assert.deepEqual(over.host.started, ['one job-one', 'two job-two']);
});

async function eraseOver(rows: readonly Record<string, unknown>[]) {
  const { db, statements } = serverOf({ story_illustration: rows }, [
    { statement: 'delete from "story_illustration_offer"', values: [STORY] },
  ]);
  const over = serviceOver(db);
  await db.transaction((tx) => over.records.eraseScope(tx, STORY));
  return { ...over, statements };
}

it('SP-218: erasing a story deletes its illustration records and queues the disposal of their jobs in the same transaction', async () => {
  const run = await eraseOver([illustration({})]);
  assert.equal(
    writes(run.statements, 'delete from', 'story_illustration').length,
    1,
  );
  assert.deepEqual(run.jobs.queued, [[JOB]]);
});

it('SP-218: a story without illustrations has no job to dispose of', async () => {
  const run = await eraseOver([]);
  assert.deepEqual(run.jobs.queued, [[]]);
});

// Not built: a passage offers no pictures yet.
it.todo(
  'SP-420 a request names the passage, the offer and the latest attempt the reader saw',
);
it.todo(
  'SP-421 a request that names another attempt is refused with out_of_date',
);
it.todo('SP-423 an offered or failed picture is given only to who may play');
