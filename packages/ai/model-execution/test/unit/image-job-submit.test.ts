// Specification: a job is authorized under the consumer's lock, then submitted at most once after a
// fresh check; whatever is not provably unsent keeps its hold (MEX-33 to MEX-37, MEX-29).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { ImageGenerator } from '@offscreen/images';
import { usageAccount, usageFreezeChange } from '@offscreen/usage/db';
import { authorizeStep } from '../../src/image-job/authorize.js';
import { END, SUBMIT, holdAndFail, untilOf } from '../../src/image-job/job.js';
import { pollMsOf } from '../../src/image-job/policy.js';
import { submitStep } from '../../src/image-job/send.js';
import type { ImageJobRow } from '../../src/image-job/types.js';
import {
  NOW,
  PAYER,
  depsOf,
  generatorWith,
  jobOf,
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

interface Options extends ConsumerOptions {
  row?: Partial<ImageJobRow>;
  script?: Parameters<typeof generatorWith>[0];
  tables?: (tables: Tables) => Tables;
  attempt?: 'reserved' | 'authorized';
  now?: Date;
  generator?: (base: ImageGenerator) => ImageGenerator | undefined;
  extra?: Parameters<typeof serverOf>[1];
}

/** One submission step against one state of Usage and the consumer; the sends it made are counted. */
async function step(options: Options = {}) {
  const base = generatorWith(options.script);
  const sent = { count: 0 };
  const counting: ImageGenerator = {
    ...base,
    submit: (job, submitOptions) => {
      sent.count += 1;
      return base.submit(job, submitOptions);
    },
  };
  const generator = options.generator ? options.generator(counting) : counting;
  const tables = (options.tables ?? ((t) => t))(
    usageTables(options.attempt ?? 'authorized', base),
  );
  const { db, statements } = serverOf(tables, options.extra);
  const deps = {
    ...depsOf(db, generator, options),
    clock: () => options.now ?? NOW,
  };
  const next = await submitStep(deps, jobOf(options.row), signal());
  const failed = failedWrite(statements);
  return {
    next,
    statements,
    calls: deps.calls,
    sent: sent.count,
    failure: setOf(failed).failure,
    failed,
  };
}

const submissionsSet = (
  statements: Parameters<typeof writes>[0],
  value: string,
) =>
  writes(statements, 'update', 'model_image_job').filter(
    (s) => s.values[0] === value,
  );
/** The attempts Usage released one by one; closing the operation also releases what is only reserved. */
const attemptsWritten = (
  statements: Parameters<typeof writes>[0],
  state: string,
) =>
  writes(statements, 'update', 'usage_attempt').filter(
    (s) => s.values[0] === state && s.text.includes('"usage_attempt"."id" ='),
  );
const reports = (statements: Parameters<typeof writes>[0]) =>
  writes(statements, 'insert into', 'usage_settlement');

it('MEX-29: a job runs at most 10 minutes from its record, so a restart never extends it', () => {
  assert.equal(
    untilOf(jobOf({ deadline: '2026-06-01T12:10:00.000Z' })),
    Date.parse('2026-06-01T12:10:00.000Z'),
  );
});

it('MEX-38: a scripted job is polled every 2 seconds, a live one every 5', () => {
  assert.equal(pollMsOf(generatorWith()), 2_000);
  assert.equal(pollMsOf({ ...generatorWith(), supplier: 'fal' }), 5_000);
  assert.equal(pollMsOf(undefined), 5_000);
});

it('MEX-34: a job that is not pending is not authorized, and one past authorization goes straight to its submission', async () => {
  const { db, statements } = serverOf(usageTables());
  const deps = depsOf(db, generatorWith());
  assert.deepEqual(await authorizeStep(deps, jobOf({ state: 'failed' })), END);
  assert.deepEqual(
    await authorizeStep(deps, jobOf({ submission: 'accepted' })),
    SUBMIT,
  );
  assert.equal(statements.length, 0);
});

it('MEX-34: a subject that stopped or is gone is refused at the authorization: the attempt is released unsent and nothing is spent', async () => {
  for (const [answer, reason] of [
    ['stop', 'stopped'],
    ['gone', 'gone'],
  ] as const) {
    const { db, statements } = serverOf(usageTables('reserved'));
    const deps = depsOf(db, generatorWith(), { admit: [answer] });
    assert.deepEqual(await authorizeStep(deps, jobOf()), END);
    assert.equal(setOf(failedWrite(statements)).failure, reason);
    assert.equal(attemptsWritten(statements, 'released').length, 1);
    assert.equal(
      writes(statements, 'update', 'usage_attempt').filter(
        (s) => s.values[0] === 'authorized',
      ).length,
      0,
    );
  }
});

/** The authorization step of a job whose payer has an account, with that account's freeze. */
async function authorizeWith(frozen: boolean, stage: 'opened' | 'reserved') {
  const base = usageTables('reserved');
  const payerOf = (rows: Tables[string] | undefined, values: object) =>
    (rows ?? []).map((row) => ({ ...row, account_id: PAYER, ...values }));
  const opened = stage === 'opened';
  const { db, statements } = serverOf({
    ...base,
    usage_account: [rowOf(usageAccount, { id: PAYER })],
    usage_freeze_change: [rowOf(usageFreezeChange, { version: 1, frozen })],
    usage_operation: payerOf(base.usage_operation, {
      attempt_count: opened ? 0 : 1,
    }),
    usage_attempt: opened ? [] : payerOf(base.usage_attempt, {}),
    usage_allocation: payerOf(
      base.usage_allocation,
      opened ? { reserved_microusd: '0' } : {},
    ),
  });
  const generator = generatorWith();
  let sent = 0;
  const deps = depsOf(db, {
    ...generator,
    submit: (...args) => {
      sent += 1;
      return generator.submit(...args);
    },
  });
  const next = await authorizeStep(deps, jobOf());
  return {
    next,
    failure: setOf(failedWrite(statements)).failure,
    reserved: writes(statements, 'insert into', 'usage_attempt').length,
    released: attemptsWritten(statements, 'released').length,
    authorized: attemptsWritten(statements, 'authorized').length,
    sent,
  };
}

it('MEX-33: a job frozen before its reservation ends with nothing reserved or sent', async () => {
  assert.deepEqual(await authorizeWith(true, 'opened'), {
    next: END,
    failure: 'not_reserved',
    reserved: 0,
    released: 0,
    authorized: 0,
    sent: 0,
  });
  assert.equal((await authorizeWith(false, 'opened')).reserved, 1);
});

it('MEX-34: a job frozen between its reservation and its authorization is released unsent', async () => {
  assert.deepEqual(await authorizeWith(true, 'reserved'), {
    next: END,
    failure: 'not_authorized',
    reserved: 0,
    released: 1,
    authorized: 0,
    sent: 0,
  });
  const unfrozen = await authorizeWith(false, 'reserved');
  assert.deepEqual([unfrozen.next, unfrozen.authorized], [SUBMIT, 1]);
});

it('MEX-36, MEX-43: a held job fails keeping its request id, and a gone subject is finished with nothing but its disposal is queued', async () => {
  const { db, statements } = serverOf(usageTables());
  const deps = depsOf(db, generatorWith(), { admit: ['gone'] });
  const next = await holdAndFail(
    deps,
    jobOf({ submission: 'accepted', requestId: 'req-1' }),
  );
  assert.deepEqual(next, END);
  const settlement = writes(statements, 'insert into', 'usage_settlement')[0];
  assert.deepEqual(
    [settlement?.values[2], settlement?.values[3]],
    ['unknown', 'req-1'],
  );
  assert.equal(setOf(failedWrite(statements)).failure, 'submission_unknown');
  assert.deepEqual(deps.calls.outcomes, []);
  assert.equal(deps.calls.notified.length, 0);
  const queued = writes(
    statements,
    'insert into',
    'model_image_job_disposal',
  )[0];
  assert.deepEqual(queued?.values.slice(0, 3), [
    '00000000-0000-4000-8000-000000000002',
    'req-1',
    'scripted',
  ]);
});

it('MEX-35: the job is sent once after the transition to sending is committed, and its request id is recorded at once', async () => {
  const { next, statements, sent } = await step();
  assert.equal(sent, 1);
  assert.equal(next.next, 'poll');
  assert.equal(submissionsSet(statements, 'sending').length, 1);
  const accepted = submissionsSet(statements, 'accepted')[0];
  assert.match(String(accepted?.values[1]), /^scripted-/u);
  assert.equal(reports(statements)[0]?.values[2], 'unknown');
  assert.equal(reports(statements)[0]?.values[3], accepted?.values[1]);
  const sendingAt = statements.findIndex((s) => s.values[0] === 'sending');
  const acceptedAt = statements.findIndex((s) => s.values[0] === 'accepted');
  assert.ok(sendingAt >= 0 && sendingAt < acceptedAt);
});

it('MEX-38: a poll step carries the polling interval', async () => {
  const { next } = await step();
  assert.deepEqual(next, {
    next: 'poll',
    pollMs: 2_000,
  });
});

it('MEX-35: a restarted job never submits a second job: an accepted job is only polled', async () => {
  const { next, sent, statements } = await step({
    row: { submission: 'accepted', requestId: 'req-1' },
  });
  assert.equal(next.next, 'poll');
  assert.equal(sent, 0);
  assert.equal(writes(statements, 'update', 'model_image_job').length, 0);
});

it('MEX-36: a submission already begun or unknown is never sent again: the hold stays and the job fails', async () => {
  for (const submission of ['sending', 'unknown'] as const) {
    const { next, sent, failure, statements } = await step({
      row: { submission },
    });
    assert.equal(sent, 0);
    assert.equal(next.next, 'end');
    assert.equal(failure, 'submission_unknown');
    assert.equal(reports(statements)[0]?.values[2], 'unknown');
    assert.equal(attemptsWritten(statements, 'released').length, 0);
  }
});

it('MEX-36: a transition another run already made is not sent again', async () => {
  const { sent, failure } = await step({
    tables: (t) => ({ ...t, model_image_job: [] }),
  });
  assert.equal(sent, 0);
  assert.equal(failure, 'submission_unknown');
});

it('MEX-36: a submission with an unknown outcome keeps the hold and fails, with the request id when it is known', async () => {
  const lost = await step({ script: { submit: 'lost' } });
  assert.equal(lost.sent, 1);
  assert.equal(lost.failure, 'submission_unknown');
  assert.equal(setOf(lost.failed).submission, 'unknown');
  assert.equal(reports(lost.statements)[0]?.values[2], 'unknown');
  assert.equal(attemptsWritten(lost.statements, 'released').length, 0);

  const withId = await step({ script: { submit: 'lost_with_id' } });
  assert.match(String(setOf(withId.failed).request_id), /^scripted-/u);
  assert.equal(
    reports(withId.statements)[0]?.values[3],
    setOf(withId.failed).request_id,
  );
});

it('MEX-36: a job proven unsent is released and fails', async () => {
  const { next, failure, statements, failed } = await step({
    generator: (g) => ({
      ...g,
      submit: () => Promise.resolve({ kind: 'not_sent', reason: 'aborted' }),
    }),
  });
  assert.equal(next.next, 'end');
  assert.equal(failure, 'not_sent');
  assert.equal(setOf(failed).submission, 'not_sent');
  assert.equal(attemptsWritten(statements, 'released').length, 1);
  assert.equal(reports(statements).length, 0);
});

it('MEX-36: a job with no authorized attempt is not sent and fails holding what is held', async () => {
  const { sent, failure, statements } = await step({ attempt: 'reserved' });
  assert.equal(sent, 0);
  assert.equal(failure, 'no_attempt');
  assert.equal(attemptsWritten(statements, 'released').length, 0);
});

it('MEX-37: a route with no generator, no prompt or a different quote releases the attempt unsent', async () => {
  const noGenerator = await step({ generator: () => undefined });
  assert.equal(noGenerator.failure, 'no_generator');
  const noPrompt = await step({ prompt: undefined });
  assert.equal(noPrompt.failure, 'prompt_unavailable');
  const refused = await step({
    generator: (g) => ({
      ...g,
      prepare: () => {
        throw new Error('refused');
      },
    }),
  });
  assert.equal(refused.failure, 'prompt_unavailable');
  const quoted = await step({
    tables: (t) => ({
      ...t,
      usage_attempt:
        t.usage_attempt?.map((a) => ({ ...a, amount_microusd: '1' })) ?? [],
    }),
  });
  assert.equal(quoted.failure, 'prompt_unavailable');
  for (const unsent of [noGenerator, noPrompt, refused, quoted]) {
    assert.equal(unsent.sent, 0);
    assert.equal(attemptsWritten(unsent.statements, 'released').length, 1);
  }
});

it('MEX-35: a subject that stopped or is gone is refused at the gate and nothing is sent', async () => {
  const stopped = await step({ admit: ['stop'] });
  const gone = await step({ admit: ['gone'] });
  assert.deepEqual([stopped.failure, gone.failure], ['stopped', 'gone']);
  for (const refused of [stopped, gone]) {
    assert.equal(refused.sent, 0);
    assert.equal(setOf(refused.failed).submission, 'not_sent');
    assert.equal(attemptsWritten(refused.statements, 'released').length, 1);
  }
});

it('MEX-29: a job is not sent with less than the send margin left: the attempt is released as not sent and the job fails as deadline', async () => {
  const late = await step({ now: new Date(NOW.getTime() + 8 * 60_000 + 1) });
  assert.equal(late.sent, 0);
  assert.equal(late.failure, 'deadline');
  assert.equal(attemptsWritten(late.statements, 'released').length, 1);
  const inTime = await step({ now: new Date(NOW.getTime() + 8 * 60_000) });
  assert.equal(inTime.sent, 1);
});

it('MEX-35: a job that is no longer pending ends without writing', async () => {
  const { next, statements, sent } = await step({
    row: { state: 'delivered' },
  });
  assert.equal(next.next, 'end');
  assert.equal(sent, 0);
  assert.equal(statements.length, 0);
});

it('MEX-31, MEX-32: every job transaction takes the finance lock, then the consumer lock, then asks admit', async () => {
  const { calls } = await step();
  const locks = calls.log.filter((entry) => entry === 'lock').length;
  assert.ok(locks >= 2);
  assert.equal(calls.log[0], 'lock');
  assert.equal(calls.log[1], 'admit');
});

it('MEX-33, MEX-34: a job reserves its quote, then is not authorized when the consumer stopped', async () => {
  const { db, statements } = serverOf(usageTables('reserved'));
  const deps = depsOf(db, generatorWith(), { admit: ['stop'] });
  assert.deepEqual(await authorizeStep(deps, jobOf()), END);
  assert.equal(setOf(failedWrite(statements)).failure, 'stopped');
});

it('MEX-33: a route with no generator fails the job with nothing reserved', async () => {
  const { db, statements } = serverOf(usageTables('reserved'));
  assert.deepEqual(await authorizeStep(depsOf(db, undefined), jobOf()), END);
  assert.equal(setOf(failedWrite(statements)).failure, 'no_generator');
});

it('MEX-36: a job whose attempt is neither reserved nor authorized is not provably unsent: the hold stays and it fails', async () => {
  const tables = usageTables('authorized');
  const settled = {
    ...tables,
    usage_attempt: (tables.usage_attempt ?? []).map((a) => ({
      ...a,
      state: 'settled',
    })),
  };
  const server = serverOf(settled);
  await authorizeStep(depsOf(server.db, generatorWith()), jobOf());
  assert.equal(setOf(failedWrite(server.statements)).failure, 'no_attempt');
});

it('MEX-35, MEX-47: a job that ended while it was sent records its request id and queues the provider job for disposal', async () => {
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
  assert.equal(
    writes(statements, 'insert into', 'model_image_job_disposal').length,
    1,
  );
});
