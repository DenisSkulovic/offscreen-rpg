// Specification: each Activity runs one step of the job it is given the id of, with its own
// cancellation signal (IMJ-69), and a step for a job that has no record writes nothing (IMJ-70).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { Context } from '@temporalio/activity';
import { MockActivityEnvironment } from '@temporalio/testing';
import type { Statement } from '@offscreen/db/testing';
import { createImageJobServices } from '../image-jobs.module.js';
import {
  JOB,
  depsOf,
  generatorWith,
  serverOf,
} from '../../test/fixtures/image-job.js';
import { createImageJobActivities } from './image-job.activities.js';

function activities() {
  const { db, statements } = serverOf({});
  const services = createImageJobServices(depsOf(db, generatorWith()));
  return { statements, activities: createImageJobActivities(services) };
}

const lookups = (statements: readonly Statement[]) =>
  statements.filter(
    (s) =>
      s.text.startsWith('select') &&
      s.text.includes('"model_image_job"') &&
      s.values.includes(JOB),
  );

it('IMJ-70: ordering a job that has no record answers ended, after one lookup of that job', async () => {
  const env = new MockActivityEnvironment();
  const { activities: a, statements } = activities();
  const result = await env.run(() => a.imageJobOrder({ jobId: JOB }));
  assert.deepEqual(result, { kind: 'ended' });
  assert.equal(lookups(statements).length, 1);
});

it('IMJ-70: the wait and the finish of a job that has no record read it once and write nothing', async () => {
  const env = new MockActivityEnvironment();
  const { activities: a, statements } = activities();
  await env.run(() => a.imageJobWait({ jobId: JOB }));
  await env.run(() =>
    a.imageJobFinish({ jobId: JOB, end: { kind: 'completed' } }),
  );
  assert.equal(lookups(statements).length, 2);
  assert.equal(
    statements.filter((s) => /^\s*(insert|update|delete)/iu.test(s.text))
      .length,
    0,
  );
});

/** Activities over services that record each call and answer as given. */
function recording(
  answers: {
    wait?: { kind: 'completed' } | { kind: 'waiting'; pollMs: number };
    finish?: { kind: 'ended' } | { kind: 'waiting'; pollMs: number };
  } = {},
) {
  const asked: unknown[][] = [];
  const answer = <T>(value: T, ...call: unknown[]) => {
    asked.push(call);
    return Promise.resolve(value);
  };
  const a = createImageJobActivities({
    submission: {
      order: (...args) => answer({ kind: 'sent' }, 'order', ...args),
      wait: (...args) =>
        answer(answers.wait ?? { kind: 'completed' }, 'wait', ...args),
    },
    completion: {
      finish: (...args) =>
        answer(answers.finish ?? { kind: 'ended' }, 'finish', ...args),
    },
  });
  return { a, asked };
}

it('IMJ-69: each Activity runs its step for the job id with the cancellation signal', async () => {
  const env = new MockActivityEnvironment();
  const { a, asked } = recording();
  let signal: AbortSignal | undefined;
  await env.run(async () => {
    signal = Context.current().cancellationSignal;
    await a.imageJobOrder({ jobId: JOB });
    await a.imageJobWait({ jobId: JOB });
    await a.imageJobFinish({ jobId: JOB, end: { kind: 'lost' } });
  });
  assert.ok(signal);
  assert.deepEqual(asked, [
    ['order', JOB, signal],
    ['wait', JOB, signal],
    ['finish', JOB, { kind: 'lost' }, signal],
  ]);
});

it('IMJ-69, IMJ-25: a step that is not ready fails as BENIGN with the pause as the delay of the next try', async () => {
  const env = new MockActivityEnvironment();
  const waiting = { kind: 'waiting', pollMs: 250 } as const;
  const { a } = recording({ wait: waiting, finish: waiting });
  for (const run of [
    () => a.imageJobWait({ jobId: JOB }),
    () => a.imageJobFinish({ jobId: JOB, end: { kind: 'completed' } }),
  ]) {
    await assert.rejects(env.run(run), {
      name: 'ApplicationFailure',
      category: 'BENIGN',
      nextRetryDelay: 250,
      nonRetryable: false,
    });
  }
});
