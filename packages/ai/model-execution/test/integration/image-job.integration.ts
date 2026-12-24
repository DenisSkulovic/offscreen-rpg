// Specification: image jobs in real PostgreSQL: the record and its listing, the disposal queue, its
// order and the conditional removal that keeps a re-armed entry (MEX-28, MEX-47 to MEX-52).
import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { createImageGenerator, type ImageGenerator } from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import {
  DISPOSAL_BUDGET_MS,
  createStoredImageServices,
} from '../../src/index.js';
import { ImageJobRepository } from '../../src/images/image-job.repository.js';
import { servicesOf } from '../fixtures/services.js';
import { funded } from '../fixtures/funded.js';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { rowsOf } from '../fixtures/rows.js';

let fx: TestDatabase;
let records: ReturnType<typeof servicesOf>['imageJobs'];
beforeAll(async () => {
  fx = await createTestDatabase();
  records = servicesOf({ db: fx.db }).imageJobs;
});
afterAll(async () => {
  await fx.close();
});

/** The scripted generator with its disposal replaced; every other step is delegated to it. */
const generator = (dispose: ImageGenerator['dispose']): ImageGenerator => {
  const scripted = createImageGenerator({
    kind: 'scripted',
    model: 'scripted/image',
    unitPriceMicrousd: 40_000,
    script: {
      submit: 'accept',
      result: 'success',
      image: 'valid',
      delayMs: 0,
      costUsd: '0.04',
    },
  });
  return {
    supplier: scripted.supplier,
    model: scripted.model,
    prepare: (request) => scripted.prepare(request),
    submit: (job, options) => scripted.submit(job, options),
    status: (requestId, options) => scripted.status(requestId, options),
    result: (requestId, options) => scripted.result(requestId, options),
    cancel: (requestId, options) => scripted.cancel(requestId, options),
    acquire: (image, expected, options) =>
      scripted.acquire(image, expected, options),
    dispose,
  };
};

async function job(subject: string, requestId: string | null) {
  const { operationId } = await funded(fx);
  const id = await fx.db.transaction((tx) =>
    records.open(tx, {
      operationId,
      consumer: 'tests',
      subject,
      route: 'scripted',
      now: new Date(),
    }),
  );
  if (requestId !== null) {
    await rowsOf(
      fx,
      `update model_image_job set request_id = $2 where id = $1`,
      [id, requestId],
    );
  }
  return { id, operationId };
}

const limits = { rows: 10, budgetMs: DISPOSAL_BUDGET_MS };
const run = (dispose: ImageGenerator['dispose']) =>
  createStoredImageServices({
    db: fx.db,
    generators: { scripted: generator(dispose) },
    storage: new MemoryObjectStorage(),
  }).images.drain(limits, new AbortController().signal);

describe('MEX-28, MEX-50, MEX-51 the job record', () => {
  it('a job is pending with its route and deadline, listed for recovery, and one per operation', async () => {
    const { id, operationId } = await job('subject-a', null);
    const [row] = await rowsOf(
      fx,
      `select state, submission, route, subject from model_image_job where id = $1`,
      [id],
    );
    assert.deepEqual(row, {
      state: 'pending',
      submission: 'unsent',
      route: 'scripted',
      subject: 'subject-a',
    });
    assert.ok(
      (await records.listPending('tests', 100)).some(
        (p) => p.jobId === id && p.subject === 'subject-a',
      ),
    );
    await assert.rejects(
      fx.db.transaction((tx) =>
        records.open(tx, {
          operationId,
          consumer: 'tests',
          subject: 'again',
          route: 'scripted',
          now: new Date(),
        }),
      ),
    );
    await rowsOf(
      fx,
      `update model_image_job set state = 'failed' where id = $1`,
      [id],
    );
    assert.ok(
      !(await records.listPending('tests', 100)).some((p) => p.jobId === id),
    );
  });
});

describe('MEX-47 to MEX-49, MEX-52 the disposal queue', () => {
  it('queues only the jobs that reached the provider, holding no subject', async () => {
    const reached = await job('subject-b', 'req-b');
    const unsent = await job('subject-c', null);
    await fx.db.transaction((tx) =>
      records.queueDisposals(tx, [reached.id, unsent.id]),
    );
    const queued = await rowsOf(
      fx,
      `select id, request_id, route from model_image_job_disposal where id in ($1, $2)`,
      [reached.id, unsent.id],
    );
    assert.deepEqual(queued, [
      { id: reached.id, request_id: 'req-b', route: 'scripted' },
    ]);
    const columns = await rowsOf(
      fx,
      `select column_name from information_schema.columns
        where table_name = 'model_image_job_disposal' order by column_name`,
    );
    assert.deepEqual(
      columns.map((c) => c.column_name),
      ['attempted_at', 'created_at', 'id', 'request_id', 'route'],
    );
    await run(() => Promise.resolve({ kind: 'disposed' }));
    assert.deepEqual(
      await rowsOf(
        fx,
        `select id from model_image_job_disposal where id = $1`,
        [reached.id],
      ),
      [],
    );
  });

  it('MEX-48 a disposal that keeps failing never holds back a newer one', async () => {
    await rowsOf(fx, 'delete from model_image_job_disposal');
    const ids: string[] = [];
    for (const n of [0, 1, 2]) {
      const { id } = await job(`order-${String(n)}`, `req-${String(n)}`);
      ids.push(id);
      await rowsOf(
        fx,
        `insert into model_image_job_disposal (id, request_id, route, created_at)
         values ($1, $2, 'scripted', now() - make_interval(secs => $3::int))`,
        [id, `req-${String(n)}`, 100 - n],
      );
    }
    const failing = new Set(['req-0', 'req-1']);
    const disposed: string[] = [];
    const dispose = (requestId: string) => {
      disposed.push(requestId);
      return Promise.resolve(
        failing.has(requestId)
          ? ({ kind: 'unavailable', reason: 'http_status' } as const)
          : ({ kind: 'disposed' } as const),
      );
    };
    const pass = () =>
      createStoredImageServices({
        db: fx.db,
        generators: { scripted: generator(dispose) },
        storage: new MemoryObjectStorage(),
      }).images.drain(
        { rows: 2, budgetMs: DISPOSAL_BUDGET_MS },
        new AbortController().signal,
      );
    const log = console.error;
    console.error = () => undefined;
    try {
      await pass();
      assert.deepEqual(disposed, ['req-0', 'req-1']);
      await pass();
    } finally {
      console.error = log;
    }
    assert.deepEqual(disposed.slice(2), ['req-2', 'req-0']);
    const left = await rowsOf(
      fx,
      'select id from model_image_job_disposal where id = any($1) order by request_id',
      [ids],
    );
    assert.deepEqual(
      left.map((r) => r.id),
      ids.slice(0, 2),
    );
  });

  it('MEX-49 an entry re-armed during a drain in flight is kept for the next drain', async () => {
    await rowsOf(fx, 'delete from model_image_job_disposal');
    const { id } = await job('late', 'req-late');
    await fx.db.transaction((tx) => records.queueDisposals(tx, [id]));
    let first = true;
    await run(async () => {
      if (first) {
        first = false;
        await new ImageJobRepository(fx.db, () => new Date()).rearmDisposal(id);
      }
      return { kind: 'disposed' };
    });
    assert.equal(
      (
        await rowsOf(
          fx,
          `select 1 from model_image_job_disposal where id = $1`,
          [id],
        )
      ).length,
      1,
    );
    await run(() => Promise.resolve({ kind: 'disposed' }));
    assert.deepEqual(
      await rowsOf(fx, `select 1 from model_image_job_disposal where id = $1`, [
        id,
      ]),
      [],
    );
  });
});
