// Specification: the last Activity of a job settles its cost, then stores and delivers the image
// or fails the job; status reads, the deadline cancel and the stored image's read-back (MEX-38 to
// MEX-46).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';
import { modelImageJob } from '../../src/db/tables.js';
import { finishJob } from '../../src/image-job/finish.js';
import { readJobImage } from '../../src/image-job/open.js';
import { cancelJob, statusOf } from '../../src/image-job/status.js';
import {
  ATTEMPT,
  JOB,
  NOW,
  SUBJECT,
  depsOf,
  generatorWith,
  jobOf,
  requestIdOf,
  rowOf,
  serverOf,
  setOf,
  failedWrite,
  signal,
  usageTables,
  writes,
  type ConsumerOptions,
  type Tables,
} from './image-job-fixtures.js';

const KEY = `image-jobs/${JOB}`;

/** The job's end, run against one state of Usage; what was written, stored and told is returned. */
async function finish(
  end: Parameters<typeof finishJob>[2],
  options: ConsumerOptions & {
    script?: Parameters<typeof generatorWith>[0];
    tables?: (tables: Tables) => Tables;
    requestId?: boolean;
    preStore?: Uint8Array;
  } = {},
) {
  const generator = generatorWith(options.script);
  const tables = (options.tables ?? ((t) => t))(
    usageTables('authorized', generator),
  );
  const { db, statements } = serverOf(tables);
  const deps = depsOf(db, generator, options);
  const requestId =
    options.requestId === false ? null : await requestIdOf(generator);
  if (options.preStore) {
    await deps.storage.putIfAbsent(KEY, options.preStore, 'image/png');
  }
  const row = jobOf({ requestId, submission: 'accepted' });
  await finishJob(deps, row, end, signal());
  const failure = setOf(failedWrite(statements)).failure;
  return {
    statements,
    calls: deps.calls,
    storage: deps.storage,
    failure,
    requestId,
  };
}

const settlements = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'insert into', 'usage_settlement');
const delivered = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'update', 'model_image_job').filter(
    (s) => s.values[0] === 'delivered',
  );
const closes = (statements: Parameters<typeof writes>[0], outcome: string) =>
  writes(statements, 'update', 'usage_operation').filter(
    (s) => s.values[0] === outcome,
  );
const stored = (storage: {
  get: (key: string, max: number) => Promise<Uint8Array>;
}) => storage.get(KEY, 1_000_000);

it('MEX-40, MEX-42, MEX-43: a completed job settles its cost, stores the image privately and delivers it, and the consumer is told', async () => {
  const { statements, calls, storage } = await finish({ kind: 'completed' });
  assert.equal(settlements(statements)[0]?.values[2], 'charged');
  assert.equal(delivered(statements).length, 1);
  assert.equal(closes(statements, 'delivered').length, 1);
  assert.equal(closes(statements, 'failed').length, 0);
  assert.ok((await stored(storage)).byteLength > 0);
  assert.deepEqual(calls.outcomes, [{ kind: 'delivered' }]);
  assert.deepEqual(calls.notified, [SUBJECT]);
});

it('MEX-41: an image the provider flagged is charged, never stored or delivered, and the job fails as image_flagged', async () => {
  const { statements, storage, failure, calls } = await finish(
    { kind: 'completed' },
    { script: { result: 'flagged' } },
  );
  assert.equal(settlements(statements)[0]?.values[2], 'charged');
  assert.equal(failure, 'image_flagged');
  assert.equal(delivered(statements).length, 0);
  assert.equal(closes(statements, 'failed').length, 1);
  await assert.rejects(stored(storage));
  assert.deepEqual(calls.outcomes, [
    { kind: 'failed', reason: 'image_flagged' },
  ]);
});

it('MEX-41: a completed job whose image does not validate is charged but not delivered, and fails', async () => {
  const { statements, failure, storage } = await finish(
    { kind: 'completed' },
    { script: { image: 'invalid' } },
  );
  assert.equal(settlements(statements)[0]?.values[2], 'charged');
  assert.match(String(failure), /^image_/u);
  assert.equal(delivered(statements).length, 0);
  await assert.rejects(stored(storage));
});

it('MEX-36, MEX-40: a result that expired or is unavailable keeps the hold with the request id and fails', async () => {
  const { statements, failure, requestId } = await finish(
    { kind: 'completed' },
    { script: { result: 'expired' } },
  );
  const settlement = settlements(statements)[0];
  assert.ok(settlement);
  assert.equal(settlement.values[2], 'unknown');
  assert.equal(settlement.values[3], requestId);
  assert.equal(failure, 'result_expired');
  assert.equal(delivered(statements).length, 0);
  const released = writes(statements, 'update', 'usage_attempt').filter(
    (s) =>
      s.values[0] === 'released' && s.text.includes('"usage_attempt"."id" ='),
  );
  assert.equal(released.length, 0);
});

it('MEX-40: a job that ran past its deadline or was lost fails with its hold kept, and nothing is stored', async () => {
  for (const [kind, reason] of [
    ['timeout', 'deadline'],
    ['lost', 'job_lost'],
  ] as const) {
    const { statements, failure } = await finish({ kind });
    assert.equal(failure, reason);
    assert.equal(settlements(statements)[0]?.values[2], 'unknown');
    assert.equal(delivered(statements).length, 0);
  }
});

it('MEX-40: a job without a request id fails as no_job and reports no identity', async () => {
  const { statements, failure } = await finish(
    { kind: 'completed' },
    { requestId: false },
  );
  assert.equal(failure, 'no_job');
  assert.equal(settlements(statements)[0]?.values[3], null);
});

it('MEX-40: a failed job reports its evidence: a zero cost is not charged, a priced one is, an unresolved one is unknown', async () => {
  for (const [charge, kind] of [
    [{ state: 'exact', costUsd: '0', effectId: 'req-1' }, 'not_charged'],
    [{ state: 'exact', costUsd: '0.02', effectId: 'req-1' }, 'charged'],
    [{ state: 'unresolved', effectId: 'req-1' }, 'unknown'],
  ] as const) {
    const { statements, failure } = await finish({ kind: 'failed', charge });
    assert.equal(failure, 'provider_failed');
    assert.equal(settlements(statements)[0]?.values[2], kind);
  }
});

it('MEX-36: a job with no Usage attempt fails as no_attempt and settles nothing', async () => {
  const { statements, failure } = await finish(
    { kind: 'completed' },
    { tables: (t) => ({ ...t, usage_attempt: [] }) },
  );
  assert.equal(failure, 'no_attempt');
  assert.equal(settlements(statements).length, 0);
});

it('MEX-43: an image is delivered only when delivery is clear in Usage: an open flag closes the operation as failed', async () => {
  const { statements, failure, storage } = await finish(
    { kind: 'completed' },
    {
      tables: (t) => ({
        ...t,
        usage_flag: [{ attempt_id: ATTEMPT, kind: 'overrun' }],
      }),
    },
  );
  assert.equal(failure, 'delivery_blocked');
  assert.equal(delivered(statements).length, 0);
  assert.equal(closes(statements, 'failed').length, 1);
  assert.ok((await stored(storage)).byteLength > 0);
});

it('MEX-42, MEX-43: a job finishing after the subject is gone stores nothing, delivers nothing and tells the consumer nothing', async () => {
  const { statements, storage, failure, calls } = await finish(
    { kind: 'completed' },
    { admit: ['gone'] },
  );
  assert.equal(failure, 'gone');
  assert.equal(delivered(statements).length, 0);
  assert.deepEqual(calls.outcomes, []);
  assert.equal(closes(statements, 'failed').length, 1);
  await assert.rejects(stored(storage));
});

it('MEX-42: an object already stored under the key must be the same bytes: different bytes fail, the same bytes are delivered', async () => {
  const different = await finish(
    { kind: 'completed' },
    { preStore: new Uint8Array([9, 9, 9]) },
  );
  assert.equal(different.failure, 'stored_image_differs');
  assert.equal(delivered(different.statements).length, 0);

  const first = await finish({ kind: 'completed' });
  const bytes = await stored(first.storage);
  const rerun = await finish({ kind: 'completed' }, { preStore: bytes });
  assert.equal(delivered(rerun.statements).length, 1);
});

it('MEX-49: a job that stores its image after its disposal was queued re-arms the queue entry', async () => {
  const { statements } = await finish({ kind: 'completed' });
  const rearm = writes(statements, 'update', 'model_image_job_disposal');
  assert.equal(rearm.length, 1);
  assert.deepEqual([rearm[0]?.values[0], rearm[0]?.values[1]], [null, JOB]);
});

it('MEX-43, MEX-47: a job that is gone after it stored its image queues its request id and route, with no subject, and the next drain can reach the object', async () => {
  const { statements, requestId, storage } = await finish(
    { kind: 'completed' },
    { admit: ['continue', 'gone'] },
  );
  const [queued] = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  );
  assert.deepEqual(queued?.values.slice(0, 3), [JOB, requestId, 'scripted']);
  assert.ok(!queued.text.includes('subject'));
  assert.ok((await stored(storage)).byteLength > 0);
});

it('MEX-38, MEX-39: a status read is lost without a request id or generator, a timeout past the deadline, and waiting or completed otherwise', async () => {
  const generator = generatorWith({ delayMs: 10_000 }, () => NOW.getTime());
  const requestId = await requestIdOf(generator);
  const live = jobOf({ requestId, submission: 'accepted' });
  const statusAt = (
    clock: () => Date,
    row: ReturnType<typeof jobOf> | undefined,
    withGenerator: typeof generator | undefined,
  ) => {
    const { db } = serverOf(usageTables());
    return statusOf({ ...depsOf(db, withGenerator), clock }, row, signal());
  };
  assert.deepEqual(await statusAt(() => NOW, live, generator), {
    kind: 'waiting',
  });
  assert.deepEqual(
    await statusAt(() => new Date(NOW.getTime() + 600_000), live, generator),
    { kind: 'timeout' },
  );
  for (const row of [
    jobOf({ requestId: null }),
    jobOf({ requestId, state: 'failed' }),
    undefined,
  ]) {
    assert.deepEqual(await statusAt(() => NOW, row, generator), {
      kind: 'lost',
    });
  }
  assert.deepEqual(await statusAt(() => NOW, live, undefined), {
    kind: 'lost',
  });
  const late = generatorWith({ delayMs: 10_000 }, () => NOW.getTime() + 20_000);
  const { db } = serverOf(usageTables());
  assert.deepEqual(
    await statusOf(depsOf(db, late), jobOf({ requestId }), signal()),
    { kind: 'completed' },
  );
});

it('MEX-40: a failed provider job carries its charge evidence to the last Activity', async () => {
  const failing = generatorWith({ result: 'failure' });
  const { db } = serverOf(usageTables());
  const status = await statusOf(
    depsOf(db, failing),
    jobOf({ requestId: await requestIdOf(failing) }),
    signal(),
  );
  assert.equal(status.kind, 'failed');
});

it('MEX-39: a submitted job past its deadline is cancelled once; one with no request id sends nothing', async () => {
  const generator = generatorWith();
  const calls: string[] = [];
  const spy = {
    ...generator,
    cancel: (id: string) => {
      calls.push(id);
      return generator.cancel(id);
    },
  };
  const { db, statements } = serverOf(usageTables());
  const deps = depsOf(db, spy);
  await cancelJob(deps, jobOf({ requestId: 'req-1' }), signal());
  await cancelJob(deps, jobOf({ requestId: null }), signal());
  assert.deepEqual(calls, ['req-1']);
  assert.equal(statements.length, 0);
});

it('MEX-46: a delivered image is read with its type; no delivered job, an absent object or a digest that differs is not_found', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const delivered = (over: Record<string, unknown> = {}) =>
    rowOf(modelImageJob, {
      id: JOB,
      state: 'delivered',
      content_type: 'image/png',
      byte_size: 3,
      image_sha256: digest,
      ...over,
    });
  const read = async (row: Record<string, unknown> | undefined, put = true) => {
    const { db } = serverOf({ model_image_job: row ? [row] : [] });
    const deps = depsOf(db, undefined);
    if (put) {
      await deps.storage.putIfAbsent(KEY, bytes, 'image/png');
    }
    const log = console.error;
    console.error = () => undefined;
    try {
      return await readJobImage(db, deps.storage, JOB);
    } finally {
      console.error = log;
    }
  };
  assert.deepEqual(await read(delivered()), {
    bytes,
    contentType: 'image/png',
  });
  assert.equal(await read(undefined), 'not_found');
  assert.equal(await read(delivered({ state: 'pending' })), 'not_found');
  assert.equal(await read(delivered(), false), 'not_found');
  assert.equal(
    await read(delivered({ image_sha256: '0'.repeat(64) })),
    'not_found',
  );
});
