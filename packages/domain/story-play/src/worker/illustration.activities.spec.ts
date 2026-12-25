// Specification: the illustration Activities hand each job step to the image job by its id, with
// the Activity's own cancellation signal, and a job that no longer exists ends instead of failing
// (SP-212, MEX-30). The job's own rules are proved in model execution.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createIllustrationActivities } from './illustration.activities.js';
import { createStoryPlayWorkerServices } from '../story-play-worker.module.js';
import { configOver } from '../../test/fixtures/illustration-config.js';
import { storedRows, type Statement } from '@offscreen/db/testing';
import type { FakeUsage } from '@offscreen/usage/testing';
import { modelImageJob } from '@offscreen/model-execution/db';
import {
  ILLUSTRATION,
  JOB,
  OPERATION,
  rowOf,
  serverOf,
  storyUsage,
  type Extra,
  type Tables,
} from '../../test/fixtures/illustration-fixtures.js';

function activities(
  tables: Tables = {},
  { extra, usage }: { extra?: Extra; usage?: FakeUsage } = {},
) {
  const { db, statements } = serverOf(tables, extra);
  const { config } = configOver(db, usage && { usage });
  const { imageJobs } = createStoryPlayWorkerServices(config, {});
  assert.ok(imageJobs !== undefined);
  return { statements, activities: createIllustrationActivities(imageJobs) };
}

const lookups = (statements: readonly Statement[]) =>
  statements.filter(
    (s) =>
      s.text.startsWith('select') &&
      s.text.includes('"model_image_job"') &&
      s.values.includes(JOB),
  );

it('SP-212: authorizing or submitting a job that is gone ends it, after one lookup of that job', async () => {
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

it('SP-212: the status, cancel and finish of a job that is gone read it once and change nothing', async () => {
  const env = new MockActivityEnvironment();
  const { activities: a, statements } = activities();
  await env.run(
    (input: Parameters<typeof a.imageJobStatus>[0]) => a.imageJobStatus(input),
    { jobId: JOB },
  );
  await env.run(
    (input: Parameters<typeof a.imageJobCancel>[0]) => a.imageJobCancel(input),
    { jobId: JOB },
  );
  await env.run(
    (input: Parameters<typeof a.imageJobFinish>[0]) => a.imageJobFinish(input),
    {
      jobId: JOB,
      end: { kind: 'completed' as const },
    },
  );
  assert.equal(lookups(statements).length, 3);
  assert.equal(
    statements.filter((s) => /^\s*(insert|update|delete)/iu.test(s.text))
      .length,
    0,
  );
});

it('SP-212 SP-218: authorizing the job of an illustration that is gone ends it, and what Usage reserved for it is released', async () => {
  const usage = storyUsage({
    allocations: [
      {
        source: 'image',
        provider: 'scripted',
        item: 'scripted/image',
        capMicrousd: 40_000n,
      },
    ],
  });
  const job = rowOf(modelImageJob, {
    id: JOB,
    subject: ILLUSTRATION,
    route: 'scripted',
    operation_id: OPERATION,
    state: 'pending',
    submission: 'unsent',
  });
  const { activities: a } = activities(
    { model_image_job: [job] },
    {
      usage,
      extra: [
        {
          statement: 'update "model_image_job" set',
          values: ['failed', 'gone', JOB],
          answer: storedRows([job]),
        },
      ],
    },
  );
  const result = await new MockActivityEnvironment().run(
    (input: { jobId: string }) => a.imageJobAuthorize(input),
    { jobId: JOB },
  );
  assert.deepEqual(result, { next: 'end' });
  const held = usage.operation(OPERATION);
  assert.equal(held?.outcome, 'failed');
  assert.deepEqual(
    held.attempts.map(({ state }) => state),
    ['released'],
  );
});
