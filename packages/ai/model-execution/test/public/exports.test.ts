// Specification: the public surface (MEX-22).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as main from '@offscreen/model-execution';
import * as db from '@offscreen/model-execution/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test } from 'vitest';
import { consumerOf } from '../fixtures/image-job.js';
import { createRequire } from 'node:module';

test('MEX-22 MEX-170 MEX-171 the main entry exports the services of funded calls and the image job; ./db exports the tables', () => {
  assert.deepEqual(Object.keys(main).sort(), [
    'DISPOSAL_BUDGET_MS',
    'IMAGE_JOB_LIFETIME_MS',
    'RECONCILIATION_BUDGET_MS',
    'createImageJobServices',
    'createModelExecutionServices',
    'createStoredImageServices',
  ]);
  assert.deepEqual(Object.keys(db).sort(), [
    'modelCall',
    'modelImageJob',
    'modelImageJobDisposal',
  ]);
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

test('MEX-22 MEX-172 the services of funded calls are calls, their budget, reconciliation and the image job records', () => {
  const services = main.createModelExecutionServices({
    db: scriptedDatabase().db,
    usage: fakeUsage().services,
    clock: () => new Date(),
  });
  assert.deepEqual(Object.keys(services).sort(), [
    'budget',
    'calls',
    'imageJobs',
    'reconciliation',
  ]);
  assertOffers(services.calls, ['runModelCall', 'generateStep']);
  assertOffers(services.budget, ['settleOpenCalls', 'settleOpenCallsIn']);
  assertOffers(services.imageJobs, [
    'quote',
    'open',
    'listPending',
    'startPending',
    'queueDisposals',
    'read',
  ]);
});

test('MEX-171 the services of an image job are submission and completion, and stored images are drained', () => {
  const parts = {
    db: scriptedDatabase().db,
    generators: {},
    storage: new MemoryObjectStorage(),
  };
  const job = main.createImageJobServices({
    ...parts,
    usage: fakeUsage().services,
    clock: () => new Date(),
    consumer: consumerOf().consumer,
  });
  assert.deepEqual(Object.keys(job).sort(), ['completion', 'submission']);
  assertOffers(job.submission, ['authorize', 'submit', 'status']);
  assertOffers(job.completion, ['cancel', 'finish']);
  const stored = main.createStoredImageServices(parts);
  assert.deepEqual(Object.keys(stored).sort(), ['images']);
  assertOffers(stored.images, ['drain']);
});

test('MEX-45 MEX-183 the failure reasons a job row accepts are the ones the requirement lists', () => {
  const text = readFileSync(
    resolve(import.meta.dirname, '../../REQUIREMENTS.md'),
    'utf8',
  );
  const line = text.split('\n').find((l) => l.startsWith('- **MEX-45**')) ?? '';
  const listed = [...line.matchAll(/`([a-z_]+)`/gu)].map((m) => m[1]);
  assert.ok(listed.length > 0);
  assert.deepEqual(
    [...db.modelImageJob.failure.enumValues].sort(),
    listed.sort(),
  );
});

const entry = (name: string): object => {
  const loaded: unknown = createRequire(import.meta.url)(
    `@offscreen/model-execution/${name}`,
  );
  assert.ok(typeof loaded === 'object' && loaded !== null);
  return loaded;
};

test('MEX-205 ./workflows exports the image job’s Workflow alone, and ./worker its Activities and its start', () => {
  assert.deepEqual(Object.keys(entry('workflows')), ['imageJobWorkflow']);
  assert.deepEqual(Object.keys(entry('worker')).sort(), [
    'ImageJobWorkflowClient',
    'createImageJobActivities',
  ]);
});
