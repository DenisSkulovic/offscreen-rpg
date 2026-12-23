// Specification: what the factories pass on to the services they connect (MEX-28, MEX-30, MEX-46,
// MEX-55), through the built package.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const main = require('@offscreen/model-execution');

const hook = () => undefined;
const consumer = {
  lock: hook,
  admit: hook,
  prompt: hook,
  finish: hook,
  notify: hook,
};

test('MEX-30 the factories refuse a composition without a hook, a generator map or a storage', () => {
  const complete = {
    db: {},
    usage: {},
    clock: () => new Date(),
    generators: {},
    storage: {},
    consumer,
  };
  main.createImageJobServices(complete);
  for (const [over, refusal] of [
    [{ generators: undefined }, /no generator map/u],
    [{ storage: undefined }, /no object storage/u],
    [{ consumer: { ...consumer, admit: undefined } }, /no admit hook/u],
  ]) {
    assert.throws(
      () => main.createImageJobServices({ ...complete, ...over }),
      refusal,
    );
  }
});

test('MEX-28 MEX-55 the generators quote and the suppliers are reconciled as the application passes them', async () => {
  const claimed = [];
  const usage = {
    finance: {
      financeTransaction: async (_db, body) => ({
        status: 'committed',
        value: await body({}, {}),
      }),
    },
    settlement: {
      claimReconciliations: async (_tx, _fin, claim) => {
        claimed.push(claim.provider);
        return { status: 'claimed', attempts: [] };
      },
    },
  };
  const generator = {
    supplier: 'scripted',
    model: 'm',
    prepare: () => ({ quoteMicrousd: 7n }),
  };
  const services = main.createModelExecutionServices({
    db: {},
    usage,
    clock: () => new Date(),
    suppliers: [{ supplier: 'openrouter', readCharge: hook }],
    generators: { scripted: generator },
  });
  assert.equal(services.imageJobs.quote('scripted').quoteMicrousd, 7n);
  await services.reconciliation.reconcileCosts(
    { rows: 1, budgetMs: 30_000 },
    new AbortController().signal,
  );
  assert.deepEqual(claimed, ['openrouter']);
});

test('MEX-2 MEX-30 the database and the clock reach the services of a call and of a job as passed', async () => {
  const late = new Date('2030-01-01T00:00:00.000Z');
  const {
    scriptedDatabase,
    storedRows,
    storedRow,
  } = require('@offscreen/db/testing');
  const { modelImageJob } = require('@offscreen/model-execution/db');
  const job = storedRow(modelImageJob, {
    id: 'job-1',
    state: 'pending',
    request_id: 'req-1',
    route: 'scripted',
    deadline: '2029-12-31T23:59:59.000Z',
  });
  const { db } = scriptedDatabase([
    { statement: 'select "scope_id" from "model_call"', values: ['op'] },
    { statement: 'from "model_call" where', values: ['op'] },
    {
      statement: 'from "model_image_job"',
      values: ['job-1'],
      answer: storedRows([job]),
    },
  ]);
  const clock = () => late;
  const calls = main.createModelExecutionServices({ db, usage: {}, clock });
  assert.deepEqual(
    await calls.calls.runModelCall(
      {},
      {
        operationId: 'op',
        ordinal: 1,
        scope: { id: 'scope' },
        route: { provider: 'p', item: 'i' },
        deadline: new Date('2029-01-01T00:00:00.000Z'),
      },
    ),
    { kind: 'failed', reason: 'deadline' },
  );
  const { submission } = main.createImageJobServices({
    db,
    usage: {},
    clock,
    generators: { scripted: { supplier: 'scripted' } },
    storage: {},
    consumer,
  });
  assert.deepEqual(
    await submission.status('job-1', new AbortController().signal),
    { next: 'cancel' },
  );
});

test('MEX-48 the database, generators and storage reach the drain of stored images as passed', async () => {
  const {
    scriptedDatabase,
    storedRows,
    storedRow,
  } = require('@offscreen/db/testing');
  const { modelImageJobDisposal } = require('@offscreen/model-execution/db');
  const entry = storedRow(modelImageJobDisposal, {
    id: 'job-1',
    request_id: 'req-1',
    route: 'scripted',
    attempted_at: '2026-06-01T12:00:00.000Z',
  });
  const rows = { answer: storedRows([entry]) };
  const { db } = scriptedDatabase([
    { statement: 'from "model_image_job_disposal"', values: [1], ...rows },
    {
      statement: 'update "model_image_job_disposal"',
      values: ['job-1'],
      ...rows,
    },
    { statement: 'delete from "model_image_job_disposal"', values: ['job-1'] },
  ]);
  const done = [];
  const { images } = main.createStoredImageServices({
    db,
    storage: { delete: async (key) => done.push(key) },
    generators: {
      scripted: {
        dispose: async (requestId) => {
          done.push(requestId);
          return { kind: 'disposed' };
        },
      },
    },
  });
  await images.drain(
    { rows: 1, budgetMs: 30_000 },
    new AbortController().signal,
  );
  assert.deepEqual(done, ['image-jobs/job-1', 'req-1']);
});
