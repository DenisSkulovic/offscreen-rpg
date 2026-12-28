// Specification: image jobs in real PostgreSQL: the record and its listing, the one submission two
// runs compete for, and the disposal queue, its order and the conditional removal that keeps a
// re-armed entry (IMJ-1, IMJ-15, IMJ-19, IMJ-32, IMJ-57 to IMJ-78). Each case has a database of its own.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it, onTestFinished, vi } from 'vitest';
import type { ImageGenerator } from '@offscreen/images';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { createUsageServices } from '@offscreen/usage/composition';
import { createTestDatabase } from '@offscreen/db/test-database';
import {
  DISPOSAL_BUDGET_MS,
  createImageJobRecordServices,
  createImageJobServices,
  createStoredImageServices,
} from '../../src/index.js';
import { imageJobAllocation } from '../../src/images/image-job-policy.rules.js';
import { ImageJobRepository } from '../../src/images/image-job.repository.js';
import { openFunded } from '../fixtures/funded.js';
import {
  consumerOf,
  delegatingTo,
  generatorWith,
  signal,
} from '../fixtures/image-job.js';
import { rowsOf } from '../fixtures/rows.js';

const SCRIPTED = generatorWith();
const FINANCE_LOCK = 'select pg_advisory_xact_lock(714092631)';

async function createWorld() {
  const fx = await createTestDatabase();
  onTestFinished(() => fx.close());
  const records = createImageJobRecordServices({
    db: fx.db,
    clock: () => new Date(),
  }).imageJobs;

  const open = (operationId: string, subject: string) =>
    fx.db.transaction((tx) =>
      records.open(tx, {
        operationId,
        consumer: 'tests',
        subject,
        route: 'scripted',
        now: new Date(),
      }),
    );

  /** A job of an operation of its own; with a request id, one that reached the provider. */
  async function job(subject: string, requestId: string | null) {
    const operationId = await openFunded(fx, imageJobAllocation(SCRIPTED), 1);
    const id = await open(operationId, subject);
    if (requestId !== null) {
      await rowsOf(
        fx,
        `update model_image_job set request_id = $2 where id = $1`,
        [id, requestId],
      );
    }
    return { id, operationId };
  }

  const drain = (dispose: ImageGenerator['dispose'], rows = 10) =>
    createStoredImageServices({
      db: fx.db,
      generators: { scripted: delegatingTo(SCRIPTED, { dispose }) },
      storage: new MemoryObjectStorage(),
    }).images.drain({ rows, budgetMs: DISPOSAL_BUDGET_MS }, signal());

  /** The jobs queued for disposal, by request id. */
  const queued = () =>
    rowsOf(
      fx,
      'select id, request_id, route from model_image_job_disposal order by request_id',
    );

  return { fx, records, open, job, drain, queued };
}

describe('IMJ-1, IMJ-64, IMJ-78, IMJ-2, IMJ-79 the job record', () => {
  it('a job is pending with its route and deadline, and is listed for recovery until it ends', async () => {
    const { fx, records, job } = await createWorld();
    const { id } = await job('subject-a', null);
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
    assert.deepEqual(await records.listPending('tests', 100), [
      { jobId: id, subject: 'subject-a' },
    ]);
    await rowsOf(
      fx,
      `update model_image_job set state = 'failed' where id = $1`,
      [id],
    );
    assert.deepEqual(await records.listPending('tests', 100), []);
  });

  it('an operation has one job, and a job an operation Usage knows', async () => {
    const { open, job } = await createWorld();
    const { operationId } = await job('subject-a', null);
    const refusedWith =
      (code: string) => (error: { cause?: { code?: string } }) =>
        error.cause?.code === code;
    await assert.rejects(open(operationId, 'again'), refusedWith('23505'));
    await assert.rejects(open(randomUUID(), 'unfunded'), refusedWith('23503'));
  });
});

describe('IMJ-15, IMJ-19, IMJ-32, IMJ-18 the one submission', () => {
  it('two runs of one job send it once and pay for it once, and the image nobody will read is queued for disposal', async () => {
    const { fx, job, queued } = await createWorld();
    const { id, operationId } = await job('subject-a', null);
    const sent: string[] = [];
    const answer = Promise.withResolvers<undefined>();
    const { consumer, calls } = consumerOf();
    const { submission } = createImageJobServices({
      db: fx.db,
      usage: createUsageServices(),
      clock: () => new Date(),
      generators: {
        scripted: delegatingTo(SCRIPTED, {
          submit: async (wire, options) => {
            const outcome = await SCRIPTED.submit(wire, options);
            assert.equal(outcome.kind, 'accepted');
            sent.push(outcome.requestId);
            if (sent.length > 1) {
              answer.resolve(undefined); // Both sent: neither run would end first.
            }
            await answer.promise;
            return outcome;
          },
        }),
      },
      storage: new MemoryObjectStorage(),
      consumer,
    });
    assert.deepEqual(await submission.authorize(id), { next: 'submit' });

    // Both runs have read the job as unsent before either may move it.
    await fx.admin.query(`begin; ${FINANCE_LOCK}`);
    const runs = [1, 2].map(() => submission.submit(id, signal()));
    await fx.waitUntilBlocked(2);
    await fx.admin.query('commit');
    // The run that lost ends the job while the other still waits for the provider.
    await Promise.race(runs);
    answer.resolve(undefined);
    const steps = await Promise.all(runs);

    assert.equal(sent.length, 1);
    assert.deepEqual(steps.map(({ next }) => next).sort(), ['end', 'poll']);
    assert.deepEqual(
      await rowsOf(
        fx,
        `select s.basis, s.delta_microusd::text as cost from usage_settlement s
           join usage_attempt a on a.id = s.attempt_id where a.operation_id = $1`,
        [operationId],
      ),
      [{ basis: 'estimated', cost: '40000' }],
    );
    assert.deepEqual(
      await rowsOf(
        fx,
        'select state, failure, request_id from model_image_job where id = $1',
        [id],
      ),
      [{ state: 'failed', failure: 'submission_unknown', request_id: sent[0] }],
    );
    assert.deepEqual(calls.outcomes, [
      { kind: 'failed', reason: 'submission_unknown' },
    ]);
    assert.deepEqual(await queued(), [
      { id, request_id: sent[0], route: 'scripted' },
    ]);
  });
});

describe('IMJ-57, IMJ-59, IMJ-62, IMJ-58, IMJ-61 the disposal queue', () => {
  it('queues only the jobs that reached the provider, holding no subject', async () => {
    const { fx, records, job, drain, queued } = await createWorld();
    const reached = await job('subject-b', 'req-b');
    const unsent = await job('subject-c', null);
    await fx.db.transaction((tx) =>
      records.queueDisposals(tx, [reached.id, unsent.id]),
    );
    assert.deepEqual(await queued(), [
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
    await drain(() => Promise.resolve({ kind: 'disposed' }));
    assert.deepEqual(await queued(), []);
  });

  it('IMJ-59 a disposal that keeps failing never holds back a newer one', async () => {
    const { fx, job, drain, queued } = await createWorld();
    for (const n of [0, 1, 2]) {
      const { id } = await job(`order-${String(n)}`, `req-${String(n)}`);
      await rowsOf(
        fx,
        `insert into model_image_job_disposal (id, request_id, route, created_at)
         values ($1, $2, 'scripted', now() - make_interval(secs => $3::int))`,
        [id, `req-${String(n)}`, 100 - n],
      );
    }
    const asked: string[] = [];
    const dispose = (requestId: string) => {
      asked.push(requestId);
      return Promise.resolve(
        requestId === 'req-2'
          ? ({ kind: 'disposed' } as const)
          : ({ kind: 'unavailable', reason: 'http_status' } as const),
      );
    };
    const log = vi.spyOn(console, 'error').mockReturnValue();
    onTestFinished(() => {
      log.mockRestore();
    });
    await drain(dispose, 2);
    assert.deepEqual(asked, ['req-0', 'req-1']);
    await drain(dispose, 2);
    assert.deepEqual(asked.slice(2), ['req-2', 'req-0']);
    assert.deepEqual(
      (await queued()).map((row) => row.request_id),
      ['req-0', 'req-1'],
    );
  });

  it('IMJ-62 IMJ-63 an entry re-armed during a drain in flight is kept for the next drain', async () => {
    const { fx, records, job, drain, queued } = await createWorld();
    const { id } = await job('late', 'req-late');
    await fx.db.transaction((tx) => records.queueDisposals(tx, [id]));
    await drain(async () => {
      await new ImageJobRepository(fx.db, () => new Date()).rearmDisposal(id);
      return { kind: 'disposed' };
    });
    assert.equal((await queued()).length, 1);
    await drain(() => Promise.resolve({ kind: 'disposed' }));
    assert.deepEqual(await queued(), []);
  });
});
