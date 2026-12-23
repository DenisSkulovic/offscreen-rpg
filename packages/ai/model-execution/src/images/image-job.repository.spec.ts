// Specification: what the job repository's own statements decide, on a scripted database: which
// jobs are listed, which disposal waits longest and which entry a drain may remove (MEX-48 to
// MEX-50). The queries themselves are proven on PostgreSQL by the integration tests.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { modelImageJob } from '../db/index.js';
import {
  JOB,
  NOW,
  SUBJECT,
  listing,
  rowOf,
  serverOf,
} from '../../test/fixtures/image-job.js';
import { ImageJobRepository } from './image-job.repository.js';

const jobsOf = (db: ConstructorParameters<typeof ImageJobRepository>[0]) =>
  new ImageJobRepository(db, () => NOW);

it('MEX-50: the jobs not yet ended are listed oldest first, up to the limit', async () => {
  const { db, statements } = serverOf({}, [
    listing(
      'from "model_image_job"',
      ['tests', 'pending', 7],
      [rowOf(modelImageJob, { id: JOB, subject: SUBJECT })],
    ),
  ]);
  assert.deepEqual(await jobsOf(db).listPending('tests', 7), [
    { jobId: JOB, subject: SUBJECT },
  ]);
  const select = statements.find((s) => s.text.startsWith('select'));
  assert.match(
    select?.text ?? '',
    /"consumer" = \$1.*"state" = \$2.*order by .*"created_at" asc/su,
  );
  assert.deepEqual(select?.values.slice(0, 2), ['tests', 'pending']);
  assert.equal(select.values.at(-1), 7);
});
// NEW
