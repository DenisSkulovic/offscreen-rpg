// Specification: a job's locked transaction with its consumer and how it fails (IMJ-5 to IMJ-8,
// IMJ-44, IMJ-49), with the database scripted and Usage faked.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  ATTEMPT,
  JOB,
  NOW,
  RECORDED,
  SUBJECT,
  closedAs,
  consumerOf,
  depsOf,
  generatorWith,
  jobOf,
  jobUsage,
  listing,
  serverOf,
} from '../test/fixtures/image-job.js';
import { refusal } from '../test/fixtures/statements.js';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobTransactionService } from './image-job-transaction.service.js';

it('IMJ-5: a composition missing a hook fails at composition', () => {
  const { db } = serverOf({});
  const { consumer } = consumerOf();
  const { notify: _notify, ...partial } = consumer;
  assert.throws(
    () =>
      Reflect.construct(ImageJobTransactionService, [
        db,
        jobUsage().services,
        partial,
        new ImageJobRepository(db, () => NOW),
      ]),
    /no notify hook/u,
  );
});

/** The job transaction with the consumer's hooks. */
const hooked = (deps: ReturnType<typeof depsOf>) =>
  new ImageJobTransactionService(
    deps.db,
    deps.usage,
    deps.consumer,
    new ImageJobRepository(deps.db, () => NOW),
  );

it('IMJ-7, IMJ-49: a job transaction locks the subject before its work, and tells readers only after a commit that told the consumer', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  const transactions = hooked(deps);
  await transactions.inJob(jobOf(), 'the step', () => {
    deps.calls.log.push('work');
    return Promise.resolve();
  });
  assert.deepEqual(deps.calls.log, ['lock', 'work']);
  assert.deepEqual(deps.calls.notified, []);
  await transactions.inJob(jobOf(), 'the step', async (scope) => {
    await transactions.tellEnd(scope, jobOf(), { kind: 'delivered' });
    assert.deepEqual(deps.calls.notified, []);
  });
  assert.deepEqual(deps.calls.notified, [SUBJECT]);
});

it('IMJ-12: a job transaction not acknowledged throws, naming the step, and tells nobody', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  deps.funded.answer('financeTransaction', refusal('busy'));
  await assert.rejects(
    hooked(deps).inJob(jobOf(), 'the settlement', () => Promise.resolve()),
    { name: 'ImageJobUnacknowledged', message: /the settlement/u },
  );
  assert.deepEqual(deps.calls.notified, []);
});

it('IMJ-92: a notice that fails never fails the job', async () => {
  const base = consumerOf();
  const deps = depsOf(serverOf({}).db, generatorWith(), {
    consumer: {
      ...base.consumer,
      notify: () => Promise.reject(new Error('x')),
    },
  });
  const transactions = hooked(deps);
  await transactions.inJob(jobOf(), 'the step', (scope) =>
    transactions.tellEnd(scope, jobOf(), { kind: 'delivered' }),
  );
  assert.deepEqual(base.calls.outcomes, [{ kind: 'delivered' }]);
});

it('IMJ-45: a job another run already ended is not failed again: nothing is closed, told or asked', async () => {
  const ended = {
    ...listing('update "model_image_job" set "state"', [JOB, 'pending'], []),
    times: 1,
  };
  const { db } = serverOf({}, [ended]);
  const deps = depsOf(db, generatorWith());
  const transactions = new ImageJobTransactionService(
    deps.db,
    deps.usage,
    deps.consumer,
    new ImageJobRepository(db, deps.clock),
  );
  await transactions.end(jobOf({ requestId: 'req-1' }), {
    failure: 'deadline',
  });
  assert.equal(closedAs(deps.funded), null);
  assert.deepEqual(deps.calls.outcomes, []);
});

it('IMJ-10: a job whose operation Usage does not bind to it fails its step, naming the refusal, before anything is reserved', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith(), {
    usage: jobUsage('none'),
  });
  deps.funded.answer('bindExecution', { kind: 'conflict' });
  const transactions = hooked(deps);
  await assert.rejects(
    transactions.inJob(jobOf(), 'the reservation', async (scope) => {
      await transactions.bind(scope, jobOf());
      return transactions.reserve(scope, jobOf(), generatorWith());
    }),
    /not bound: conflict/u,
  );
  assert.deepEqual(deps.funded.inputsOf('reserveAttempt'), []);
});

it('IMJ-47: a job whose attempt Usage does not release, or whose operation it does not close, does not end: the step fails and nobody is told', async () => {
  for (const [name, message] of [
    ['releaseAttempt', /release was refused: refused/u],
    ['closeOperation', /operation was not closed: refused/u],
  ] as const) {
    const deps = depsOf(serverOf(RECORDED).db, generatorWith());
    deps.funded.answer(name, refusal('invalid_input'));
    const attempt = await hooked(deps).findAttempt(jobOf());
    assert.equal(attempt?.attemptId, ATTEMPT);
    await assert.rejects(
      hooked(deps).end(jobOf(), {
        failure: 'not_sent',
        attempt: { of: attempt, as: 'not_sent' },
      }),
      message,
    );
    assert.deepEqual(deps.calls.outcomes, []);
    assert.deepEqual(deps.calls.notified, []);
  }
});
