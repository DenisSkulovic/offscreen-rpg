// Specification: what the factories pass on to the services they connect (IMJ-1, IMJ-5, IMJ-52),
// through the built package.
import assert from 'node:assert/strict';
import {
  createImageJobRecordServices,
  createImageJobServices,
  createStoredImageServices,
} from '@offscreen/image-jobs';
import { modelImageJob } from '@offscreen/image-jobs/db';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test, vi } from 'vitest';
import {
  consumerOf,
  delegatingTo,
  generatorWith,
} from '../fixtures/image-job.js';

const { consumer } = consumerOf();
const signal = () => new AbortController().signal;

test('IMJ-5 the factories refuse a composition without a hook, a generator map or a storage', () => {
  const complete = {
    db: scriptedDatabase().db,
    usage: fakeUsage().services,
    clock: () => new Date(),
    generators: {},
    storage: new MemoryObjectStorage(),
    consumer,
  };
  createImageJobServices(complete);
  for (const [over, refusal] of [
    [{ generators: undefined }, /no generator map/u],
    [{ storage: undefined }, /no object storage/u],
    [{ consumer: { ...consumer, admit: undefined } }, /no admit hook/u],
  ] as const) {
    assert.throws(
      () => createImageJobServices(Object.assign({ ...complete }, over)),
      refusal,
    );
  }
});

test('IMJ-4 the generators quote as the application passes them', () => {
  const services = createImageJobRecordServices({
    db: scriptedDatabase().db,
    clock: () => new Date(),
    generators: {
      scripted: delegatingTo(generatorWith(), {
        prepare: () => ({
          body: '',
          sha256: '',
          quoteMicrousd: 7n,
          width: 1,
          height: 1,
        }),
      }),
    },
  });
  assert.equal(services.imageJobs.quote('scripted')?.quoteMicrousd, 7n);
});

test('IMJ-5 IMJ-27 the database and the clock reach the services of a job as passed', async () => {
  const late = new Date('2030-01-01T00:00:00.000Z');
  const job = storedRow(modelImageJob, {
    id: 'job-1',
    state: 'pending',
    request_id: 'req-1',
    route: 'scripted',
    deadline: '2029-12-31T23:59:59.000Z',
  });
  const { db } = scriptedDatabase([
    {
      statement: 'from "model_image_job"',
      values: ['job-1'],
      answer: storedRows([job]),
    },
  ]);
  const clock = () => late;
  const { submission } = createImageJobServices({
    db,
    usage: fakeUsage().services,
    clock,
    generators: { scripted: generatorWith() },
    storage: new MemoryObjectStorage(),
    consumer,
  });
  assert.deepEqual(await submission.status('job-1', signal()), {
    next: 'cancel',
  });
});

test('IMJ-59 IMJ-61 the database, generators and storage reach the drain of stored images as passed', async () => {
  // The queue is read with each job's record.
  const entry = {
    id: 'job-1',
    request_id: 'req-1',
    route: 'scripted',
    attempted_at: '2026-06-01T12:00:00.000Z',
  };
  const rows = { answer: storedRows([entry]) };
  const { db } = scriptedDatabase([
    {
      statement: 'from "model_image_job_disposal" inner join "model_image_job"',
      values: [1],
      ...rows,
    },
    {
      statement: 'update "model_image_job_disposal"',
      values: ['job-1'],
      ...rows,
    },
    { statement: 'delete from "model_image_job_disposal"', values: ['job-1'] },
  ]);
  const done: string[] = [];
  const storage = new MemoryObjectStorage();
  vi.spyOn(storage, 'delete').mockImplementation((key) => {
    done.push(key);
    return Promise.resolve();
  });
  const { images } = createStoredImageServices({
    db,
    storage,
    generators: {
      scripted: delegatingTo(generatorWith(), {
        dispose: (requestId) => {
          done.push(requestId);
          return Promise.resolve({ kind: 'disposed' });
        },
      }),
    },
  });
  await images.drain({ rows: 1, budgetMs: 30_000 }, signal());
  assert.deepEqual(done, ['image-jobs/job-1', 'req-1']);
});
