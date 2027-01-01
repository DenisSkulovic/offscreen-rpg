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
  type Admission,
} from '../../src/index.js';
import { imageJobAllocation } from '../../src/image-job-policy.rules.js';
import { ImageJobRepository } from '../../src/image-job.repository.js';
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
      `select d.id, j.request_id, j.route from model_image_job_disposal d
         join model_image_job j using (id) order by j.request_id`,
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

  it('IMJ-97: a job keeps the size named at its opening, both or neither and within the limit', async () => {
    const { fx, records } = await createWorld();
    const operationId = await openFunded(fx, imageJobAllocation(SCRIPTED), 1);
    const id = await fx.db.transaction((tx) =>
      records.open(tx, {
        operationId,
        consumer: 'tests',
        subject: 'subject-a',
        route: 'scripted',
        now: new Date(),
        size: { width: 512, height: 768 },
      }),
    );
    assert.deepEqual(
      await rowsOf(
        fx,
        `select requested_width, requested_height, width, height from model_image_job where id = $1`,
        [id],
      ),
      [
        {
          requested_width: 512,
          requested_height: 768,
          width: null,
          height: null,
        },
      ],
    );
    for (const change of [
      'requested_height = null',
      'requested_width = 1040',
      'requested_width = 500',
      'requested_height = 240',
    ]) {
      await assert.rejects(
        rowsOf(fx, `update model_image_job set ${change} where id = $1`, [id]),
        { code: '23514' },
      );
    }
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
    // Both runs have read the job as unsent before either may move it.
    await fx.admin.query(`begin; ${FINANCE_LOCK}`);
    const runs = [1, 2].map(() => submission.order(id, signal()));
    await fx.waitUntilBlocked(2);
    await fx.admin.query('commit');
    // The run that lost ends the job while the other still waits for the provider.
    await Promise.race(runs);
    answer.resolve(undefined);
    const steps = await Promise.all(runs);

    assert.equal(sent.length, 1);
    assert.deepEqual(steps.map(({ kind }) => kind).sort(), ['ended', 'sent']);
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
      ['attempted_at', 'created_at', 'id'],
    );
    await drain(() => Promise.resolve({ kind: 'disposed' }));
    assert.deepEqual(await queued(), []);
  });

  it('IMJ-59 IMJ-102 one pass reaches every disposal, each once, and one that keeps failing never holds back a newer one', async () => {
    const { fx, job, drain, queued } = await createWorld();
    for (const n of [0, 1, 2]) {
      const { id } = await job(`order-${String(n)}`, `req-${String(n)}`);
      await rowsOf(
        fx,
        `insert into model_image_job_disposal (id, created_at)
         values ($1, now() - make_interval(secs => $2::int))`,
        [id, 100 - n],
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
    assert.deepEqual(asked, ['req-0', 'req-1', 'req-2']);
    await drain(dispose, 2);
    assert.deepEqual(asked.slice(3), ['req-0', 'req-1']);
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

describe('IMJ-100, IMJ-32 a finish run again after its settlement', () => {
  it('states the same cost to Usage, which books it once, and delivers', async () => {
    const { fx, open } = await createWorld();
    const operationId = await openFunded(fx, imageJobAllocation(SCRIPTED), 1);
    const id = await open(operationId, 'subject-a');
    let downloads = 0;
    const { consumer } = consumerOf();
    const { submission, completion } = createImageJobServices({
      db: fx.db,
      usage: createUsageServices(),
      clock: () => new Date(),
      generators: {
        scripted: delegatingTo(SCRIPTED, {
          acquire: (...args) => {
            downloads += 1;
            return downloads === 1
              ? Promise.resolve({ kind: 'unavailable', reason: 'transport' })
              : SCRIPTED.acquire(...args);
          },
        }),
      },
      storage: new MemoryObjectStorage(),
      consumer,
    });
    const settled = () =>
      rowsOf(
        fx,
        `select s.basis, s.delta_microusd::text as cost, j.state from usage_settlement s
           join usage_attempt a on a.id = s.attempt_id
           join model_image_job j on j.operation_id = a.operation_id
          where a.operation_id = $1`,
        [operationId],
      );
    await submission.order(id, signal());

    const first = await completion.finish(id, { kind: 'completed' }, signal());
    assert.equal(first.kind, 'waiting');
    assert.deepEqual(await settled(), [
      { basis: 'reported', cost: '40000', state: 'pending' },
    ]);
    const second = await completion.finish(id, { kind: 'completed' }, signal());

    assert.deepEqual(second, { kind: 'ended' });
    assert.deepEqual(await settled(), [
      { basis: 'reported', cost: '40000', state: 'delivered' },
    ]);
  });
});

/** A job whose consumer authorizes an attempt of its own for its words and dies before it has them. */
async function diedWriting() {
  const { fx, open } = await createWorld();
  const usage = createUsageServices();
  const allocation = imageJobAllocation(SCRIPTED);
  const operationId = await openFunded(
    fx,
    { ...allocation, maxMicrousd: 2n * allocation.maxMicrousd },
    2,
  );
  const id = await open(operationId, 'subject-a');
  const now = { admission: 'continue' as Admission, late: 0, asked: 0 };

  /** The consumer's own funded call, left authorized by the crash. */
  const call = async ({ execution }: { execution: string }) => {
    await usage.finance.financeTransaction(
      fx.db,
      { operationId },
      async (tx, fin) => {
        const reserved = await usage.attempts.reserveAttempt(tx, fin, {
          operationId,
          execution,
          attemptKey: 'words:1',
          source: allocation.source,
          provider: allocation.provider,
          item: allocation.item,
          amountMicrousd: 1_000n,
        });
        assert.equal(reserved.kind, 'reserved');
        assert.ok('attemptId' in reserved);
        await usage.attempts.authorizeAttempt(tx, fin, {
          attemptId: reserved.attemptId,
          execution,
        });
      },
    );
  };
  const { consumer } = consumerOf();
  const { submission } = createImageJobServices({
    db: fx.db,
    usage,
    clock: () => new Date(Date.now() + now.late),
    generators: { scripted: SCRIPTED },
    storage: new MemoryObjectStorage(),
    consumer: {
      ...consumer,
      admit: () => Promise.resolve(now.admission),
      prompt: async (_subject, bound) => {
        now.asked += 1;
        if (now.admission !== 'continue') {
          return undefined;
        }
        if (now.asked === 1) {
          await call(bound);
        }
        throw new Error('the call is held');
      },
    },
  });
  await assert.rejects(submission.order(id, signal()), /held/u);

  const attempts = () =>
    rowsOf(
      fx,
      `select state from usage_attempt where operation_id = $1 order by attempt_key`,
      [operationId],
    );
  const job = () =>
    rowsOf(fx, 'select state, failure from model_image_job where id = $1', [
      id,
    ]);
  return { now, attempts, job, run: () => submission.order(id, signal()) };
}

/** The job's own attempt released unsent, and the consumer's settled: none left authorized. */
const CLOSED = [{ state: 'released' }, { state: 'settled' }];

describe('IMJ-93 to IMJ-96 a consumer that died while its words were written', () => {
  for (const [admission, failure] of [
    ['gone', 'gone'],
    ['stop', 'stopped'],
  ] as const) {
    it(`IMJ-93 then ${admission}: the job ends and nothing stays authorized`, async () => {
      const died = await diedWriting();
      died.now.admission = admission;
      await died.run();
      assert.deepEqual(await died.job(), [{ state: 'failed', failure }]);
      assert.deepEqual(await died.attempts(), CLOSED);
    });
  }

  it('IMJ-96 IMJ-95 IMJ-93 a held call keeps the job pending until the latest send time, then it ends unasked and settled', async () => {
    const died = await diedWriting();
    await assert.rejects(died.run(), /held/u);
    assert.deepEqual(await died.job(), [{ state: 'pending', failure: null }]);
    assert.equal(died.now.asked, 2);

    died.now.late = 9 * 60_000;
    await died.run();

    assert.equal(died.now.asked, 2);
    assert.deepEqual(await died.job(), [
      { state: 'failed', failure: 'deadline' },
    ]);
    assert.deepEqual(await died.attempts(), CLOSED);
  });
});
