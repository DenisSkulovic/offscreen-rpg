// Specification: a passage's illustration, over a stub of its repository: opening it with its funded
// job or answering the live one, and what it shows or costs (IL-1 to IL-6, IL-11, IL-12). What it shows and reads
// through a story is proved in Story Play.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { IMAGE_JOB_LIFETIME_MS } from '@offscreen/image-jobs';
import type { FinanceLock } from '@offscreen/usage/composition';
import { fakeUsage } from '@offscreen/usage/testing';
import { IllustrationRecordsService } from './illustration-records.service.js';
import { route } from '../../test/fixtures/writer-route.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const QUOTE = 40_000n;
const ALLOCATION = {
  source: 'image',
  provider: 'scripted',
  item: 'scripted/image',
  maxMicrousd: QUOTE,
} as const;
const DESCRIPTION = 100_000n;

/** The writer routes of the scripted mode, with a description cap or without one. */
const routesWith = (illustration?: string) => ({
  scripted: route({
    capMicrousd: { setup: '1', opening: '1', continuation: '1', illustration },
  }),
});

/** A finance transaction of Usage's fake, for a service whose own dependencies are stubs. */
async function funded<T>(
  work: (tx: Tx, financeLock: FinanceLock) => Promise<T>,
): Promise<T> {
  const { db } = scriptedDatabase();
  const result = await fakeUsage().services.finance.financeTransaction(
    db,
    work,
  );
  assert.ok(result.kind === 'committed');
  return result.value;
}

interface Given {
  readonly live?: { id: string; jobId: string };
  readonly latest?: {
    state: string;
    width: number | null;
    height: number | null;
  };
  readonly offered?: boolean;
  readonly shown?: { jobId: string; digest: string | null };
  readonly image?: 'unavailable';
  readonly held?: string[];
  readonly pending?: { jobId: string; subject: string }[];
  /** The description cap of the route; null is a route without one. */
  readonly cap?: string | null;
  readonly usage?:
    | { kind: 'opened'; operationId: string }
    | { kind: 'refused'; code: 'account_limit_exceeded' }
    | { kind: 'existing'; operationId: string };
}

function recordsOver(given: Given = {}) {
  const written: unknown[] = [];
  const funded: unknown[] = [];
  const jobs: unknown[] = [];
  const erased: string[] = [];
  const queued: (readonly string[])[] = [];
  const restarts: unknown[][] = [];
  const records = new IllustrationRecordsService(
    {
      now: () => NOW,
      find: () => Promise.resolve(undefined),
      findCommitted: () => Promise.resolve(undefined),
      findLive: () => Promise.resolve(given.live),
      findShown: () => Promise.resolve(given.shown),
      findLatest: () => Promise.resolve(given.latest),
      insert: (_tx, record) => {
        written.push(record);
        return Promise.resolve();
      },
      finish: () => Promise.resolve(),
      deleteByStory: (_tx, storyId) => {
        erased.push(storyId);
        return Promise.resolve(given.held ?? []);
      },
    },
    {
      openOperation: (_tx, _lock, request) => {
        funded.push(request);
        return Promise.resolve(
          given.usage ?? { kind: 'opened', operationId: 'operation' },
        );
      },
    },
    {
      quote: () =>
        given.offered === false
          ? undefined
          : { quoteMicrousd: QUOTE, allocation: ALLOCATION },
      open: (_tx, job) => {
        jobs.push(job);
        return Promise.resolve('job');
      },
      read: () => Promise.resolve(given.image ?? 'not_found'),
      startPending: async (consumer, pass, start) => {
        restarts.push([consumer, pass.rows]);
        for (const pending of given.pending ?? []) {
          await start(pending);
        }
      },
      queueDisposals: (_tx, jobIds) => {
        queued.push(jobIds);
        return Promise.resolve();
      },
    },
    routesWith(
      given.cap === null ? undefined : (given.cap ?? String(DESCRIPTION)),
    ),
  );
  return { records, written, funded, jobs, erased, queued, restarts };
}

const REQUEST = {
  storyId: 'story',
  passage: 4,
  actorId: 'actor',
  accountId: 'account',
  mode: 'scripted',
} as const;

it('IL-1 the passage’s live illustration is answered, replayed, and nothing is funded, opened or recorded', async () => {
  const run = recordsOver({ live: { id: 'live', jobId: 'its-job' } });
  assert.deepEqual(
    await funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    {
      illustrationId: 'live',
      jobId: 'its-job',
      replayed: true,
    },
  );
  assert.deepEqual([run.funded, run.jobs, run.written], [[], [], []]);
});

it('IL-2 no generator is answered before anything is funded, opened or recorded', async () => {
  const run = recordsOver({ offered: false });
  assert.deepEqual(
    await funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    { refused: 'no_generator' },
  );
  assert.deepEqual([run.funded, run.jobs, run.written], [[], [], []]);
});

it('IL-47 an operation Usage refuses is not_funded with its code, and no job or record is opened', async () => {
  const run = recordsOver({
    usage: { kind: 'refused', code: 'account_limit_exceeded' },
  });
  assert.deepEqual(
    await funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    {
      refused: 'not_funded',
      code: 'account_limit_exceeded',
    },
  );
  assert.deepEqual([run.jobs, run.written], [[], []]);
});

it('IL-3 an operation that Usage already has is a defect', async () => {
  const run = recordsOver({
    usage: { kind: 'existing', operationId: 'operation' },
  });
  await assert.rejects(
    funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    /unexpected operation outcome: existing/u,
  );
});

it('IL-3 IL-4 IL-21 opens one operation with the image’s and the description’s amounts and four attempts, the job and the record', async () => {
  const run = recordsOver();
  const opened = await funded((tx, lock) =>
    run.records.open(tx, lock, REQUEST),
  );
  assert.ok('illustrationId' in opened && !opened.replayed);
  const { illustrationId } = opened;
  assert.equal(opened.jobId, 'job');
  assert.deepEqual(run.funded, [
    {
      taskKey: `story-play:illustration:${illustrationId}`,
      mode: 'scripted',
      accountId: 'account',
      allocations: [
        ALLOCATION,
        {
          source: 'llm',
          provider: routesWith().scripted.supplier,
          item: routesWith().scripted.modelId,
          maxMicrousd: DESCRIPTION,
        },
      ],
      maxAttempts: 4,
      deadline: new Date(NOW.getTime() + IMAGE_JOB_LIFETIME_MS).toISOString(),
      actorId: 'actor',
      purpose: 'story-illustration',
      storyId: 'story',
    },
  ]);
  assert.deepEqual(run.jobs, [
    {
      operationId: 'operation',
      consumer: 'story-illustration',
      subject: illustrationId,
      route: 'scripted',
      now: NOW,
    },
  ]);
  assert.deepEqual(run.written, [
    {
      id: illustrationId,
      storyId: 'story',
      passageNumber: 4,
      actorId: 'actor',
      jobId: 'job',
    },
  ]);
});

it('IL-5 a passage’s illustration is pending or shown, else none or failed; nothing without a generator', async () => {
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  for (const [given, expected] of [
    [{}, { state: 'none' }],
    [
      { latest: { state: 'failed', width: null, height: null } },
      { state: 'failed' },
    ],
    [
      { latest: { state: 'shown', width: 8, height: 6 } },
      { state: 'shown', width: 8, height: 6 },
    ],
    [{ offered: false }, undefined],
  ] as const) {
    const { records } = recordsOver(given);
    assert.deepEqual(await funded((tx) => records.find(tx, at)), expected);
  }
});

it('IL-2 IL-5 without a description cap above zero nothing is offered or opened, and a made picture is still answered and shown', async () => {
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  const shown = { state: 'shown', width: 8, height: 6 } as const;
  for (const cap of [null, '0']) {
    const none = recordsOver({ cap });
    assert.equal(await funded((tx) => none.records.find(tx, at)), undefined);
    assert.deepEqual(
      await funded((tx, lock) => none.records.open(tx, lock, REQUEST)),
      { refused: 'no_generator' },
    );
    assert.deepEqual([none.funded, none.jobs, none.written], [[], [], []]);
    const made = recordsOver({
      cap,
      latest: shown,
      live: { id: 'live', jobId: 'its-job' },
    });
    assert.deepEqual(await funded((tx) => made.records.find(tx, at)), shown);
    assert.deepEqual(
      await funded((tx, lock) => made.records.open(tx, lock, REQUEST)),
      { illustrationId: 'live', jobId: 'its-job', replayed: true },
    );
  }
});

it('IL-6 the image is that of the shown illustration’s job; one that cannot be read for now is unavailable', async () => {
  const { records } = recordsOver({
    shown: { jobId: 'job', digest: 'digest' },
    image: 'unavailable',
  });
  assert.deepEqual(await funded((tx) => records.findShownJob(tx, 'story', 4)), {
    jobId: 'job',
    digest: 'digest',
  });
  assert.equal(await records.readImage('job'), 'unavailable');
  for (const shown of [undefined, { jobId: 'job', digest: null }]) {
    const none = recordsOver(shown === undefined ? {} : { shown });
    assert.equal(
      await funded((tx) => none.records.findShownJob(tx, 'story', 4)),
      undefined,
    );
  }
});

it('IL-11 Image Jobs is asked to start the pending jobs of illustrations up to the row limit, each under its illustration', async () => {
  const run = recordsOver({ pending: [{ jobId: 'job', subject: 'one' }] });
  const started: unknown[] = [];
  const { signal } = new AbortController();
  await run.records.startPending({ rows: 7, signal }, (job) => {
    started.push(job);
    return Promise.resolve();
  });
  assert.deepEqual(run.restarts, [['story-illustration', 7]]);
  assert.deepEqual(started, [{ illustrationId: 'one', jobId: 'job' }]);
});

it('IL-12 erasing a story deletes its records and hands their jobs’ images over to be deleted', async () => {
  for (const held of [['job'], []]) {
    const run = recordsOver({ held });
    await funded((tx) => run.records.eraseScope(tx, 'story'));
    assert.deepEqual([run.erased, run.queued], [['story'], [held]]);
  }
});

// Not built: a passage has no offers yet. IL-22 to IL-27 and IL-36 move to the spec of the service of offers.
it.todo(
  'IL-22 anything that is given as pictures is read by the table, and nothing is refused',
);
it.todo('IL-23 a picture without a prompt, or with a blank one, is left out');
it.todo(
  'IL-24 the first eight usable pictures become offers, numbered in their order',
);
it.todo(
  'IL-25 a title and a description are tidied, cut, and stand in for each other',
);
it.todo(
  'IL-26 the offers of a passage are saved together, once, and never changed',
);
it.todo('IL-27 each shape has its size, and all cost the same');
it.todo(
  'IL-28 a pending or shown illustration of an offer is given again, whatever attempt is named',
);
it.todo(
  'IL-29 a request that names another attempt than the latest is out of date and opens nothing',
);
it.todo('IL-30 an offer that is not there, or has no prompt, is not found');
it.todo(
  'IL-31 for an offer only the image of its shape is held, for one attempt',
);
it.todo(
  'IL-33 the pictures of a passage are given in the order of the text, without a prompt',
);
it.todo(
  'IL-34 a pending picture says how long ago it was asked for by the clock of the server',
);
it.todo('IL-35 one read counts the shown illustrations of a page of passages');
it.todo('IL-36 an erasure deletes every offer of the story in its transaction');
it.todo('IL-37 a request by passage is not found where offers were written');
it.todo(
  'IL-38 between C2 and C3 a passage without offers shows what it has and offers none',
);
it.todo('IL-39 an offer without place, shape and words stands behind the text');
it.todo('IL-43 neighbouring releases serve each other');
it.todo(
  'IL-49 a picture can be asked for with a generator, a prompt and nothing pending or shown',
);
