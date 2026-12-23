// Specification: the public surface (MEX-22).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

// The package is CommonJS: read it with require to see only its own names.
const require = createRequire(import.meta.url);
const main = require('@offscreen/model-execution');
const db = require('@offscreen/model-execution/db');

test('MEX-22 the main entry exports the services of funded calls and the image job; ./db exports the tables', () => {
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

const methods = (service) =>
  Object.getOwnPropertyNames(Object.getPrototypeOf(service));
const assertOffers = (service, names) => {
  for (const name of names) {
    assert.ok(methods(service).includes(name), name);
  }
};

test('MEX-22 the services of funded calls are calls, their budget, reconciliation and the image job records', () => {
  const services = main.createModelExecutionServices({
    db: {},
    usage: {},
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
    'queueDisposals',
    'read',
  ]);
});

test('MEX-22 the services of an image job are submission and completion, and stored images are drained', () => {
  const hook = () => undefined;
  const parts = { db: {}, generators: {}, storage: {} };
  const job = main.createImageJobServices({
    ...parts,
    usage: {},
    clock: () => new Date(),
    consumer: {
      lock: hook,
      admit: hook,
      prompt: hook,
      finish: hook,
      notify: hook,
    },
  });
  assert.deepEqual(Object.keys(job).sort(), ['completion', 'submission']);
  assertOffers(job.submission, ['authorize', 'submit', 'status']);
  assertOffers(job.completion, ['cancel', 'finish']);
  const stored = main.createStoredImageServices(parts);
  assert.deepEqual(Object.keys(stored), ['images']);
  assertOffers(stored.images, ['drain']);
});

test('MEX-45 the failure reasons a job row accepts are the ones the requirement lists', () => {
  const text = readFileSync(
    new URL('../../REQUIREMENTS.md', import.meta.url),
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
