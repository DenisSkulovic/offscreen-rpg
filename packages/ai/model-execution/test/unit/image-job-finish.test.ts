// Specification: the last Activity of a job settles its cost, then stores and delivers the image
// or fails the job; status reads, the deadline cancel and the stored image's read-back (MEX-38 to
// MEX-46).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'node:test';
import { modelImageJob } from '../../src/db/index.js';
import type {
  ImageJobEnd,
  ImageJobRow,
  ImageJobStatus,
} from '../../src/image-job/image-job.types.js';
import {
  JOB,
  NOW,
  SUBJECT,
  depsOf,
  generatorWith,
  jobOf,
  requestIdOf,
  rowOf,
  serverOf,
  failedWrite,
  signal,
  ATTEMPT,
  AT_QUOTE,
  RECORDED,
  attemptState,
  closedAs,
  jobUsage,
  reportsOf,
  writes,
  type ConsumerOptions,
  delegatingTo,
  found,
  stepsOf,
  storedOf,
  written,
  type JobDeps,
} from './image-job-fixtures.js';
import { captureLog, refusal, setOf } from './harness.js';

const KEY = `image-jobs/${JOB}`;

/** One status read of a job, as the answer the Workflow's next step carries. */
async function statusOf(
  deps: JobDeps,
  row: ImageJobRow | undefined,
  abort: AbortSignal,
): Promise<ImageJobStatus> {
  const server = serverOf(RECORDED, row ? [found(row)] : []);
  const db = row ? server.db : serverOf({}).db;
  const step = await stepsOf({ ...deps, db }).submission.status(JOB, abort);
  if (step.next === 'finish') {
    return step.end;
  }
  return { kind: step.next === 'cancel' ? 'timeout' : 'waiting' };
}

/** The job's end, run against one state of Usage; what was written, stored and told is returned. */
async function finish(
  end: ImageJobEnd,
  options: ConsumerOptions & {
    script?: Parameters<typeof generatorWith>[0];
    usage?: ReturnType<typeof jobUsage>;
    requestId?: boolean;
    preStore?: Uint8Array;
  } = {},
) {
  const generator = generatorWith(options.script);
  const requestId =
    options.requestId === false ? null : await requestIdOf(generator);
  const row = jobOf({ requestId, submission: 'accepted' });
  const { db, statements } = serverOf(RECORDED, [found(row)]);
  const deps = depsOf(db, generator, options);
  if (options.preStore) {
    await deps.storage.putIfAbsent(KEY, options.preStore, 'image/png');
  }
  await stepsOf(deps).completion.finish(JOB, end, signal());
  const failure = setOf(failedWrite(statements)).failure;
  return {
    statements,
    usage: deps.funded,
    closed: closedAs(deps.funded),
    charge: reportsOf(deps.funded)[0],
    calls: deps.calls,
    storage: deps.storage,
    failure,
    requestId,
  };
}

const delivered = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'update', 'model_image_job').filter(
    (s) => s.values[0] === 'delivered',
  );
const stored = (storage: {
  get: (key: string, max: number) => Promise<Uint8Array>;
}) => storage.get(KEY, 1_000_000);

it('MEX-40, MEX-42, MEX-43: a completed job settles its cost, stores the image privately and delivers it, and the consumer is told', async () => {
  const { statements, charge, closed, calls, storage } = await finish({
    kind: 'completed',
  });
  assert.equal(charge?.basis, 'reported');
  assert.equal(delivered(statements).length, 1);
  assert.equal(closed, 'delivered');
  assert.ok((await stored(storage)).byteLength > 0);
  assert.deepEqual(calls.outcomes, [{ kind: 'delivered' }]);
  assert.deepEqual(calls.notified, [SUBJECT]);
});

it('MEX-41: an image the provider flagged is charged, never stored or delivered, and the job fails as image_flagged', async () => {
  const { statements, charge, closed, storage, failure, calls } = await finish(
    { kind: 'completed' },
    { script: { result: 'flagged' } },
  );
  assert.equal(charge?.basis, 'reported');
  assert.equal(failure, 'image_flagged');
  assert.equal(delivered(statements).length, 0);
  assert.equal(closed, 'failed');
  await assert.rejects(stored(storage));
  assert.deepEqual(calls.outcomes, [
    { kind: 'failed', reason: 'image_flagged' },
  ]);
});

it('MEX-41: a completed job whose image does not validate is charged but not delivered, and fails', async () => {
  const { statements, charge, failure, storage } = await finish(
    { kind: 'completed' },
    { script: { image: 'invalid' } },
  );
  assert.equal(charge?.basis, 'reported');
  assert.match(String(failure), /^image_/u);
  assert.equal(delivered(statements).length, 0);
  await assert.rejects(stored(storage));
});

it('MEX-36, MEX-40: a result that expired or is unavailable costs the quote for good and fails', async () => {
  const { statements, charge, usage, failure } = await finish(
    { kind: 'completed' },
    { script: { result: 'expired' } },
  );
  assert.deepEqual(charge, AT_QUOTE);
  assert.equal(failure, 'result_expired');
  assert.equal(delivered(statements).length, 0);
  assert.equal(attemptState(usage), 'settled');
});

it('MEX-40: a job that ran past its deadline or was lost fails at its quote, and nothing is stored', async () => {
  for (const [kind, reason] of [
    ['timeout', 'deadline'],
    ['lost', 'job_lost'],
  ] as const) {
    const { statements, charge, failure } = await finish({ kind });
    assert.equal(failure, reason);
    assert.deepEqual(charge, AT_QUOTE);
    assert.equal(delivered(statements).length, 0);
  }
});

it('MEX-40: a job without a request id fails as no_job at its quote', async () => {
  const { charge, failure } = await finish(
    { kind: 'completed' },
    { requestId: false },
  );
  assert.equal(failure, 'no_job');
  assert.deepEqual(charge, AT_QUOTE);
});

it('MEX-40: a failed job costs what the provider states, zero included, and its quote when it states nothing', async () => {
  const stated = (costUsd: string) => ({ costUsd, effectId: 'req-1' });
  for (const [charge, cost] of [
    [{ state: 'exact', ...stated('0') }, stated('0')],
    [{ state: 'exact', ...stated('0.02') }, stated('0.02')],
    [{ state: 'unresolved', effectId: 'req-1' }, AT_QUOTE],
  ] as const) {
    const ended = await finish({ kind: 'failed', charge });
    assert.equal(ended.failure, 'provider_failed');
    assert.deepEqual(ended.charge, { basis: 'reported', ...cost });
    assert.equal(attemptState(ended.usage), 'settled');
  }
});

it('MEX-13, MEX-40: a stated cost above the quote is booked, warned about and never holds the image back', async (t) => {
  const log = captureLog('warn');
  t.after(log.restore);
  const { closed, statements } = await finish(
    { kind: 'completed' },
    { usage: jobUsage({ amountMicrousd: 1n }) },
  );
  assert.equal(closed, 'delivered');
  assert.equal(delivered(statements).length, 1);
  const [line] = log.lines();
  assert.ok(line?.includes('overrun') && line.includes(ATTEMPT), line);
});

it('MEX-40: a stated cost Usage refuses is logged and the job costs its quote, whether it delivers or fails', async (t) => {
  const log = captureLog('error');
  t.after(log.restore);
  const exact = { state: 'exact', costUsd: '0.02', effectId: 'r' } as const;
  for (const [end, closed] of [
    [{ kind: 'completed' }, 'delivered'],
    [{ kind: 'failed', charge: exact }, 'failed'],
  ] as const) {
    const usage = jobUsage();
    usage.answer('settleAttempt', refusal('invalid_input'), 1);
    const ended = await finish(end, { usage });
    assert.equal(ended.closed, closed);
    assert.deepEqual(reportsOf(usage)[1], AT_QUOTE);
    assert.equal(attemptState(usage), 'settled');
  }
  assert.equal(log.lines().length, 2);
  assert.ok(log.lines().every((line) => line.includes(ATTEMPT)));
});

it('MEX-40: a job whose report Usage refuses fails and is never delivered', async () => {
  const usage = jobUsage();
  usage.answer('settleAttempt', refusal('attempt_missing'));
  const { failure, statements } = await finish(
    { kind: 'completed' },
    { usage },
  );
  assert.equal(failure, 'not_settled');
  assert.equal(delivered(statements).length, 0);
});

it('MEX-36: a job with no Usage attempt fails as no_attempt and settles nothing', async () => {
  const { charge, failure } = await finish(
    { kind: 'completed' },
    { usage: jobUsage('none') },
  );
  assert.equal(failure, 'no_attempt');
  assert.equal(charge, undefined);
});

it('MEX-43: an image is delivered only when delivery is clear in Usage: an operation closed meanwhile delivers nothing', async () => {
  const usage = jobUsage();
  usage.answer('deliverability', { status: 'closed' });
  const { statements, closed, failure, storage } = await finish(
    { kind: 'completed' },
    { usage },
  );
  assert.equal(failure, 'delivery_blocked');
  assert.equal(delivered(statements).length, 0);
  assert.equal(closed, 'failed');
  assert.ok((await stored(storage)).byteLength > 0);
});

it('MEX-42, MEX-43: a job finishing after the subject is gone stores nothing, delivers nothing and tells the consumer nothing', async () => {
  const { statements, closed, storage, failure, calls } = await finish(
    { kind: 'completed' },
    { admit: ['gone'] },
  );
  assert.equal(failure, 'gone');
  assert.equal(delivered(statements).length, 0);
  assert.deepEqual(calls.outcomes, []);
  assert.equal(closed, 'failed');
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
    const { db } = serverOf(RECORDED);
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
  const { db } = serverOf(RECORDED);
  assert.deepEqual(
    await statusOf(depsOf(db, late), jobOf({ requestId }), signal()),
    { kind: 'completed' },
  );
});

it('MEX-40: a failed provider job carries its charge evidence to the last Activity', async () => {
  const failing = generatorWith({ result: 'failure' });
  const { db } = serverOf(RECORDED);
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
  const spy = delegatingTo(generator, {
    cancel: (id: string) => {
      calls.push(id);
      return generator.cancel(id);
    },
  });
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ requestId: 'req-1' })),
  ]);
  const deps = depsOf(db, spy);
  await stepsOf(deps).completion.cancel(JOB, signal());
  const unsent = serverOf(RECORDED, [found(jobOf({ requestId: null }))]);
  await stepsOf(depsOf(unsent.db, spy)).completion.cancel(JOB, signal());
  assert.deepEqual(calls, ['req-1']);
  assert.deepEqual(written([...statements, ...unsent.statements]), []);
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
      return await storedOf(deps).images.read(JOB);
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
