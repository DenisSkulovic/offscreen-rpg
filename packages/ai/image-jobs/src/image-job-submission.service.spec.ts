// Specification: a job is ordered (authorized under the consumer's lock and submitted at most once
// after a fresh check) and then waited for; whatever is not provably unsent costs its quote (IMJ-5,
// IMJ-10 to IMJ-29), with the database scripted, Usage faked and the package's own services real.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { ImageGenerator } from '@offscreen/images';
import { modelImageJob } from './db/tables/index.js';
import {
  ATTEMPT,
  AT_QUOTE,
  JOB,
  NOW,
  OPERATION,
  RECORDED,
  SUBJECT,
  attemptState,
  consumerOf,
  delegatingTo,
  depsOf,
  failedWrite,
  found,
  generatorWith,
  jobOf,
  jobUsage,
  reportsOf,
  requestIdOf,
  rowOf,
  serverOf,
  signal,
  writes,
  written,
  type ConsumerOptions,
  type JobDeps,
} from '../test/fixtures/image-job.js';
import { setOf } from '../test/fixtures/statements.js';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobTransactionService } from './image-job-transaction.service.js';
import type { ImageJobRow } from './image-job.types.js';
import { ImageJobSubmissionService } from './image-job-submission.service.js';

function submissionOf(deps: JobDeps) {
  const jobs = new ImageJobRepository(deps.db, deps.clock);
  const transactions = new ImageJobTransactionService(
    deps.db,
    deps.usage,
    deps.consumer,
    jobs,
  );
  return new ImageJobSubmissionService(
    transactions,
    jobs,
    deps.generators,
    deps.clock,
  );
}

interface Options extends ConsumerOptions {
  row?: Partial<ImageJobRow>;
  script?: Parameters<typeof generatorWith>[0];
  tables?: Parameters<typeof serverOf>[0];
  usage?: ReturnType<typeof jobUsage>;
  now?: Date;
  generator?: (base: ImageGenerator) => ImageGenerator | undefined;
  extra?: Parameters<typeof serverOf>[1];
}

const ENDED = { kind: 'ended' } as const;
const SENT = { kind: 'sent' } as const;

const order = (deps: JobDeps) => submissionOf(deps).order(JOB, signal());

/** One order against one state of Usage and the consumer; the sends it made are counted. */
async function step(options: Options = {}) {
  const base = generatorWith(options.script);
  const sent = { count: 0 };
  const counting = delegatingTo(base, {
    submit: (job, submitOptions) => {
      sent.count += 1;
      return base.submit(job, submitOptions);
    },
  });
  const generator = options.generator ? options.generator(counting) : counting;
  const { db, statements } = serverOf(options.tables ?? RECORDED, [
    ...(options.extra ?? []),
    // A case that states its own reads in `extra` leaves this one unasked.
    { ...found(jobOf(options.row)), optional: true },
  ]);
  const deps = {
    ...depsOf(db, generator, options),
    clock: () => options.now ?? NOW,
  };
  const next = await order(deps);
  const failed = failedWrite(statements);
  return {
    next,
    statements,
    calls: deps.calls,
    sent: sent.count,
    failure: setOf(failed).failure,
    failed,
    attempt: attemptState(deps.funded),
    released: deps.funded.inputsOf('releaseAttempt'),
    reports: reportsOf(deps.funded),
  };
}

const submissionsSet = (
  statements: Parameters<typeof writes>[0],
  value: string,
) =>
  writes(statements, 'update', 'model_image_job').filter(
    (s) => s.values[0] === value,
  );
it('IMJ-13, IMJ-15: a job that is not pending is over, and one already accepted is only waited for', async () => {
  for (const [row, expected] of [
    [jobOf({ state: 'failed' }), ENDED],
    [jobOf({ submission: 'accepted', requestId: 'req-1' }), SENT],
  ] as const) {
    const { db, statements } = serverOf(RECORDED, [found(row)]);
    const deps = depsOf(db, generatorWith());
    assert.deepEqual(await order(deps), expected);
    assert.deepEqual(written(statements), []);
    assert.deepEqual(deps.funded.calls, []);
  }
});

it('IMJ-14: a subject that stopped or is gone is refused at the authorization: the attempt is released unsent and nothing is spent', async () => {
  for (const [answer, reason] of [
    ['stop', 'stopped'],
    ['gone', 'gone'],
  ] as const) {
    const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
    const deps = depsOf(db, generatorWith(), {
      admit: [answer],
      usage: jobUsage({ state: 'reserved' }),
    });
    assert.deepEqual(await order(deps), ENDED);
    assert.equal(setOf(failedWrite(statements)).failure, reason);
    assert.equal(deps.funded.inputsOf('releaseAttempt').length, 1);
    assert.deepEqual(deps.funded.inputsOf('authorizeAttempt'), []);
  }
});

/** The order of a job while its payer's spending is frozen or not. */
async function orderFrozen(frozen: boolean, stage: 'opened' | 'reserved') {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const usage = jobUsage(stage === 'opened' ? 'none' : { state: 'reserved' });
  usage.setFrozen(frozen);
  const generator = generatorWith();
  let sent = 0;
  const deps = depsOf(
    db,
    delegatingTo(generator, {
      submit: (...args) => {
        sent += 1;
        return generator.submit(...args);
      },
    }),
    { usage },
  );
  const next = await order(deps);
  return {
    next,
    failure: setOf(failedWrite(statements)).failure,
    attempt: attemptState(usage),
    sent,
  };
}

it('IMJ-11: a job frozen before its reservation ends with nothing reserved or sent', async () => {
  assert.deepEqual(await orderFrozen(true, 'opened'), {
    next: ENDED,
    failure: 'not_reserved',
    attempt: undefined,
    sent: 0,
  });
  const unfrozen = await orderFrozen(false, 'opened');
  assert.deepEqual([unfrozen.next, unfrozen.sent], [SENT, 1]);
});

it('IMJ-13: a job frozen between its reservation and its authorization is released unsent', async () => {
  assert.deepEqual(await orderFrozen(true, 'reserved'), {
    next: ENDED,
    failure: 'not_authorized',
    attempt: 'released',
    sent: 0,
  });
  const unfrozen = await orderFrozen(false, 'reserved');
  assert.deepEqual([unfrozen.next, unfrozen.sent], [SENT, 1]);
});

// The other run authorizes while this one reserves (read 2), or while this one authorizes (read 3).
it.each([2, 3])(
  'IMJ-13, IMJ-19: a job whose attempt another run authorized before read %i is not refused, released or charged',
  async (authorizedAt) => {
    const usage = jobUsage({ state: 'reserved' });
    const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
    const deps = depsOf(db, generatorWith(), { usage });
    const reports = deps.usage.reports;
    const authorized = jobUsage().services.reports;
    let reads = 0;
    const findOperation: typeof reports.findOperation = (...args) => {
      reads += 1;
      return (reads < authorizedAt ? reports : authorized).findOperation(
        ...args,
      );
    };
    if (authorizedAt === 3) {
      usage.answer('authorizeAttempt', { kind: 'not_reserved' });
    }

    const answer = await order({
      ...deps,
      usage: { ...deps.usage, reports: { ...reports, findOperation } },
    });

    assert.deepEqual(answer, SENT);
    assert.deepEqual(usage.inputsOf('releaseAttempt'), []);
    assert.deepEqual(reportsOf(usage), []);
    assert.equal(failedWrite(statements), undefined);
  },
);

it('IMJ-10, IMJ-13: a job authorized by a run whose answer was lost is sent: nothing is reserved or authorized again, and it is not failed', async () => {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const deps = depsOf(db, generatorWith());
  assert.deepEqual(await order(deps), SENT);
  assert.deepEqual(deps.funded.inputsOf('reserveAttempt'), []);
  assert.deepEqual(deps.funded.inputsOf('authorizeAttempt'), []);
  assert.deepEqual(reportsOf(deps.funded), []);
  assert.equal(failedWrite(statements), undefined);
});

it('IMJ-19: a job authorized by an earlier run whose route has no generator now is released unsent', async () => {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const deps = depsOf(db, undefined);
  assert.deepEqual(await order(deps), ENDED);
  assert.equal(setOf(failedWrite(statements)).failure, 'no_generator');
  assert.equal(attemptState(deps.funded), 'released');
});

/** The job's row as another run leaves it after this run's first read of it. */
const movedOn = (row: Partial<ImageJobRow>) => [
  { ...found(jobOf()), times: 1 },
  found(jobOf(row)),
];

it('IMJ-19: a job another run marked as being sent is never released, whatever a later run finds against it', async () => {
  for (const options of [
    { admit: ['stop'] },
    { admit: ['gone'] },
    { prompt: undefined },
    { generator: () => undefined },
    { now: new Date(NOW.getTime() + 9 * 60_000) },
  ] as const) {
    const run = await step({
      ...options,
      extra: movedOn({ submission: 'sending' }),
    });
    assert.equal(run.sent, 0);
    assert.deepEqual(run.released, []);
    assert.equal(run.failure, 'submission_unknown');
    assert.deepEqual(run.reports, [AT_QUOTE]);
    assert.equal(run.attempt, 'settled');
  }
});

it('IMJ-15, IMJ-19: a job another run got accepted while this one was refused its money is waited for', async () => {
  const usage = jobUsage({ state: undefined });
  const { db, statements } = serverOf(
    RECORDED,
    movedOn({ submission: 'accepted', requestId: 'request-1' }),
  );
  assert.deepEqual(await order(depsOf(db, undefined, { usage })), SENT);
  assert.equal(failedWrite(statements), undefined);
});

it('IMJ-19, IMJ-15: a job another run got accepted meanwhile is waited for, and one it ended is left alone', async () => {
  for (const [row, expected] of [
    [{ submission: 'accepted', requestId: 'req-1' }, SENT],
    [{ state: 'failed' }, ENDED],
  ] as const) {
    const run = await step({ admit: ['stop'], extra: movedOn(row) });
    assert.deepEqual(run.next, expected);
    assert.equal(run.sent, 0);
    assert.deepEqual([run.released, run.reports], [[], []]);
    assert.equal(run.failure, undefined);
  }
});

it('IMJ-19, IMJ-46: a job of unknown outcome fails at its quote, keeping its request id, and a gone subject is finished with nothing but its disposal is queued', async () => {
  const { db, statements } = serverOf(RECORDED, [
    found(jobOf({ submission: 'sending', requestId: 'req-1' })),
  ]);
  const deps = depsOf(db, generatorWith(), { admit: ['gone'] });
  assert.deepEqual(await order(deps), ENDED);
  assert.deepEqual(reportsOf(deps.funded), [AT_QUOTE]);
  assert.equal(setOf(failedWrite(statements)).failure, 'submission_unknown');
  assert.deepEqual(deps.calls.outcomes, []);
  assert.equal(deps.calls.notified.length, 0);
  const queued = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  )[0];
  assert.equal(queued?.values[0], JOB);
  // The number the queued deletion will ask for stays with the job.
  assert.equal(setOf(failedWrite(statements)).request_id, 'req-1');
  assert.ok(!queued.text.includes('request_id'));
});

it('IMJ-15, IMJ-16, IMJ-17: the job is sent once after the transition to sending is committed, and its request id is recorded at once', async () => {
  const { next, statements, sent, reports } = await step();
  assert.equal(sent, 1);
  assert.deepEqual(next, SENT);
  assert.equal(submissionsSet(statements, 'sending').length, 1);
  const accepted = submissionsSet(statements, 'accepted')[0];
  assert.match(String(accepted?.values[1]), /^scripted-/u);
  assert.deepEqual(reports, []);
  const sendingAt = statements.findIndex((s) => s.values[0] === 'sending');
  const acceptedAt = statements.findIndex((s) => s.values[0] === 'accepted');
  assert.ok(sendingAt >= 0 && sendingAt < acceptedAt);
});

it('IMJ-24, IMJ-25: a job that is not done answers that it is not ready, with the pause of its generator', async () => {
  const slow = generatorWith({ delayMs: 10_000 }, () => NOW.getTime());
  const row = jobOf({
    requestId: await requestIdOf(slow),
    submission: 'accepted',
  });
  for (const [supplier, pollMs] of [
    ['scripted', 250],
    ['fal', 5_000],
  ] as const) {
    const { db } = serverOf(RECORDED, [found(row)]);
    const deps = depsOf(db, { ...delegatingTo(slow, {}), supplier });
    assert.deepEqual(await submissionOf(deps).wait(JOB, signal()), {
      kind: 'waiting',
      pollMs,
    });
  }
});

it('IMJ-15: a restarted job never submits a second job: an accepted job is only polled', async () => {
  const { next, sent, statements } = await step({
    row: { submission: 'accepted', requestId: 'req-1' },
  });
  assert.deepEqual(next, SENT);
  assert.equal(sent, 0);
  assert.equal(writes(statements, 'update', 'model_image_job').length, 0);
});

it('IMJ-19: a submission already begun or unknown is never sent again: the job costs its quote and fails', async () => {
  for (const submission of ['sending', 'unknown'] as const) {
    const { next, sent, failure, attempt, reports } = await step({
      row: { submission },
    });
    assert.equal(sent, 0);
    assert.deepEqual(next, ENDED);
    assert.equal(failure, 'submission_unknown');
    assert.deepEqual(reports, [AT_QUOTE]);
    assert.equal(attempt, 'settled');
  }
});

it('IMJ-19: a transition that moves no row sends nothing', async () => {
  const { sent, failure } = await step({
    tables: {},
  });
  assert.equal(sent, 0);
  assert.equal(failure, 'submission_unknown');
});

it('IMJ-19, IMJ-17, IMJ-85: a submission with an unknown outcome costs its quote and fails, recording the request id when it is known', async () => {
  const lost = await step({ script: { submit: 'lost' } });
  assert.equal(lost.sent, 1);
  assert.equal(lost.failure, 'submission_unknown');
  assert.equal(setOf(lost.failed).submission, 'unknown');
  assert.deepEqual(lost.reports, [AT_QUOTE]);
  assert.equal(lost.attempt, 'settled');

  const withId = await step({ script: { submit: 'lost_with_id' } });
  assert.match(String(setOf(withId.failed).request_id), /^scripted-/u);
  assert.deepEqual(withId.reports, [AT_QUOTE]);
});

it('IMJ-20: a job proven unsent is released and fails', async () => {
  const { next, failure, failed, released, reports } = await step({
    generator: (g) =>
      delegatingTo(g, {
        submit: () => Promise.resolve({ kind: 'not_sent', reason: 'aborted' }),
      }),
  });
  assert.deepEqual(next, ENDED);
  assert.equal(failure, 'not_sent');
  assert.equal(setOf(failed).submission, 'not_sent');
  assert.deepEqual(released, [
    {
      attemptId: ATTEMPT,
      execution: 'image-job/00000000-0000-4000-8000-000000000002',
      notSent: true,
    },
  ]);
  assert.deepEqual(reports, []);
});

it('IMJ-21, IMJ-20, IMJ-23: a route with no generator, no prompt or a different quote releases the attempt unsent', async () => {
  const noGenerator = await step({ generator: () => undefined });
  assert.equal(noGenerator.failure, 'no_generator');
  const noPrompt = await step({ prompt: undefined });
  assert.equal(noPrompt.failure, 'prompt_unavailable');
  const refused = await step({
    generator: (g) =>
      delegatingTo(g, {
        prepare: () => {
          throw new Error('refused');
        },
      }),
  });
  assert.equal(refused.failure, 'prompt_unavailable');
  const quoted = await step({
    usage: jobUsage({ amountMicrousd: 1n }),
  });
  assert.equal(quoted.failure, 'prompt_unavailable');
  for (const unsent of [noGenerator, noPrompt, refused, quoted]) {
    assert.equal(unsent.sent, 0);
    assert.equal(unsent.attempt, 'released');
  }
});

it('IMJ-16: a subject that stopped or is gone is refused at the gate and nothing is sent', async () => {
  const stopped = await step({ admit: ['stop'] });
  const gone = await step({ admit: ['gone'] });
  assert.deepEqual([stopped.failure, gone.failure], ['stopped', 'gone']);
  for (const refused of [stopped, gone]) {
    assert.equal(refused.sent, 0);
    assert.equal(setOf(refused.failed).submission, 'not_sent');
    assert.equal(refused.attempt, 'released');
  }
});

it('IMJ-88: a job is not sent with less than the send margin left: the attempt is released as not sent and the job fails as deadline', async () => {
  const late = await step({ now: new Date(NOW.getTime() + 8 * 60_000 + 1) });
  assert.equal(late.sent, 0);
  assert.equal(late.failure, 'deadline');
  assert.equal(late.attempt, 'released');
  const inTime = await step({ now: new Date(NOW.getTime() + 8 * 60_000) });
  assert.equal(inTime.sent, 1);
});

it('IMJ-15: a job that is no longer pending ends without writing', async () => {
  const { next, statements, sent } = await step({
    row: { state: 'delivered' },
  });
  assert.deepEqual(next, ENDED);
  assert.equal(sent, 0);
  assert.deepEqual(written(statements), []);
});

it('IMJ-7, IMJ-8: every job transaction takes the finance lock, then the consumer lock, then asks admit', async () => {
  const { calls } = await step();
  assert.deepEqual(calls.log.slice(0, 2), ['lock', 'admit']);
});

it('IMJ-10, IMJ-14: a job reserves its quote, then is not authorized when the consumer stopped', async () => {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const deps = depsOf(db, generatorWith(), {
    admit: ['stop'],
    usage: jobUsage('none'),
  });
  assert.deepEqual(await order(deps), ENDED);
  assert.equal(setOf(failedWrite(statements)).failure, 'stopped');
  assert.equal(
    deps.funded.inputsOf('reserveAttempt')[0]?.amountMicrousd,
    40_000n,
  );
  assert.equal(attemptState(deps.funded), 'released');
});

it('IMJ-10: a route with no generator fails the job with nothing reserved', async () => {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const deps = depsOf(db, undefined, { usage: jobUsage('none') });
  assert.deepEqual(await order(deps), ENDED);
  assert.equal(attemptState(deps.funded), undefined);
  assert.equal(setOf(failedWrite(statements)).failure, 'no_generator');
});

it('IMJ-19: a job whose attempt is neither reserved nor authorized is not provably unsent: it is not sent and it fails', async () => {
  const { sent, failure, released } = await step({
    usage: jobUsage({ state: 'settled' }),
  });
  assert.equal(sent, 0);
  assert.equal(failure, 'no_attempt');
  assert.deepEqual(released, []);
});

it('IMJ-18: a job that ended while it was sent records its request id and queues the provider job for disposal', async () => {
  const { statements, sent } = await step({
    // The job is no longer pending, so recording the acceptance moves no row.
    extra: [
      {
        statement: 'update "model_image_job" set "submission"',
        values: ['accepted', 'pending'],
      },
    ],
  });
  assert.equal(sent, 1);
  const recorded = statements.find(
    (s) =>
      s.text.startsWith('update "model_image_job" set "request_id"') &&
      s.text.includes('"request_id" is null'),
  );
  assert.match(String(recorded?.values[0]), /^scripted-/u);
  const queued = writes(statements, 'insert into', 'model_image_job_disposal');
  assert.equal(queued.length, 1);
  assert.equal(queued[0]?.values[0], JOB);
  assert.ok(!queued[0].text.includes('request_id'));
});

/** One `wait` of a job whose record is this, or that has none. */
async function waited(
  deps: JobDeps,
  row: ImageJobRow | undefined,
  abort: AbortSignal,
) {
  const server = serverOf(RECORDED, row ? [found(row)] : []);
  const db = row ? server.db : serverOf({}).db;
  const answer = await submissionOf({ ...deps, db }).wait(JOB, abort);
  return { kind: answer.kind };
}

it('IMJ-26, IMJ-27, IMJ-29: a wait is lost without a request id or generator, a timeout past the deadline, and not ready or completed otherwise', async () => {
  const generator = generatorWith({ delayMs: 10_000 }, () => NOW.getTime());
  const requestId = await requestIdOf(generator);
  const live = jobOf({ requestId, submission: 'accepted' });
  const at = (
    clock: () => Date,
    row: ReturnType<typeof jobOf> | undefined,
    withGenerator: typeof generator | undefined,
  ) => {
    const { db } = serverOf(RECORDED);
    return waited({ ...depsOf(db, withGenerator), clock }, row, signal());
  };
  assert.deepEqual(await at(() => NOW, live, generator), { kind: 'waiting' });
  assert.deepEqual(
    await at(() => new Date(NOW.getTime() + 600_000), live, generator),
    { kind: 'timeout' },
  );
  for (const row of [
    jobOf({ requestId: null }),
    jobOf({ requestId, state: 'failed' }),
    undefined,
  ]) {
    assert.deepEqual(await at(() => NOW, row, generator), { kind: 'lost' });
  }
  assert.deepEqual(await at(() => NOW, live, undefined), { kind: 'lost' });
  const late = generatorWith({ delayMs: 10_000 }, () => NOW.getTime() + 20_000);
  const { db } = serverOf(RECORDED);
  assert.deepEqual(
    await waited(depsOf(db, late), jobOf({ requestId }), signal()),
    { kind: 'completed' },
  );
});

it('IMJ-32: a failed provider job carries its charge evidence to the finish', async () => {
  const failing = generatorWith({ result: 'failure' });
  const { db } = serverOf(RECORDED, [
    found(
      jobOf({ requestId: await requestIdOf(failing), submission: 'accepted' }),
    ),
  ]);
  const status = await submissionOf(depsOf(db, failing)).wait(JOB, signal());
  assert.equal(status.kind, 'failed');
  assert.ok('charge' in status);
});

it('IMJ-27: a wait past the deadline asks the supplier nothing and answers timeout', async () => {
  const { db } = serverOf({
    model_image_job: [
      rowOf(modelImageJob, {
        id: JOB,
        state: 'pending',
        submission: 'accepted',
        request_id: 'req-1',
        route: 'scripted',
        deadline: NOW.toISOString(),
      }),
    ],
  });
  const silent = delegatingTo(generatorWith(), {
    status: () => Promise.reject(new Error('asked')),
  });
  assert.deepEqual(await submissionOf(depsOf(db, silent)).wait(JOB, signal()), {
    kind: 'timeout',
  });
});

it('IMJ-5, IMJ-70: the steps of a job that does not exist end, read as lost and send nothing', async () => {
  const { db, statements } = serverOf({});
  const submission = submissionOf(depsOf(db, generatorWith()));
  assert.deepEqual(await submission.order(JOB, signal()), ENDED);
  assert.deepEqual(await submission.wait(JOB, signal()), { kind: 'lost' });
  assert.equal(writes(statements, 'update', 'model_image_job').length, 0);
});

it('IMJ-5: a composition without a generator map fails at composition', () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  assert.throws(
    () =>
      Reflect.apply(submissionOf, undefined, [{ ...deps, generators: null }]),
    /no generator map/u,
  );
});

it('IMJ-15, IMJ-69: the send gets a permit and the caller’s signal, and a wait asks for the job’s request with it', async () => {
  const base = generatorWith();
  const given: unknown[] = [];
  const spy = delegatingTo(base, {
    submit: (job, options) => {
      given.push([options.permit('body'), options.signal]);
      return base.submit(job, options);
    },
    status: (requestId, options) => {
      given.push([requestId, options?.signal]);
      return Promise.resolve({ kind: 'running' });
    },
  });
  const abort = signal();
  const sending = serverOf(RECORDED, [found(jobOf())]);
  await submissionOf(depsOf(sending.db, spy)).order(JOB, abort);
  const reading = serverOf(RECORDED, [
    found(jobOf({ requestId: 'req-1', submission: 'accepted' })),
  ]);
  await submissionOf(depsOf(reading.db, spy)).wait(JOB, abort);
  assert.deepEqual(given, [
    [true, abort],
    ['req-1', abort],
  ]);
});

/** An order with this `prompt` hook, noting whether a transaction is open when it is asked. */
function asked(
  prompt: () => Promise<string | undefined>,
  options: { now?: Date } = {},
) {
  const { db, statements } = serverOf(RECORDED, [found(jobOf())]);
  const usage = jobUsage();
  let open = 0;
  const seen: { args: unknown[]; open: number }[] = [];
  const sent: string[] = [];
  const base = generatorWith();
  const deps = depsOf(
    db,
    delegatingTo(base, {
      prepare: (request) => {
        sent.push(request.prompt);
        return base.prepare(request);
      },
    }),
    {
      usage,
      consumer: {
        ...consumerOf().consumer,
        prompt: (...args: unknown[]) => {
          seen.push({ args, open });
          return prompt();
        },
      },
    },
  );
  const real = deps.usage.finance;
  const finance: typeof real = {
    financeTransaction: async (...args) => {
      open += 1;
      try {
        return await real.financeTransaction(...args);
      } finally {
        open -= 1;
      }
    },
  };
  const submission = submissionOf({
    ...deps,
    clock: () => options.now ?? NOW,
    usage: { ...deps.usage, finance },
  });
  const abort = signal();
  const run = () => submission.order(JOB, abort);
  return { run, abort, seen, sent, statements, usage };
}

it('IMJ-21, IMJ-94: the prompt is asked outside any transaction, with the operation, the execution and the latest send time, and its words are sent', async () => {
  const gate = asked(() => Promise.resolve('the words'));
  assert.deepEqual(await gate.run(), SENT);
  assert.deepEqual(gate.seen, [
    {
      args: [
        SUBJECT,
        {
          operationId: OPERATION,
          execution: `image-job/${JOB}`,
          deadline: new Date(NOW.getTime() + 8 * 60_000),
        },
        gate.abort,
      ],
      open: 0,
    },
  ]);
  assert.deepEqual(gate.sent, ['the words']);
});

it('IMJ-96: a prompt that throws fails the submission: nothing is sent, the job stays pending and its attempts are as they were', async () => {
  const gate = asked(() => Promise.reject(new Error('held')));
  await assert.rejects(gate.run(), /held/u);
  assert.deepEqual(gate.sent, []);
  assert.deepEqual(writes(gate.statements, 'update', 'model_image_job'), []);
  assert.equal(attemptState(gate.usage), 'authorized');
});

it('IMJ-95: after the latest send time the prompt is not asked and the job ends as deadline', async () => {
  const late = asked(() => Promise.reject(new Error('asked')), {
    now: new Date(NOW.getTime() + 8 * 60_000 + 1),
  });
  assert.deepEqual(await late.run(), ENDED);
  assert.deepEqual(late.seen, []);
  assert.equal(setOf(failedWrite(late.statements)).failure, 'deadline');
  assert.equal(attemptState(late.usage), 'released');
});

const LARGE = { requestedWidth: 1024, requestedHeight: 1024 };

/** A job's usage holding the quote of two megapixels. */
const largeUsage = (over: Parameters<typeof jobUsage>[0] = {}) =>
  jobUsage(over, [], 80_000n);

it('IMJ-98: the reserved quote is that of the size the job keeps', async () => {
  const { db } = serverOf(RECORDED, [found(jobOf(LARGE))]);
  const usage = largeUsage('none');
  const deps = depsOf(db, generatorWith(), { usage });
  assert.deepEqual(await order(deps), SENT);
  assert.deepEqual(
    usage.operation(OPERATION)?.attempts.map((a) => a.amountMicrousd),
    [80_000n],
  );
});

it('IMJ-98: the order that is sent has the size the job keeps', async () => {
  const sizes: unknown[] = [];
  const run = await step({
    row: LARGE,
    usage: largeUsage(),
    generator: (g) =>
      delegatingTo(g, {
        prepare: (request) => {
          sizes.push([request.width, request.height]);
          return g.prepare(request);
        },
      }),
  });
  assert.equal(run.sent, 1);
  assert.deepEqual(sizes, [[1024, 1024]]);
});
