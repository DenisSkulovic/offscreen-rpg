// Specification: each Activity runs one step of the job it is given the id of, with its own
// cancellation signal (MEX-200), and a step for a job that has no record writes nothing (MEX-201).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { Context } from '@temporalio/activity';
import { MockActivityEnvironment } from '@temporalio/testing';
import type { Statement } from '@offscreen/db/testing';
import { createImageJobServices } from '../model-execution.module.js';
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

it('MEX-201: authorizing or submitting a job that has no record ends it, after one lookup of that job', async () => {
  const env = new MockActivityEnvironment();
  for (const step of ['imageJobAuthorize', 'imageJobSubmit'] as const) {
    const { activities: a, statements } = activities();
    const result = await env.run((input: { jobId: string }) => a[step](input), {
      jobId: JOB,
    });
    assert.deepEqual(result, { next: 'end' });
    assert.equal(lookups(statements).length, 1);
  }
});

it('MEX-201: the status, cancel and finish of a job that has no record read it once and write nothing', async () => {
  const env = new MockActivityEnvironment();
  const { activities: a, statements } = activities();
  await env.run(() => a.imageJobStatus({ jobId: JOB }));
  await env.run(() => a.imageJobCancel({ jobId: JOB }));
  await env.run(() =>
    a.imageJobFinish({ jobId: JOB, end: { kind: 'completed' } }),
  );
  assert.equal(lookups(statements).length, 3);
  assert.equal(
    statements.filter((s) => /^\s*(insert|update|delete)/iu.test(s.text))
      .length,
    0,
  );
});

it('MEX-200: each Activity runs its step for the job id, and a step that reaches a supplier gets the cancellation signal', async () => {
  const env = new MockActivityEnvironment();
  const asked: unknown[][] = [];
  const answer = (...call: unknown[]) => {
    asked.push(call);
    return Promise.resolve({ next: 'end' as const });
  };
  const a = createImageJobActivities({
    submission: {
      authorize: (...args) => answer('authorize', ...args),
      submit: (...args) => answer('submit', ...args),
      status: (...args) => answer('status', ...args),
    },
    completion: {
      cancel: (...args) => answer('cancel', ...args),
      finish: async (...args) => {
        await answer('finish', ...args);
      },
    },
  });
  let signal: AbortSignal | undefined;
  await env.run(async () => {
    signal = Context.current().cancellationSignal;
    await a.imageJobAuthorize({ jobId: JOB });
    await a.imageJobSubmit({ jobId: JOB });
    await a.imageJobStatus({ jobId: JOB });
    await a.imageJobCancel({ jobId: JOB });
    await a.imageJobFinish({ jobId: JOB, end: { kind: 'lost' } });
  });
  assert.ok(signal);
  assert.deepEqual(asked, [
    ['authorize', JOB],
    ['submit', JOB, signal],
    ['status', JOB, signal],
    ['cancel', JOB, signal],
    ['finish', JOB, { kind: 'lost' }, signal],
  ]);
});
