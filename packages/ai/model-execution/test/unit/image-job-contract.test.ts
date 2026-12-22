// Specification: the consumer's hooks are required at composition, and a job's end is finished in
// the order the consumer contract names (MEX-30, MEX-43, MEX-44).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createImageJob } from '../../src/index.js';
import {
  ATTEMPT,
  consumerOf,
  depsOf,
  generatorWith,
  jobOf,
  requestIdOf,
  serverOf,
  signal,
  usageTables,
  writes,
} from './image-job-fixtures.js';
import { finishJob } from '../../src/image-job/finish.js';

it('MEX-30: a composition without a hook, a generator map or a storage fails at composition, never in the middle of a job', () => {
  const bare = (over: object) => () =>
    Reflect.apply(createImageJob, undefined, [
      { ...depsOf(serverOf({}).db, generatorWith()), ...over },
    ]);
  assert.throws(bare({ generators: undefined }), /no generator map/u);
  assert.throws(bare({ storage: undefined }), /no object storage/u);
  const { db } = serverOf({});
  const complete = depsOf(db, generatorWith());
  createImageJob(complete);
  for (const hook of ['lock', 'admit', 'prompt', 'finish', 'notify'] as const) {
    const { consumer } = consumerOf();
    const partial = Object.fromEntries(
      Object.entries(consumer).filter(([name]) => name !== hook),
    );
    assert.throws(
      () =>
        Reflect.apply(createImageJob, undefined, [
          { ...complete, consumer: partial },
        ]),
      /no .* hook/u,
    );
  }
});

/** Finishes a completed job whose consumer answers `admit` as given. */
async function end(admit: Parameters<typeof consumerOf>[0]) {
  const generator = generatorWith();
  const { db, statements } = serverOf(usageTables('authorized', generator));
  const deps = depsOf(db, generator, admit);
  const requestId = await requestIdOf(generator);
  await finishJob(
    deps,
    jobOf({ requestId, submission: 'accepted' }),
    { kind: 'completed' },
    signal(),
  );
  return { statements, calls: deps.calls };
}

const closed = (statements: Parameters<typeof writes>[0], outcome: string) =>
  writes(statements, 'update', 'usage_operation').filter(
    (s) => s.values[0] === outcome,
  ).length;

it('MEX-43: a delivered image closes the operation delivered, calls finish(delivered) and then tells the consumer after the commit', async () => {
  const { statements, calls } = await end({});
  assert.equal(closed(statements, 'delivered'), 1);
  assert.deepEqual(calls.outcomes, [{ kind: 'delivered' }]);
  assert.equal(calls.notified.length, 1);
});

it('MEX-43: a subject that stopped is closed failed and finished as failed, never delivered', async () => {
  const { statements, calls } = await end({ admit: ['continue', 'stop'] });
  assert.equal(closed(statements, 'failed'), 1);
  assert.equal(closed(statements, 'delivered'), 0);
  assert.deepEqual(calls.outcomes, [{ kind: 'failed', reason: 'stopped' }]);
});

it('MEX-43: a subject that is gone is closed failed and finished with nothing', async () => {
  const { statements, calls } = await end({ admit: ['continue', 'gone'] });
  assert.equal(closed(statements, 'failed'), 1);
  assert.deepEqual(calls.outcomes, []);
  assert.deepEqual(calls.notified, []);
});

it('MEX-43: a delivery that is not clear is closed failed and finished as failed, never delivered', async () => {
  const generator = generatorWith();
  const { db, statements } = serverOf({
    ...usageTables('authorized', generator),
    usage_flag: [{ attempt_id: ATTEMPT, kind: 'overrun' }],
  });
  const deps = depsOf(db, generator);
  await finishJob(
    deps,
    jobOf({ requestId: await requestIdOf(generator), submission: 'accepted' }),
    { kind: 'completed' },
    signal(),
  );
  assert.equal(closed(statements, 'delivered'), 0);
  assert.deepEqual(deps.calls.outcomes, [
    { kind: 'failed', reason: 'delivery_blocked' },
  ]);
});

it('MEX-44: a notice that fails never fails the job', async () => {
  const generator = generatorWith();
  const { db } = serverOf(usageTables('authorized', generator));
  const base = consumerOf();
  const deps = depsOf(db, generator, {
    consumer: {
      ...base.consumer,
      notify: () => Promise.reject(new Error('x')),
    },
  });
  await finishJob(
    deps,
    jobOf({ requestId: await requestIdOf(generator), submission: 'accepted' }),
    { kind: 'completed' },
    signal(),
  );
  assert.deepEqual(base.calls.outcomes, [{ kind: 'delivered' }]);
});

it('MEX-45: the closed set of failure reasons is the one the requirement lists', () => {
  const text = readFileSync(
    path.join(__dirname, '../../../REQUIREMENTS.md'),
    'utf8',
  );
  const line = text.split('\n').find((l) => l.startsWith('- **MEX-45**')) ?? '';
  const listed = [...line.matchAll(/`([a-z_]+)`/gu)].map((m) => m[1]);
  const source = readFileSync(
    path.join(__dirname, '../../../src/image-job/failures.ts'),
    'utf8',
  );
  const union = /IMAGE_JOB_FAILURES = \[([^\]]*)\]/u.exec(source)?.[1] ?? '';
  const declared = [...union.matchAll(/'([a-z_]+)'/gu)].map((m) => m[1]);
  assert.deepEqual(declared.sort(), listed.sort());
});
