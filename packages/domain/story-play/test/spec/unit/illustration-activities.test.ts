// Specification: the illustration Activities hand each job step to the image job by its id, with
// the Activity's own cancellation signal, and a job that no longer exists ends instead of failing
// (SP-212, MEX-30). The job's own rules are proved in model execution.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createIllustrationActivities } from '../../../src/illustrations/activities.js';
import { configOver } from './illustration-config.js';
import type { Statement } from '@offscreen/db/testing';
import { NOW, serverOf } from './illustration-fixtures.js';

const JOB = '00000000-0000-4000-8000-0000000000a1';

async function activities() {
  const { db, statements } = serverOf({});
  const { config } = await configOver(db);
  assert.ok(config.illustrations !== undefined);
  return {
    statements,
    activities: createIllustrationActivities({
      db,
      illustrations: config.illustrations,
      clock: () => NOW,
    }),
  };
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
    const { activities: a, statements } = await activities();
    const result = await env.run((input: { jobId: string }) => a[step](input), {
      jobId: JOB,
    });
    assert.deepEqual(result, { next: 'end' });
    assert.equal(lookups(statements).length, 1);
  }
});

it('SP-212: the status, cancel and finish of a job that is gone read it once and change nothing', async () => {
  const env = new MockActivityEnvironment();
  const { activities: a, statements } = await activities();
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
    statements.filter((s) => /^(insert|update|delete)/u.test(s.text)).length,
    0,
  );
});
