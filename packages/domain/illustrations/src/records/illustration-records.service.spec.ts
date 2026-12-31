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
import { IllustrationOfferService } from '../offers/illustration-offer.service.js';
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
  /** False is a mode without a generator. */
  readonly offered?: boolean;
  /** The offers that are stored for the passage. */
  readonly offers?: ReturnType<typeof offer>[];
  /** The newest illustration of each offer that has one. */
  readonly attempts?: ReturnType<typeof attempt>[];
  readonly counts?: { passage: number; shown: number }[];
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

const offer = (
  number: number,
  values: {
    place?: number | null;
    shape?: 'landscape' | 'portrait' | 'square' | null;
    title?: string | null;
    description?: string | null;
    prompt?: string | null;
  } = {},
) => ({
  number,
  place: 1,
  shape: 'portrait' as const,
  title: `title ${String(number)}`,
  description: `description ${String(number)}`,
  prompt: `prompt ${String(number)}`,
  ...values,
});

const attempt = (
  number: number,
  state: 'pending' | 'shown' | 'failed',
  askedMsBefore = 0,
) => ({
  offer: number,
  id: `attempt-${String(number)}`,
  jobId: `job-${String(number)}`,
  state,
  createdAt: new Date(NOW.getTime() - askedMsBefore).toISOString(),
});

function recordsOver(given: Given = {}) {
  const written: unknown[] = [];
  const funded: unknown[] = [];
  const jobs: unknown[] = [];
  const erased: string[] = [];
  const queued: (readonly string[])[] = [];
  const restarts: unknown[][] = [];
  const erasures: string[] = [];
  const quoted: unknown[] = [];
  const shownReads: unknown[][] = [];
  const records = new IllustrationRecordsService(
    {
      now: () => NOW,
      find: () => Promise.resolve(undefined),
      findCommitted: () => Promise.resolve(undefined),
      findLive: () => Promise.resolve(given.live),
      findShown: (_tx, storyId, passage, number) => {
        shownReads.push([storyId, passage, number]);
        return Promise.resolve(given.shown);
      },
      findAttempts: () => Promise.resolve(given.attempts ?? []),
      countShown: () => Promise.resolve(given.counts ?? []),
      findLatest: () => Promise.resolve(given.latest),
      insert: (_tx, record) => {
        written.push(record);
        return Promise.resolve();
      },
      finish: () => Promise.resolve(),
      deleteByStory: (_tx, storyId) => {
        erased.push(storyId);
        erasures.push('illustrations');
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
      quote: (_route, size) => {
        quoted.push(size);
        return given.offered === false
          ? undefined
          : { quoteMicrousd: QUOTE, allocation: ALLOCATION };
      },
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
    new IllustrationOfferService({
      insert: () => Promise.resolve(),
      list: () => Promise.resolve(given.offers ?? []),
      findPrompt: () => Promise.resolve(undefined),
      deleteByStory: (_tx, storyId) => {
        erasures.push(`offers of ${storyId}`);
        return Promise.resolve();
      },
    }),
  );
  return {
    records,
    written,
    funded,
    jobs,
    erased,
    queued,
    restarts,
    erasures,
    quoted,
    shownReads,
  };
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

it('IL-5 a passage’s illustration is pending, shown or failed; nothing without one or without a generator', async () => {
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  for (const [given, expected] of [
    [{}, undefined],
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

it('IL-36 erasing a story deletes its offers too, after the illustrations that name them', async () => {
  const run = recordsOver();
  await funded((tx) => run.records.eraseScope(tx, 'story'));
  assert.deepEqual(run.erasures, ['illustrations', 'offers of story']);
});

const OFFERED = { ...REQUEST, offer: 2, lastAttempt: null } as const;
const AT = { storyId: 'story', passage: 4, mode: 'scripted' } as const;

async function askOver(
  given: Given,
  asked: { offer?: number; lastAttempt?: string | null } = {},
) {
  const run = recordsOver({ offers: [offer(1), offer(2)], ...given });
  const answer = await funded((tx, lock) =>
    run.records.openOffered(tx, lock, { ...OFFERED, ...asked }),
  );
  return { ...run, answer };
}

const nothingOpened = (run: Awaited<ReturnType<typeof askOver>>) => {
  assert.deepEqual([run.funded, run.jobs, run.written], [[], [], []]);
};

it('IL-28 a pending or shown illustration of an offer is given again, whatever attempt is named', async () => {
  for (const state of ['pending', 'shown'] as const) {
    for (const lastAttempt of [null, 'another', 'attempt-2']) {
      const run = await askOver(
        { attempts: [attempt(2, state)] },
        { lastAttempt },
      );
      assert.deepEqual(run.answer, {
        illustrationId: 'attempt-2',
        jobId: 'job-2',
        replayed: true,
      });
      nothingOpened(run);
    }
  }
});

it('IL-28 the picture of one offer does not hold another offer of its passage', async () => {
  const run = await askOver({ attempts: [attempt(1, 'pending')] });
  assert.ok('illustrationId' in run.answer && !run.answer.replayed);
});

it('IL-29 a request that names another attempt than the latest is out of date and opens nothing', async () => {
  for (const [attempts, lastAttempt] of [
    [[attempt(2, 'failed')], null],
    [[attempt(2, 'failed')], 'an-earlier-one'],
    [[], 'one-that-is-not-there'],
  ] as const) {
    const run = await askOver({ attempts: [...attempts] }, { lastAttempt });
    assert.deepEqual(run.answer, { refused: 'out_of_date' });
    nothingOpened(run);
  }
  const again = await askOver(
    { attempts: [attempt(2, 'failed')] },
    { lastAttempt: 'attempt-2' },
  );
  assert.ok('illustrationId' in again.answer && !again.answer.replayed);
  assert.equal(again.written.length, 1);
});

it('IL-30 an offer that is not there, or has no prompt, is not found', async () => {
  const cases: (readonly [Given, number])[] = [
    [{}, 3],
    [{ offers: [] }, 2],
    [{ offers: [offer(2, { prompt: null })] }, 2],
  ];
  for (const [given, asked] of cases) {
    const run = await askOver(given, { offer: asked });
    assert.deepEqual(run.answer, { refused: 'not_found' });
    nothingOpened(run);
  }
});

it('IL-31 IL-27 IL-50 for an offer only the image of its shape is held, for one attempt, and no description cap is needed', async () => {
  const run = await askOver({ cap: null });
  assert.ok('illustrationId' in run.answer);
  const { illustrationId } = run.answer;
  const size = { width: 768, height: 1024 };
  assert.deepEqual(run.quoted, [size]);
  assert.deepEqual(run.funded, [
    {
      taskKey: `story-play:illustration:${illustrationId}`,
      mode: 'scripted',
      accountId: 'account',
      allocations: [ALLOCATION],
      maxAttempts: 1,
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
      size,
    },
  ]);
  assert.deepEqual(run.written, [
    {
      id: illustrationId,
      storyId: 'story',
      passageNumber: 4,
      offerNumber: 2,
      actorId: 'actor',
      jobId: 'job',
    },
  ]);
});

it('IL-2 IL-47 an offer without a generator, or without money, opens no job and no record', async () => {
  const none = await askOver({ offered: false });
  assert.deepEqual(none.answer, { refused: 'no_generator' });
  nothingOpened(none);
  const poor = await askOver({
    usage: { kind: 'refused', code: 'account_limit_exceeded' },
  });
  assert.deepEqual(poor.answer, {
    refused: 'not_funded',
    code: 'account_limit_exceeded',
  });
  assert.deepEqual([poor.jobs, poor.written], [[], []]);
});

it('IL-37 a request by passage is not found where offers were written', async () => {
  const run = recordsOver({ offers: [offer(1)] });
  assert.deepEqual(
    await funded((tx, lock) => run.records.open(tx, lock, REQUEST)),
    { refused: 'not_found' },
  );
  assert.deepEqual([run.funded, run.jobs, run.written], [[], [], []]);
});

it('IL-5 a passage with offers answers no picture by passage', async () => {
  const run = recordsOver({
    offers: [offer(1)],
    latest: { state: 'shown', width: 8, height: 6 },
  });
  assert.equal(await funded((tx) => run.records.find(tx, AT)), undefined);
});

it('IL-6 the image of an offer is read by its number, that by passage without one', async () => {
  const run = recordsOver({ shown: { jobId: 'job', digest: 'digest' } });
  await funded((tx) => run.records.findShownJob(tx, 'story', 4, 2));
  await funded((tx) => run.records.findShownJob(tx, 'story', 4));
  assert.deepEqual(run.shownReads, [
    ['story', 4, 2],
    ['story', 4, undefined],
  ]);
});

const listOver = (given: Given) => {
  const { records } = recordsOver(given);
  return funded((tx) => records.listPictures(tx, AT));
};

it('IL-33 the pictures of a passage are given in the order of the text, without a prompt', async () => {
  assert.equal(await listOver({}), undefined);
  const shared = { shape: 'portrait' as const };
  const words = (number: number) => ({
    number,
    title: `title ${String(number)}`,
    description: `description ${String(number)}`,
  });
  assert.deepEqual(
    await listOver({
      offers: [
        offer(1, { place: 2 }),
        offer(2, { place: 0, shape: 'square' }),
        offer(3, { place: 2 }),
        offer(4, { place: 1 }),
      ],
      attempts: [attempt(1, 'shown'), attempt(4, 'failed')],
    }),
    [
      {
        ...words(2),
        place: 0,
        shape: 'square',
        state: 'offered',
        canAsk: true,
      },
      {
        ...words(4),
        ...shared,
        place: 1,
        state: 'failed',
        attempt: 'attempt-4',
        canAsk: true,
      },
      {
        ...words(1),
        ...shared,
        place: 2,
        state: 'shown',
        attempt: 'attempt-1',
        canAsk: false,
      },
      { ...words(3), ...shared, place: 2, state: 'offered', canAsk: true },
    ],
  );
});

it('IL-34 a pending picture says how long ago it was asked for by the clock of the server', async () => {
  for (const [before, age] of [
    [12_000, 12_000],
    [-50, 0],
  ] as const) {
    const pictures = await listOver({
      offers: [offer(1)],
      attempts: [attempt(1, 'pending', before)],
    });
    const [picture] = pictures ?? [];
    assert.ok(picture?.state === 'pending');
    assert.equal(picture.askedMsAgo, age);
  }
});

it('IL-39 an offer without place, shape and words stands behind the text', async () => {
  const bare = {
    place: null,
    shape: null,
    title: null,
    description: null,
    prompt: null,
  };
  const pictures = await listOver({
    offers: [offer(1, bare), offer(2, { place: 7 })],
    attempts: [attempt(1, 'shown')],
  });
  assert.deepEqual(
    pictures?.map(({ number }) => number),
    [2, 1],
  );
  assert.deepEqual(pictures[1], {
    number: 1,
    shape: 'landscape',
    state: 'shown',
    attempt: 'attempt-1',
    canAsk: false,
  });
});

it('IL-49 a picture can be asked for with a generator, a prompt and nothing pending or shown', async () => {
  const cases: (readonly [Given, boolean])[] = [
    [{}, true],
    [{ attempts: [attempt(1, 'failed')] }, true],
    [{ attempts: [attempt(1, 'pending')] }, false],
    [{ attempts: [attempt(1, 'shown')] }, false],
    [{ offered: false }, false],
    [{ offers: [offer(1, { prompt: null })] }, false],
  ];
  for (const [given, expected] of cases) {
    const pictures = await listOver({ offers: [offer(1)], ...given });
    assert.equal(pictures?.[0]?.canAsk, expected, JSON.stringify(given));
  }
});

it('IL-35 one read counts the shown illustrations of a page of passages', async () => {
  const { records } = recordsOver({
    counts: [
      { passage: 4, shown: 2 },
      { passage: 6, shown: 0 },
    ],
  });
  assert.deepEqual(
    await funded((tx) => records.countShown(tx, 'story', [4, 5, 6])),
    new Map([
      [4, 2],
      [6, 0],
    ]),
  );
});

it('IL-38 between C2 and C3 a passage without offers shows what it has and offers none', async () => {
  const at = { storyId: 'story', passage: 4, mode: 'scripted' } as const;
  for (const [latest, expected] of [
    [undefined, undefined],
    [{ state: 'pending', width: null, height: null }, { state: 'pending' }],
    [{ state: 'failed', width: null, height: null }, { state: 'failed' }],
  ] as const) {
    const { records } = recordsOver(latest ? { latest } : {});
    assert.deepEqual(await funded((tx) => records.find(tx, at)), expected);
  }
  // A page left open may still ask by passage.
  const open = await funded((tx, lock) =>
    recordsOver({}).records.open(tx, lock, REQUEST),
  );
  assert.ok('jobId' in open);
});
it.todo('IL-43 neighbouring releases serve each other');
