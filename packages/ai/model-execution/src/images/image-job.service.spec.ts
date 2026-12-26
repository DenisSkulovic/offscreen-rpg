// Specification: a job's locked transaction with its consumer and how it fails (MEX-30 to MEX-32,
// MEX-43, MEX-44), with the database scripted and Usage faked.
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
} from '../../test/fixtures/image-job.js';
import { refusal } from '../../test/fixtures/call-world.js';
import { ImageJobRepository } from './image-job.repository.js';
import { ImageJobService } from './image-job.service.js';

it('MEX-30: a composition missing a hook fails at composition', () => {
  const { db } = serverOf({});
  const { consumer } = consumerOf();
  const { notify: _notify, ...partial } = consumer;
  assert.throws(
    () =>
      Reflect.construct(ImageJobService, [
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
  new ImageJobService(
    deps.db,
    deps.usage,
    deps.consumer,
    new ImageJobRepository(deps.db, () => NOW),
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

it('MEX-131: a job transaction not acknowledged throws, naming the step, and tells nobody', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith());
  deps.funded.answer('financeTransaction', refusal('busy'));
  await assert.rejects(
    hooked(deps).inJob(jobOf(), 'the settlement', () => Promise.resolve()),
    { name: 'ImageJobUnacknowledged', message: /the settlement/u },
  );
  assert.deepEqual(deps.calls.notified, []);
});

it('MEX-140: a notice that fails never fails the job', async () => {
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

it('MEX-136: a job another run already ended is not failed again: nothing is closed, told or asked', async () => {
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
  );
  await records.end(jobOf({ requestId: 'req-1' }), { failure: 'deadline' });
  assert.equal(closedAs(deps.funded), null);
  assert.deepEqual(deps.calls.outcomes, []);
});

it('MEX-33: a job whose operation Usage does not bind to it fails its step, naming the refusal, before anything is reserved', async () => {
  const deps = depsOf(serverOf({}).db, generatorWith(), {
    usage: jobUsage('none'),
  });
  deps.funded.answer('bindExecution', { kind: 'conflict' });
  const records = hooked(deps);
  await assert.rejects(
    records.inJob(jobOf(), 'the reservation', async (scope) => {
      await records.bind(scope, jobOf());
      return records.reserve(scope, jobOf(), generatorWith());
    }),
    /not bound: conflict/u,
  );
  assert.deepEqual(deps.funded.inputsOf('reserveAttempt'), []);
});

it('MEX-138: a job whose attempt Usage does not release, or whose operation it does not close, does not end: the step fails and nobody is told', async () => {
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
