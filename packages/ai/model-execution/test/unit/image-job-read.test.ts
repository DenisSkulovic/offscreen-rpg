// Specification: a consumer asks what a route's job costs and reads a delivered job's image through
// `imageJobs`, composed with or without the generators and the storage (MEX-28, MEX-46, MEX-47).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';
import type { Db } from '@offscreen/db';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { modelImageJob } from '../../src/db/index.js';
import { createModelExecutionServices } from '../../src/index.js';
import {
  JOB,
  NOW,
  OPERATION,
  SUBJECT,
  generatorWith,
  jobUsage,
  listing,
  rowOf,
  serverOf,
  writes,
} from './image-job-fixtures.js';

const KEY = `image-jobs/${JOB}`;
const BYTES = new Uint8Array([1, 2, 3]);
const DIGEST = createHash('sha256').update(BYTES).digest('hex');

const parts = (db: Db) => ({
  db,
  usage: jobUsage().services,
  clock: () => NOW,
});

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
  const { imageJobs } = createModelExecutionServices({
    ...parts(db),
    generators: {},
    storage,
  });
  const log = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    return { answer: await imageJobs.read(JOB), logged };
  } finally {
    console.error = log;
  }
}

it('MEX-28: the quote of a route is its generator, quote and allocation; a route without a generator has none', () => {
  const { db } = serverOf({});
  const { imageJobs } = createModelExecutionServices({
    ...parts(db),
    generators: { scripted: generatorWith() },
    storage: new MemoryObjectStorage(),
  });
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

it('MEX-46: a delivered image is read with its type', async () => {
  assert.deepEqual((await read(delivered())).answer, {
    bytes: BYTES,
    contentType: 'image/png',
  });
});

it('MEX-46: no delivered job or an absent object is not_found', async () => {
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

it('MEX-46: an image whose digest differs from the recorded one is not_found', async () => {
  const differing = await read(delivered({ image_sha256: '0'.repeat(64) }));
  assert.equal(differing.answer, 'not_found');
  assert.deepEqual(differing.logged, [
    [`image job: the image of ${JOB} does not match its digest`],
  ]);
});

it('MEX-46: composed without generators and storage, it quotes and reads nothing', async () => {
  const { db, statements } = serverOf({
    model_image_job: [delivered({ route: 'scripted' })],
  });
  const { imageJobs } = createModelExecutionServices(parts(db));
  assert.equal(imageJobs.quote('scripted'), undefined);
  assert.equal(await imageJobs.read(JOB), 'not_found');
  assert.deepEqual(statements, []);
});

it('MEX-46, MEX-47: composed without generators and storage, open, listPending and queueDisposals work', async () => {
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
  const { imageJobs } = createModelExecutionServices(parts(db));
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
