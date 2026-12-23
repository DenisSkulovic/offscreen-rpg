// Specification: a job's records, what a consumer asks of them, the job's transaction, its money
// and how it fails (MEX-28, MEX-30 to MEX-32, MEX-40, MEX-43 to MEX-47), with the database scripted
// and Usage faked.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';
import type { Db } from '@offscreen/db';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { modelImageJob } from '../db/index.js';
import {
  JOB,
  NOW,
  OPERATION,
  SUBJECT,
  closedAs,
  consumerOf,
  depsOf,
  generatorWith,
  jobOf,
  jobUsage,
  listing,
  rowOf,
  serverOf,
  writes,
} from '../../test/fixtures/image-job.js';
import { captureLog, refusal } from '../../test/fixtures/call-world.js';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobService } from './image-job.service.js';
import type { ImageGenerators } from './image-job.types.js';

it('MEX-28: a job is recorded with its operation, subject, route and a deadline 10 minutes from now', async () => {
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

/** The records as the application composes them: no consumer hooks. */
const recordsWith = (
  db: Db,
  generators?: ImageGenerators,
  storage?: MemoryObjectStorage,
) =>
  new ImageJobService(
    db,
    jobUsage().services,
    'records-only',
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

it('MEX-28: the quote of a route is its generator, quote and allocation; a route without a generator has none', () => {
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
  const imageJobs = recordsWith(db);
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

it('MEX-47: a queued disposal holds the job id, the request id and the route, and nothing of the subject', async () => {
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
  assert.deepEqual(insert.values.slice(0, 3), [OTHER, 'req-1', 'scripted']);
  assert.ok(!insert.text.includes('subject'));
  assert.ok(!insert.text.includes('object_key'));
  assert.ok(insert.text.includes('on conflict ("id") do update'));
});

it('MEX-47: no job to dispose of asks nothing of the database', async () => {
  const { db, statements } = serverOf({});
  await db.transaction((tx) => recordsWith(db).queueDisposals(tx, []));
  assert.equal(
    writes(statements, 'insert into', 'model_image_job_disposal').length,
    0,
  );
});

it('MEX-30: a composition missing a hook fails at composition; a records-only one is composed and runs no job', async () => {
  const { db } = serverOf({});
  const jobs = new ImageJobRepository(db, () => NOW);
  const { consumer } = consumerOf();
  const { notify: _notify, ...partial } = consumer;
  assert.throws(
    () =>
      Reflect.construct(ImageJobService, [
        db,
        jobUsage().services,
        partial,
        jobs,
      ]),
    /no notify hook/u,
  );
  await assert.rejects(
    recordsWith(db).inJob(jobOf(), 'the step', () => Promise.resolve()),
    /no consumer hooks/u,
  );
});

/** The records with the consumer's hooks. */
const hooked = (deps: ReturnType<typeof depsOf>) =>
  new ImageJobService(
    deps.db,
    deps.usage,
    deps.consumer,
    new ImageJobRepository(deps.db, () => NOW),
    deps.generators,
    deps.storage,
  );

it('MEX-31, MEX-44: a job transaction locks the subject before its work, and tells readers only after a commit that told the consumer', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  const records = hooked(deps);
  await records.inJob(jobOf(), 'the step', () => {
    deps.calls.log.push('work');
    return Promise.resolve();
  });
  assert.deepEqual(deps.calls.log, ['lock', 'work']);
  assert.deepEqual(deps.calls.notified, []);
  await records.inJob(jobOf(), 'the step', async (scope) => {
    await records.tellEnd(scope, jobOf(), { kind: 'delivered' });
    assert.deepEqual(deps.calls.notified, []);
  });
  assert.deepEqual(deps.calls.notified, [SUBJECT]);
});

it('MEX-33: a job transaction not acknowledged throws, naming the step, and tells nobody', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  deps.funded.answer('financeTransaction', refusal('busy'));
  await assert.rejects(
    hooked(deps).inJob(jobOf(), 'the settlement', () => Promise.resolve()),
    { name: 'ImageJobUnacknowledged', message: /the settlement/u },
  );
  assert.deepEqual(deps.calls.notified, []);
});

it('MEX-44: a notice that fails never fails the job', async () => {
  const base = consumerOf();
  const deps = depsOf(serverOf({}).db, generatorWith(), {
    consumer: {
      ...base.consumer,
      notify: () => Promise.reject(new Error('x')),
    },
  });
  const records = hooked(deps);
  await records.inJob(jobOf(), 'the step', (scope) =>
    records.tellEnd(scope, jobOf(), { kind: 'delivered' }),
  );
  assert.deepEqual(base.calls.outcomes, [{ kind: 'delivered' }]);
});

it('MEX-46: the read asks the storage for no more than the recorded size, and logs no error text', async (t) => {
  const log = captureLog('error');
  t.after(log.restore);
  const storage = new MemoryObjectStorage();
  const asked: unknown[] = [];
  storage.get = (key, max) => {
    asked.push([key, max]);
    return Promise.reject(new Error('secret'));
  };
  const { db } = serverOf({ model_image_job: [delivered()] });
  assert.equal(await recordsWith(db, {}, storage).read(JOB), 'not_found');
  assert.deepEqual(asked, [[KEY, 3]]);
  assert.deepEqual(log.lines(), [
    `image job: the image of ${JOB} could not be read`,
  ]);
});

it('MEX-43: a job another run already ended is not failed again: nothing is closed, told or asked', async () => {
  const ended = {
    ...listing('update "model_image_job" set "state"', [JOB, 'pending'], []),
    times: 1,
  };
  const { db } = serverOf({}, [ended]);
  const deps = depsOf(db, generatorWith());
  const records = new ImageJobService(
    deps.db,
    deps.usage,
    deps.consumer,
    new ImageJobRepository(db, deps.clock),
    deps.generators,
    deps.storage,
  );
  await records.end(jobOf({ requestId: 'req-1' }), { failure: 'deadline' });
  assert.equal(closedAs(deps.funded), null);
  assert.deepEqual(deps.calls.outcomes, []);
});
