// Specification: a job is recorded with its route and deadline, recovery lists the jobs not yet
// ended, and the composed steps answer for a job that does not exist (MEX-28, MEX-30, MEX-50).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { imageJobAllocation, imageJobQuote } from '../../src/index.js';
import { IMAGE_JOB_DEADLINE_MS } from '../../src/image-job/image-job-policy.rules.js';
import { modelImageJob } from '../../src/db/index.js';
import {
  JOB,
  NOW,
  OPERATION,
  SUBJECT,
  depsOf,
  generatorWith,
  listing,
  rowOf,
  serverOf,
  signal,
  writes,
  recordsOf,
  stepsOf,
} from './image-job-fixtures.js';

it('MEX-28: a job is recorded with its operation, subject, route and a deadline 10 minutes from now', async () => {
  const { db, statements } = serverOf({});
  const id = await db.transaction((tx) =>
    recordsOf(db).open(tx, {
      operationId: OPERATION,
      consumer: 'tests',
      subject: SUBJECT,
      route: 'scripted',
      now: NOW,
    }),
  );
  const [insert] = writes(statements, 'insert into', 'model_image_job');
  assert.ok(insert);
  assert.ok(insert.values.includes(id));
  assert.ok(insert.values.includes(OPERATION));
  assert.ok(insert.values.includes(SUBJECT));
  assert.ok(insert.values.includes('tests'));
  assert.ok(insert.values.includes('scripted'));
  assert.ok(
    insert.values.includes(
      new Date(NOW.getTime() + IMAGE_JOB_DEADLINE_MS).toISOString(),
    ),
  );
});

it('MEX-28, MEX-29: the allocation of a job is the generator, its price for one megapixel', () => {
  const generator = generatorWith();
  assert.equal(imageJobQuote(generator), 40_000n);
  assert.deepEqual(imageJobAllocation(generator), {
    source: 'image',
    provider: 'scripted',
    item: 'fal-ai/scripted-image',
    maxMicrousd: 40_000n,
  });
});

it('MEX-50: the jobs not yet ended are listed oldest first, up to the limit', async () => {
  const { db, statements } = serverOf({}, [
    listing(
      'from "model_image_job"',
      ['tests', 'pending', 7],
      [rowOf(modelImageJob, { id: JOB, subject: SUBJECT })],
    ),
  ]);
  assert.deepEqual(await recordsOf(db).listPending('tests', 7), [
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

it('MEX-38, MEX-39: a status past the deadline answers cancel, and the cancellation answers a finish as timed out', async () => {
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
  const late = { ...depsOf(db, generatorWith()), clock: () => NOW };
  const { submission, completion } = stepsOf(late);
  assert.deepEqual(await submission.status(JOB, signal()), { next: 'cancel' });
  assert.deepEqual(await completion.cancel(JOB, signal()), {
    next: 'finish',
    end: { kind: 'timeout' },
  });
});

it('MEX-30: the steps of a job that does not exist end, read as lost and send nothing', async () => {
  const { db, statements } = serverOf({});
  const { submission, completion } = stepsOf(depsOf(db, generatorWith()));
  assert.deepEqual(await submission.authorize(JOB), { next: 'end' });
  assert.deepEqual(await submission.submit(JOB, signal()), { next: 'end' });
  assert.deepEqual(await submission.status(JOB, signal()), {
    next: 'finish',
    end: { kind: 'lost' },
  });
  assert.deepEqual(await completion.cancel(JOB, signal()), { next: 'end' });
  await completion.finish(JOB, { kind: 'lost' }, signal());
  assert.equal(writes(statements, 'update', 'model_image_job').length, 0);
});
