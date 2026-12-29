// Specification: a passage's illustration, over a stub of its repository: opening it with its funded
// job or answering the live one, and what it shows or costs (SP-209 to SP-213). Restarting, erasing
// and reading are proved with the story's side, in ../../illustration.service.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { IMAGE_JOB_LIFETIME_MS } from '@offscreen/image-jobs';
import type { FinanceLock } from '@offscreen/usage/composition';
import { fakeUsage } from '@offscreen/usage/testing';
import { IllustrationRecordsService } from './illustration-records.service.js';
import { route } from '../../../../test/fixtures/writer-route.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const QUOTE = 40_000n;
const ALLOCATION = {
  source: 'image',
  provider: 'scripted',
  item: 'scripted/image',
  maxMicrousd: QUOTE,
} as const;
const DESCRIPTION = 100_000n;
const MAXIMUM = '140000';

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
  const records = new IllustrationRecordsService(
    {
      now: () => NOW,
      find: () => Promise.resolve(undefined),
      findCommitted: () => Promise.resolve(undefined),
      findLive: () => Promise.resolve(given.live),
      findShown: () => Promise.resolve(undefined),
      findLatest: () => Promise.resolve(given.latest),
      insert: (_tx, record) => {
        written.push(record);
        return Promise.resolve();
      },
      finish: () => Promise.resolve(),
      deleteByStory: () => Promise.resolve([]),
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
      read: () => Promise.resolve('not_found'),
      startPending: () => Promise.resolve(),
      queueDisposals: () => Promise.resolve(),
    },
    routesWith(
      given.cap === null ? undefined : (given.cap ?? String(DESCRIPTION)),
    ),
  );
  return { records, written, funded, jobs };
}

const REQUEST = {
  storyId: 'story',
  passage: 4,
  actorId: 'actor',
  accountId: 'account',
  mode: 'scripted',
  maximum: MAXIMUM,
} as const;

it('SP-210 the passage’s live illustration is answered, replayed, and nothing is funded, opened or recorded', async () => {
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

it('SP-209 SP-211 no generator and another maximum than the price are answered before anything is funded, opened or recorded', async () => {
  for (const [given, request, answer] of [
    [{ offered: false }, REQUEST, { refused: 'no_generator' }],
    [
      {},
      { ...REQUEST, maximum: '40000' },
      { refused: 'maximum_changed', maximum: MAXIMUM },
    ],
  ] as const) {
    const run = recordsOver(given);
    assert.deepEqual(
      await funded((tx, lock) => run.records.open(tx, lock, request)),
      answer,
    );
    assert.deepEqual([run.funded, run.jobs, run.written], [[], [], []]);
  }
});

it('SP-212 an operation Usage refuses is not_funded with its code, and no job or record is opened', async () => {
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

it('SP-212 an operation that Usage already has is a defect', async () => {
  const run = recordsOver({
    usage: { kind: 'existing', operationId: 'operation' },
  });
  await assert.rejects(
    funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    /unexpected operation outcome: existing/u,
  );
});

it('SP-212 SP-349 opens one operation with the image’s and the description’s amounts and four attempts, the job and the record', async () => {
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

it('SP-213 a passage’s illustration is pending or shown, else none or failed with the price; nothing without a generator', async () => {
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  for (const [given, expected] of [
    [{}, { state: 'none', maximum: MAXIMUM }],
    [
      { latest: { state: 'failed', width: null, height: null } },
      { state: 'failed', maximum: MAXIMUM },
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

it('SP-211 SP-213 without a description cap above zero nothing is offered or opened, and a made picture is still answered and shown', async () => {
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
