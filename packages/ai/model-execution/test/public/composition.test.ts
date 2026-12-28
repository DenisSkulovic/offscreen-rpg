// Specification: what the factory passes on to the services it connects (MEX-2, MEX-55), through the
// built package.
import assert from 'node:assert/strict';
import {
  createModelExecutionServices,
  type StepInvoker,
} from '@offscreen/model-execution';
import { scriptedDatabase } from '@offscreen/db/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test } from 'vitest';
import { inputOf, recordingLogger } from '../fixtures/call-world.js';

const signal = () => new AbortController().signal;

test('MEX-55 the suppliers are reconciled as the application passes them', async () => {
  const usage = fakeUsage();
  const services = createModelExecutionServices({
    db: scriptedDatabase().db,
    usage: usage.services,
    clock: () => new Date(),
    logger: recordingLogger(),
    suppliers: [
      {
        supplier: 'openrouter',
        resolveCharge: () => assert.fail('nothing is due'),
      },
    ],
  });
  await services.reconciliation.reconcileCosts(
    { rows: 1, budgetMs: 30_000 },
    signal(),
  );
  assert.deepEqual(
    usage.inputsOf('claimReconciliations').map(({ provider }) => provider),
    ['openrouter'],
  );
});

test('MEX-2 the database and the clock reach the services of a call as passed', async () => {
  const late = new Date('2030-01-01T00:00:00.000Z');
  const { db } = scriptedDatabase([
    { statement: 'select "scope_id" from "model_call"', values: ['op'] },
    { statement: 'from "model_call" where', values: ['op'] },
  ]);
  const clock = () => late;
  const usage = fakeUsage().services;
  const unused: StepInvoker = {
    prepareWire: () => assert.fail('nothing is prepared'),
    invoke: () => assert.fail('nothing is sent'),
  };
  const logger = recordingLogger();
  const calls = createModelExecutionServices({ db, usage, clock, logger });
  assert.deepEqual(
    await calls.calls.runModelCall(
      unused,
      inputOf([], {
        operationId: 'op',
        deadline: new Date('2029-01-01T00:00:00.000Z'),
      }),
    ),
    { kind: 'failed', reason: 'deadline' },
  );
});

test('MEX-208 the logger the application gives is the one the services write to', async () => {
  const logger = recordingLogger();
  const services = createModelExecutionServices({
    db: scriptedDatabase().db,
    usage: fakeUsage().services,
    clock: () => new Date(),
    logger,
  });
  await services.budget.recordEffect('attempt-1', 'gen-1');
  assert.deepEqual(logger.error.mock.calls, [
    [
      { usageAttemptId: 'attempt-1' },
      'model call early provider id not recorded',
    ],
  ]);
});
