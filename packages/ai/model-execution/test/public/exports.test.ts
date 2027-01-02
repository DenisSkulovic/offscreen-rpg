// Specification: the public surface (MEX-22).
import assert from 'node:assert/strict';
import * as main from '@offscreen/model-execution';
import * as db from '@offscreen/model-execution/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test } from 'vitest';
import { recordingLogger } from '../fixtures/call-world.js';

test('MEX-22 MEX-170 the main entry exports the services of funded calls; ./db exports the table and its states', () => {
  assert.deepEqual(Object.keys(main).sort(), [
    'RECONCILIATION_BUDGET_MS',
    'createModelExecutionServices',
  ]);
  assert.deepEqual(Object.keys(db).sort(), ['MODEL_CALL_STATES', 'modelCall']);
});

const methods = (service: object) => {
  const prototype: unknown = Object.getPrototypeOf(service);
  return Object.getOwnPropertyNames(prototype);
};
const assertOffers = (service: object, names: readonly string[]) => {
  for (const name of names) {
    assert.ok(methods(service).includes(name), name);
  }
};

test('MEX-22 the services of funded calls are calls, their budget and reconciliation', () => {
  const services = main.createModelExecutionServices({
    db: scriptedDatabase().db,
    usage: fakeUsage().services,
    clock: () => new Date(),
    logger: recordingLogger(),
  });
  assert.deepEqual(Object.keys(services).sort(), [
    'budget',
    'calls',
    'reconciliation',
  ]);
  assertOffers(services.calls, ['runModelCall', 'generateStep', 'listCalls']);
  assertOffers(services.budget, ['settleOpenCalls', 'settleOpenCallsIn']);
});
