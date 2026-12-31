// Specification: the finish of a job cancels one past its deadline, settles its cost, then stores
// and delivers the image or fails the job (IMJ-5, IMJ-30 to IMJ-44, IMJ-100), with the
// database scripted, Usage faked and the package's own services real.
import assert from 'node:assert/strict';
import { it, onTestFinished } from 'vitest';
import {
  ATTEMPT,
  AT_QUOTE,
  JOB,
  NOW,
  RECORDED,
  SUBJECT,
  attemptState,
  closedAs,
  type consumerOf,
  delegatingTo,
  depsOf,
  failedWrite,
  found,
  generatorWith,
  jobOf,
  jobUsage,
  listing,
  reportsOf,
  requestIdOf,
  serverOf,
  signal,
  storedJob,
  writes,
  written,
  type ConsumerOptions,
  type JobDeps,
} from '../test/fixtures/image-job.js';
import { captureLog, refusal, setOf } from '../test/fixtures/statements.js';
import type { ImageGenerator } from '@offscreen/images';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobTransactionService } from './image-job-transaction.service.js';
import type { ImageJobEnd } from './image-job.types.js';
import { StoredImageService } from './stored-image.service.js';
import { ImageJobCompletionService } from './image-job-completion.service.js';

function completionOf(deps: JobDeps) {
  const jobs = new ImageJobRepository(deps.db, deps.clock);
  const transactions = new ImageJobTransactionService(
    deps.db,
    deps.usage,
    deps.consumer,
    jobs,
  );
  return new ImageJobCompletionService(
    transactions,
    jobs,
    deps.generators,
    new StoredImageService(jobs, deps.generators, deps.storage),
    deps.clock,
  );
}

const KEY = `image-jobs/${JOB}`;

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
  await completionOf(deps).finish(JOB, end, signal());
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

it('IMJ-32, IMJ-41, IMJ-44, IMJ-42: a completed job settles its cost, stores the image privately and delivers it, and the consumer is told', async () => {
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

it('IMJ-38: an image the provider flagged is charged, never stored or delivered, and the job fails as image_flagged', async () => {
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

it('IMJ-39: a completed job whose image does not validate is charged but not delivered, and fails', async () => {
  const { statements, charge, failure, storage } = await finish(
    { kind: 'completed' },
    { script: { image: 'invalid' } },
  );
  assert.equal(charge?.basis, 'reported');
  assert.match(String(failure), /^image_/u);
  assert.equal(delivered(statements).length, 0);
  await assert.rejects(stored(storage));
});

it('IMJ-33, IMJ-34: a result that expired or is unavailable costs the quote for good and fails', async () => {
  const { statements, charge, usage, failure } = await finish(
    { kind: 'completed' },
    { script: { result: 'expired' } },
  );
  assert.deepEqual(charge, AT_QUOTE);
  assert.equal(failure, 'result_expired');
  assert.equal(delivered(statements).length, 0);
  assert.equal(attemptState(usage), 'settled');
});

it('IMJ-33: a job that ran past its deadline or was lost fails at its quote, and nothing is stored', async () => {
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

it('IMJ-50, IMJ-33: a completed job whose generator is no longer composed fails as no_generator at its quote', async () => {
  const row = jobOf({ requestId: 'req-1', submission: 'accepted' });
  const { db, statements } = serverOf(RECORDED, [found(row)]);
  const deps = depsOf(db, undefined);
  await completionOf(deps).finish(JOB, { kind: 'completed' }, signal());
  assert.equal(setOf(failedWrite(statements)).failure, 'no_generator');
  assert.deepEqual(reportsOf(deps.funded), [AT_QUOTE]);
  assert.equal(closedAs(deps.funded), 'failed');
});

it('IMJ-33: a job without a request id fails as no_job at its quote', async () => {
  const { charge, failure } = await finish(
    { kind: 'completed' },
    { requestId: false },
  );
  assert.equal(failure, 'no_job');
  assert.deepEqual(charge, AT_QUOTE);
});

it('IMJ-32, IMJ-33: a failed job costs what the provider states, zero included, and its quote when it states nothing', async () => {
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

it('IMJ-32, IMJ-37: a stated cost above the quote is booked, warned about and never holds the image back', async () => {
  const log = captureLog('warn');
  onTestFinished(log.restore);
  const { closed, statements } = await finish(
    { kind: 'completed' },
    { usage: jobUsage({ amountMicrousd: 1n }) },
  );
  assert.equal(closed, 'delivered');
  assert.equal(delivered(statements).length, 1);
  const [line] = log.lines();
  assert.ok(line?.includes('overrun') && line.includes(ATTEMPT), line);
});

it('IMJ-35: a stated cost Usage refuses is logged and the job costs its quote, whether it delivers or fails', async () => {
  const log = captureLog('error');
  onTestFinished(log.restore);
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

it('IMJ-36: a job whose report Usage refuses fails and is never delivered', async () => {
  const usage = jobUsage();
  usage.answer('settleAttempt', refusal('attempt_missing'));
  const { failure, statements } = await finish(
    { kind: 'completed' },
    { usage },
  );
  assert.equal(failure, 'not_settled');
  assert.equal(delivered(statements).length, 0);
});

it('IMJ-19: a job with no Usage attempt fails as no_attempt and settles nothing', async () => {
  const { charge, failure } = await finish(
    { kind: 'completed' },
    { usage: jobUsage('none') },
  );
  assert.equal(failure, 'no_attempt');
  assert.equal(charge, undefined);
});

it('IMJ-45: an image is delivered only when delivery is clear in Usage: an operation closed meanwhile delivers nothing', async () => {
  const usage = jobUsage();
  usage.answer('readDeliverability', { kind: 'closed' });
  const { statements, closed, failure, storage } = await finish(
    { kind: 'completed' },
    { usage },
  );
  assert.equal(failure, 'delivery_blocked');
  assert.equal(delivered(statements).length, 0);
  assert.equal(closed, 'failed');
  assert.ok((await stored(storage)).byteLength > 0);
});

it('IMJ-41, IMJ-46: a job finishing after the subject is gone stores nothing, delivers nothing and tells the consumer nothing', async () => {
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

it('IMJ-43: an object already stored under the key must be the same bytes: different bytes fail, the same bytes are delivered', async () => {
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

it('IMJ-62: a job that stores its image after its disposal was queued re-arms the queue entry', async () => {
  const { statements } = await finish({ kind: 'completed' });
  const rearm = writes(statements, 'update', 'model_image_job_disposal');
  assert.equal(rearm.length, 1);
  assert.deepEqual([rearm[0]?.values[0], rearm[0]?.values[1]], [null, JOB]);
});

it('IMJ-57, IMJ-46: a job that is gone after it stored its image queues its job id, with no subject, and the next drain can reach the object', async () => {
  const { statements, storage } = await finish(
    { kind: 'completed' },
    { admit: ['continue', 'gone'] },
  );
  const [queued] = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  );
  assert.equal(queued?.values[0], JOB);
  assert.ok(!queued.text.includes('subject'));
  assert.ok(!queued.text.includes('request_id'));
  assert.ok((await stored(storage)).byteLength > 0);
});

it('IMJ-30: the finish of a job past its deadline cancels it at the supplier, once a try, and one with no request id sends nothing', async () => {
  const generator = generatorWith();
  const calls: string[] = [];
  const spy = delegatingTo(generator, {
    cancel: (id: string) => {
      calls.push(id);
      return generator.cancel(id);
    },
  });
  for (const requestId of ['req-1', null]) {
    const { db } = serverOf(RECORDED, [found(jobOf({ requestId }))]);
    await completionOf(depsOf(db, spy)).finish(
      JOB,
      { kind: 'timeout' },
      signal(),
    );
  }
  assert.deepEqual(calls, ['req-1']);
});

/** The database holding one accepted job. */
const accepted = (requestId: string) =>
  serverOf({
    model_image_job: [storedJob(jobOf({ requestId, submission: 'accepted' }))],
  }).db;

const complete = (deps: JobDeps) =>
  completionOf(deps).finish(JOB, { kind: 'completed' }, signal());

/** Finishes a completed job whose consumer answers `admit` as given. */
async function end(admit: Parameters<typeof consumerOf>[0]) {
  const generator = generatorWith();
  const db = accepted(await requestIdOf(generator));
  const deps = depsOf(db, generator, admit);
  await complete(deps);
  return { closed: closedAs(deps.funded), calls: deps.calls };
}

it('IMJ-44: a delivered image closes the operation delivered, calls finish(delivered) and then tells the consumer after the commit', async () => {
  const { closed, calls } = await end({});
  assert.equal(closed, 'delivered');
  assert.deepEqual(calls.outcomes, [{ kind: 'delivered' }]);
  assert.equal(calls.notified.length, 1);
});

it('IMJ-45: a subject that stopped is closed failed and finished as failed, never delivered', async () => {
  const { closed, calls } = await end({ admit: ['continue', 'stop'] });
  assert.equal(closed, 'failed');
  assert.deepEqual(calls.outcomes, [{ kind: 'failed', reason: 'stopped' }]);
});

it('IMJ-46: a subject that is gone is closed failed and finished with nothing', async () => {
  const { closed, calls } = await end({ admit: ['continue', 'gone'] });
  assert.equal(closed, 'failed');
  assert.deepEqual(calls.outcomes, []);
  assert.deepEqual(calls.notified, []);
});

it('IMJ-45: a delivery that is not clear is closed failed and finished as failed, never delivered', async () => {
  const generator = generatorWith();
  const db = accepted(await requestIdOf(generator));
  const usage = jobUsage();
  usage.answer('readDeliverability', { kind: 'closed' });
  const deps = depsOf(db, generator, { usage });
  await complete(deps);
  assert.equal(closedAs(deps.funded), 'failed');
  assert.deepEqual(deps.calls.outcomes, [
    { kind: 'failed', reason: 'delivery_blocked' },
  ]);
});

it('IMJ-44: a job another run already ended is not delivered again: nothing is closed or told', async () => {
  const generator = generatorWith();
  const row = jobOf({
    requestId: await requestIdOf(generator),
    submission: 'accepted',
  });
  const { db } = serverOf(RECORDED, [
    found(row),
    {
      ...listing('update "model_image_job" set "state"', [JOB, 'pending'], []),
      times: 2,
    },
  ]);
  const deps = depsOf(db, generator);
  await complete(deps);
  assert.equal(closedAs(deps.funded), null);
  assert.deepEqual(deps.calls.outcomes, []);
});

it('IMJ-30, IMJ-28: a job past its deadline is cancelled before it ends as deadline', async () => {
  const seen: string[] = [];
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ requestId: 'req-1', submission: 'accepted' })),
  ]);
  const spy = delegatingTo(generatorWith(), {
    cancel: () => {
      seen.push(`cancel after ${String(written(statements).length)} writes`);
      return Promise.resolve({ kind: 'cancelled' });
    },
  });
  await completionOf(depsOf(db, spy)).finish(
    JOB,
    { kind: 'timeout' },
    signal(),
  );
  assert.deepEqual(seen, ['cancel after 0 writes']);
  assert.equal(setOf(failedWrite(statements)).failure, 'deadline');
});

it('IMJ-5: the finish of a job that does not exist is over and writes nothing', async () => {
  const { db, statements } = serverOf({});
  const completion = completionOf(depsOf(db, generatorWith()));
  assert.deepEqual(await completion.finish(JOB, { kind: 'lost' }, signal()), {
    kind: 'ended',
  });
  assert.equal(writes(statements, 'update', 'model_image_job').length, 0);
});

it('IMJ-31: a cancellation that fails does not fail the finish, unless the caller aborted', async () => {
  const failing = delegatingTo(generatorWith(), {
    cancel: () => Promise.reject(new Error('down')),
  });
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ requestId: 'req-1' })),
  ]);
  const completion = completionOf(depsOf(db, failing));
  await assert.rejects(
    completion.finish(JOB, { kind: 'timeout' }, AbortSignal.abort()),
    /down/u,
  );
  assert.equal(failedWrite(statements), undefined);
  await completion.finish(JOB, { kind: 'timeout' }, signal());
  assert.equal(setOf(failedWrite(statements)).failure, 'deadline');
});

/** Finishes a completed job against a generator with these operations replaced. */
async function finishWith(
  replaced: (base: ImageGenerator) => Partial<ImageGenerator>,
  row: Partial<ReturnType<typeof jobOf>> = {},
) {
  const base = generatorWith();
  const requestId = await requestIdOf(base);
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ requestId, submission: 'accepted', ...row })),
  ]);
  const deps = depsOf(db, delegatingTo(base, replaced(base)));
  const abort = signal();
  const completion = completionOf(deps);
  const answer = await completion.finish(JOB, { kind: 'completed' }, abort);
  return {
    deps,
    abort,
    answer,
    failure: setOf(failedWrite(statements)).failure,
  };
}

const CHARGE = { state: 'exact', costUsd: '0.02', effectId: 'r' } as const;

it('IMJ-33, IMJ-39: a result that is invalid or lastingly refused fails the job by its reason', async () => {
  for (const [result, failure, cost] of [
    [
      { kind: 'invalid', charge: CHARGE },
      'image_invalid',
      { costUsd: '0.02', basis: 'reported', effectId: 'r' },
    ],
    [
      { kind: 'unavailable', reason: 'http_status', lasting: true },
      'result_unavailable',
      AT_QUOTE,
    ],
  ] as const) {
    const run = await finishWith(() => ({
      result: () => Promise.resolve(result),
    }));
    assert.equal(run.failure, failure);
    assert.deepEqual(reportsOf(run.deps.funded), [cost]);
  }
});

const UNANSWERED = { kind: 'unavailable', reason: 'transport' } as const;

it('IMJ-100: a result or an image that does not come is asked for again: nothing fails and the answer is not ready', async () => {
  for (const lost of ['result', 'acquire'] as const) {
    const run = await finishWith(() => ({
      [lost]: () => Promise.resolve(UNANSWERED),
    }));
    assert.deepEqual(run.answer, { kind: 'waiting', pollMs: 250 });
    assert.equal(run.failure, undefined);
    assert.deepEqual(run.deps.calls.outcomes, []);
    // Before the result is read nothing is booked.
    assert.equal(
      attemptState(run.deps.funded),
      lost === 'result' ? 'authorized' : 'settled',
    );
  }
});

it('IMJ-100: after the deadline, or at once after a lasting refusal, a result or an image that does not come ends the job', async () => {
  const late = { deadline: NOW.toISOString() };
  for (const [lost, answer, row, failure] of [
    ['result', UNANSWERED, late, 'result_unavailable'],
    ['acquire', UNANSWERED, late, 'image_unavailable'],
    [
      'acquire',
      { kind: 'unavailable', reason: 'http_status', lasting: true },
      {},
      'image_unavailable',
    ],
  ] as const) {
    const run = await finishWith(
      () => ({ [lost]: () => Promise.resolve(answer) }),
      row,
    );
    assert.deepEqual(run.answer, { kind: 'ended' });
    assert.equal(run.failure, failure);
    assert.equal(attemptState(run.deps.funded), 'settled');
  }
});

it('IMJ-100, IMJ-32: a finish that runs again after the settlement states the same cost, and it is booked once', async () => {
  const base = generatorWith();
  let downloads = 0;
  const flaky = delegatingTo(base, {
    acquire: (...args) => {
      downloads += 1;
      return downloads === 1
        ? Promise.resolve(UNANSWERED)
        : base.acquire(...args);
    },
  });
  const { db, statements } = serverOf(RECORDED, [
    found(
      jobOf({ requestId: await requestIdOf(base), submission: 'accepted' }),
    ),
  ]);
  const deps = depsOf(db, flaky);
  const completion = completionOf(deps);
  await completion.finish(JOB, { kind: 'completed' }, signal());
  await completion.finish(JOB, { kind: 'completed' }, signal());

  const [first, second] = reportsOf(deps.funded);
  assert.equal(first?.basis, 'reported');
  assert.deepEqual(second, first);
  assert.equal(delivered(statements).length, 1);
  assert.equal(closedAs(deps.funded), 'delivered');
});

it('IMJ-40: an answer the abort cut short fails no job: the finish throws and the job stays pending', async () => {
  for (const cut of ['result', 'acquire'] as const) {
    const base = generatorWith();
    const requestId = await requestIdOf(base);
    const { db, statements } = serverOf(RECORDED, [
      found(jobOf({ requestId, submission: 'accepted' })),
    ]);
    const abort = new AbortController();
    const answer = () => {
      abort.abort();
      return Promise.resolve({
        kind: 'unavailable' as const,
        reason: 'aborted' as const,
      });
    };
    const deps = depsOf(db, delegatingTo(base, { [cut]: answer }));
    await assert.rejects(
      completionOf(deps).finish(JOB, { kind: 'completed' }, abort.signal),
      { name: 'AbortError' },
    );
    assert.equal(setOf(failedWrite(statements)).failure, undefined);
    assert.deepEqual(deps.calls.outcomes, []);
  }
});

it('IMJ-86, IMJ-41: the image is asked for and acquired at 1024 by 768 with the caller’s signal', async () => {
  const given: unknown[] = [];
  const run = await finishWith((base) => ({
    result: (requestId, options) => {
      given.push(options?.signal);
      return base.result(requestId, options);
    },
    acquire: (image, expected, options) => {
      given.push(expected, options?.signal);
      return base.acquire(image, expected, options);
    },
  }));
  assert.deepEqual(given, [run.abort, { width: 1024, height: 768 }, run.abort]);
});

it('IMJ-98: the image that arrives is checked against the size the job keeps', async () => {
  const expected: unknown[] = [];
  await finishWith(
    (base) => ({
      acquire: (image, size, options) => {
        expected.push(size);
        return base.acquire(image, size, options);
      },
    }),
    { requestedWidth: 512, requestedHeight: 768 },
  );
  assert.deepEqual(expected, [{ width: 512, height: 768 }]);
});

it('IMJ-5: a job that is no longer pending is not finished or cancelled', async () => {
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ state: 'delivered', requestId: 'req-1' })),
  ]);
  const deps = depsOf(db, generatorWith());
  await completionOf(deps).finish(JOB, { kind: 'timeout' }, signal());
  assert.deepEqual(written(statements), []);
  assert.deepEqual(deps.funded.calls, []);
});
