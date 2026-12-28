// Specification: the public surface (IMJ-75 to IMJ-77, IMJ-74).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as main from '@offscreen/image-jobs';
import * as db from '@offscreen/image-jobs/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { MemoryObjectStorage } from '@offscreen/object-storage/testing';
import { fakeUsage } from '@offscreen/usage/testing';
import { test } from 'vitest';
import { consumerOf } from '../fixtures/image-job.js';
import { createRequire } from 'node:module';

test('IMJ-75 IMJ-76 IMJ-77 the main entry exports the three factories and the policy constants; ./db exports the tables', () => {
  assert.deepEqual(Object.keys(main).sort(), [
    'DISPOSAL_BUDGET_MS',
    'IMAGE_JOB_LIFETIME_MS',
    'createImageJobRecordServices',
    'createImageJobServices',
    'createStoredImageServices',
  ]);
  assert.deepEqual(Object.keys(db).sort(), [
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

test('IMJ-76 the record services give the records of image jobs', () => {
  const services = main.createImageJobRecordServices({
    db: scriptedDatabase().db,
    clock: () => new Date(),
  });
  assert.deepEqual(Object.keys(services), ['imageJobs']);
  assertOffers(services.imageJobs, [
    'quote',
    'open',
    'listPending',
    'startPending',
    'queueDisposals',
    'read',
  ]);
});

test('IMJ-75 the services of an image job are submission and completion, and stored images are drained', () => {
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

test('IMJ-50 IMJ-80 the failure reasons a job row accepts are the ones the requirement lists', () => {
  const text = readFileSync(
    resolve(import.meta.dirname, '../../REQUIREMENTS.md'),
    'utf8',
  );
  const line = text.split('\n').find((l) => l.startsWith('- **IMJ-50**')) ?? '';
  const listed = [...line.matchAll(/`([a-z_]+)`/gu)].map((m) => m[1]);
  assert.ok(listed.length > 0);
  assert.deepEqual(
    [...db.modelImageJob.failure.enumValues].sort(),
    listed.sort(),
  );
});

const entry = (name: string): object => {
  const loaded: unknown = createRequire(import.meta.url)(
    `@offscreen/image-jobs/${name}`,
  );
  assert.ok(typeof loaded === 'object' && loaded !== null);
  return loaded;
};

test('IMJ-74 ./workflows exports the image job’s Workflow alone, and ./worker its Activities and its start', () => {
  assert.deepEqual(Object.keys(entry('workflows')), ['imageJobWorkflow']);
  assert.deepEqual(Object.keys(entry('worker')).sort(), [
    'ImageJobWorkflowClient',
    'createImageJobActivities',
  ]);
});
