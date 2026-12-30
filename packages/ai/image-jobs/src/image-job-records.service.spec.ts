// Specification: what a consumer asks of its jobs' records (IMJ-1, IMJ-52, IMJ-57, IMJ-64, IMJ-56), with
// the database scripted.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it, onTestFinished } from 'vitest';
import type { Db } from '@offscreen/db';
import { ObjectStorageError } from '@offscreen/object-storage';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { modelImageJob } from './db/tables/index.js';
import {
  JOB,
  NOW,
  OPERATION,
  SUBJECT,
  generatorWith,
  listing,
  rowOf,
  serverOf,
  writes,
} from '../test/fixtures/image-job.js';
import { captureLog } from '../test/fixtures/statements.js';
import { ImageJobRecordsService } from './image-job-records.service.js';
import { ImageJobRepository } from './image-job.repository.js';
import type { ImageGenerators } from './image-job.types.js';

it('IMJ-1, IMJ-2, IMJ-87: a job is recorded with its operation, subject, route and a deadline 10 minutes from now', async () => {
  const { db, statements } = serverOf({});
  const id = await db.transaction((tx) =>
    recordsWith(db).open(tx, {
      operationId: OPERATION,
      consumer: 'tests',
      subject: SUBJECT,
      route: 'scripted',
      now: NOW,
    }),
  );
  const [insert] = writes(statements, 'insert into', 'model_image_job');
  assert.ok(insert);
  assert.ok(insert.values.includes(id));
  assert.ok(insert.values.includes(OPERATION));
  assert.ok(insert.values.includes(SUBJECT));
  assert.ok(insert.values.includes('tests'));
  assert.ok(insert.values.includes('scripted'));
  assert.ok(
    insert.values.includes(new Date(NOW.getTime() + 10 * 60_000).toISOString()),
  );
});

const OTHER = '00000000-0000-4000-8000-000000000009';
const KEY = `image-jobs/${JOB}`;
const BYTES = new Uint8Array([1, 2, 3]);
const DIGEST = createHash('sha256').update(BYTES).digest('hex');

/** The records as the application composes them. */
const recordsWith = (
  db: Db,
  generators?: ImageGenerators,
  storage?: MemoryObjectStorage,
) =>
  new ImageJobRecordsService(
    new ImageJobRepository(db, () => NOW),
    generators,
    storage,
  );

const delivered = (over: Record<string, unknown> = {}) =>
  rowOf(modelImageJob, {
    id: JOB,
    state: 'delivered',
    content_type: 'image/png',
    byte_size: 3,
    image_sha256: DIGEST,
    ...over,
  });

/** Reads the job's image through records composed with a storage, which holds it unless `put` is false. */
async function read(row: Record<string, unknown> | undefined, put = true) {
  const { db } = serverOf({ model_image_job: row ? [row] : [] });
  const storage = new MemoryObjectStorage();
  if (put) {
    await storage.putIfAbsent(KEY, BYTES, 'image/png');
  }
  const imageJobs = recordsWith(db, {}, storage);
  const log = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    return { answer: await imageJobs.read(JOB), logged };
  } finally {
    console.error = log;
  }
}

it('IMJ-4: the quote of a route is its generator, quote and allocation; a route without a generator has none', () => {
  const { db } = serverOf({});
  const imageJobs = recordsWith(
    db,
    { scripted: generatorWith() },
    new MemoryObjectStorage(),
  );
  assert.deepEqual(imageJobs.quote('scripted'), {
    quoteMicrousd: 40_000n,
    allocation: {
      source: 'image',
      provider: 'scripted',
      item: 'fal-ai/scripted-image',
      maxMicrousd: 40_000n,
    },
  });
  assert.equal(imageJobs.quote('other'), undefined);
  assert.equal(imageJobs.quote('toString'), undefined);
});

it('IMJ-52: a delivered image is read with its type', async () => {
  assert.deepEqual((await read(delivered())).answer, {
    bytes: BYTES,
    contentType: 'image/png',
  });
});

it('IMJ-53: no delivered job or an absent object is not_found', async () => {
  assert.equal((await read(undefined)).answer, 'not_found');
  assert.equal(
    (await read(delivered({ state: 'pending' }))).answer,
    'not_found',
  );
  const absent = await read(delivered(), false);
  assert.equal(absent.answer, 'not_found');
  assert.deepEqual(absent.logged, [
    [`image job: the image of ${JOB} could not be read`],
  ]);
});

it('IMJ-53: an image whose digest differs from the recorded one is not_found', async () => {
  const differing = await read(delivered({ image_sha256: '0'.repeat(64) }));
  assert.equal(differing.answer, 'not_found');
  assert.deepEqual(differing.logged, [
    [`image job: the image of ${JOB} does not match its digest`],
  ]);
});

it('IMJ-54: composed without generators and storage, it quotes and reads nothing', async () => {
  const { db, statements } = serverOf({
    model_image_job: [delivered({ route: 'scripted' })],
  });
  const imageJobs = recordsWith(db);
  assert.equal(imageJobs.quote('scripted'), undefined);
  assert.equal(await imageJobs.read(JOB), 'not_found');
  assert.deepEqual(statements, []);
});

it('IMJ-57, IMJ-55: composed without generators and storage, open, listPending and queueDisposals work', async () => {
  const { db, statements } = serverOf({}, [
    listing(
      'from "model_image_job"',
      ['tests', 'pending', 7],
      [rowOf(modelImageJob, { id: JOB, subject: SUBJECT })],
    ),
    listing(
      'from "model_image_job"',
      [JOB],
      [
        rowOf(modelImageJob, {
          id: JOB,
          request_id: 'req-1',
          route: 'scripted',
        }),
      ],
    ),
  ]);
  const imageJobs = recordsWith(db);
  assert.deepEqual(await imageJobs.listPending('tests', 7), [
    { jobId: JOB, subject: SUBJECT },
  ]);
  await db.transaction(async (tx) => {
    await imageJobs.open(tx, {
      operationId: OPERATION,
      consumer: 'tests',
      subject: SUBJECT,
      route: 'scripted',
      now: NOW,
    });
    await imageJobs.queueDisposals(tx, [JOB]);
  });
  assert.equal(writes(statements, 'insert into', 'model_image_job').length, 1);
  assert.equal(
    writes(statements, 'insert into', 'model_image_job_disposal').length,
    1,
  );
});

it('IMJ-57, IMJ-58: a queued disposal holds the job id, and nothing of the supplier or the subject', async () => {
  const { db, statements } = serverOf({}, [
    listing(
      'from "model_image_job"',
      [OTHER],
      [
        rowOf(modelImageJob, {
          id: OTHER,
          request_id: 'req-1',
          route: 'scripted',
        }),
      ],
    ),
  ]);
  await db.transaction((tx) => recordsWith(db).queueDisposals(tx, [OTHER]));
  const [insert] = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  );
  assert.ok(insert);
  assert.equal(insert.values[0], OTHER);
  assert.ok(!insert.text.includes('request_id'));
  assert.ok(!insert.text.includes('route'));
  assert.ok(!insert.text.includes('subject'));
  assert.ok(!insert.text.includes('object_key'));
  assert.ok(insert.text.includes('on conflict ("id") do update'));
});

it('IMJ-57: no job to dispose of asks nothing of the database', async () => {
  const { db, statements } = serverOf({});
  await db.transaction((tx) => recordsWith(db).queueDisposals(tx, []));
  assert.equal(
    writes(statements, 'insert into', 'model_image_job_disposal').length,
    0,
  );
});

it.each([
  { failing: new ObjectStorageError('missing'), answer: 'not_found' },
  { failing: new ObjectStorageError('too-large'), answer: 'not_found' },
  { failing: new ObjectStorageError('unavailable'), answer: 'unavailable' },
  { failing: new Error('secret'), answer: 'unavailable' },
])(
  'IMJ-56, IMJ-53, IMJ-51: a storage that fails with $failing.message is $answer, asked for no more than the recorded size, and its text is not logged',
  async ({ failing, answer }) => {
    const log = captureLog('error');
    onTestFinished(log.restore);
    const storage = new MemoryObjectStorage();
    const asked: unknown[] = [];
    storage.get = (key, max) => {
      asked.push([key, max]);
      return Promise.reject(failing);
    };
    const { db } = serverOf({ model_image_job: [delivered()] });
    assert.equal(await recordsWith(db, {}, storage).read(JOB), answer);
    assert.deepEqual(asked, [[KEY, 3]]);
    assert.deepEqual(log.lines(), [
      `image job: the image of ${JOB} could not be read`,
    ]);
  },
);

const PENDING = ['one', 'two'].map((subject, at) =>
  rowOf(modelImageJob, { id: `${JOB.slice(0, -1)}${String(at + 7)}`, subject }),
);
const [FIRST, SECOND] = ['7', '8'].map((end) => `${JOB.slice(0, -1)}${end}`);

/** Starts the pending jobs of the key `tests`, up to 7 of them, and records what was started. */
async function startPending(
  start: (subject: string) => Promise<void> = () => Promise.resolve(),
  signal = new AbortController().signal,
) {
  const { db } = serverOf({}, [
    listing('from "model_image_job"', ['tests', 'pending', 7], PENDING),
  ]);
  const started: unknown[] = [];
  const outcome = await recordsWith(db)
    .startPending('tests', { rows: 7, signal }, (job) => {
      started.push(job);
      return start(job.subject);
    })
    .then(
      () => 'done',
      (error: unknown) => error,
    );
  return { started, outcome };
}

const BOTH = [
  { jobId: FIRST, subject: 'one' },
  { jobId: SECOND, subject: 'two' },
];

it('IMJ-65: each pending job of the consumer is given to the start, oldest first, up to the row limit', async () => {
  const run = await startPending();
  assert.equal(run.outcome, 'done');
  assert.deepEqual(run.started, BOTH);
});

it('IMJ-66: a start that fails holds back no other, and the failures are reported together', async () => {
  const down = new Error('down');
  const run = await startPending((subject) =>
    subject === 'one' ? Promise.reject(down) : Promise.resolve(),
  );
  assert.ok(run.outcome instanceof AggregateError);
  assert.deepEqual(run.outcome.errors, [down]);
  assert.deepEqual(run.started, BOTH);
});

it('IMJ-67: once the signal aborts, no further job is started', async () => {
  const controller = new AbortController();
  const run = await startPending(() => {
    controller.abort();
    return Promise.resolve();
  }, controller.signal);
  assert.deepEqual(run.started, BOTH.slice(0, 1));
});

/** Two megapixels, so it costs twice the size of IMJ-86. */
const LARGE = { width: 1024, height: 1024 };

/** Opens a job of the size, or of none, and returns what its insert names. */
async function openSized(size?: { width: number; height: number }) {
  const { db, statements } = serverOf({});
  await db.transaction((tx) =>
    recordsWith(db).open(tx, {
      operationId: OPERATION,
      consumer: 'tests',
      subject: SUBJECT,
      route: 'scripted',
      now: NOW,
      ...(size && { size }),
    }),
  );
  const [insert] = writes(statements, 'insert into', 'model_image_job');
  assert.ok(insert);
  return insert;
}

it('IMJ-97: the size named with the quote is priced, and the one named at the opening is kept by the job', async () => {
  const imageJobs = recordsWith(serverOf({}).db, { scripted: generatorWith() });
  const quoted = imageJobs.quote('scripted', LARGE);
  assert.equal(quoted?.quoteMicrousd, 80_000n);
  assert.equal(quoted.allocation.maxMicrousd, 80_000n);

  const sized = await openSized({ width: 512, height: 768 });
  assert.match(sized.text, /"requested_width", "requested_height"/);
  assert.ok(sized.values.includes(512));
  assert.ok(sized.values.includes(768));
  const unsized = await openSized();
  assert.ok(!unsized.values.includes(1024));
});

it.each([
  { width: 240, height: 768 },
  { width: 1024, height: 1040 },
  { width: 1000, height: 768 },
  { width: 512.5, height: 768 },
])(
  'IMJ-99: $width by $height is refused by the quote and the opening with a RangeError, also without generators, and nothing is recorded',
  async (size) => {
    const { db, statements } = serverOf({});
    for (const imageJobs of [
      recordsWith(db),
      recordsWith(db, { scripted: generatorWith() }),
    ]) {
      assert.throws(() => imageJobs.quote('scripted', size), RangeError);
      await assert.rejects(
        db.transaction((tx) =>
          imageJobs.open(tx, {
            operationId: OPERATION,
            consumer: 'tests',
            subject: SUBJECT,
            route: 'scripted',
            now: NOW,
            size,
          }),
        ),
        RangeError,
      );
    }
    assert.deepEqual(writes(statements, 'insert into', 'model_image_job'), []);
  },
);
