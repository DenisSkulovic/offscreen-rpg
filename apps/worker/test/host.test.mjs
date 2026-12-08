import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createLogger } from '@offscreen/observability';
import { ConfigurationError } from '../dist/config/env.schema.js';
import { hostWorker } from '../dist/host.js';

/** Runs the host with captured log records, stderr and the order of its last steps. */
async function host(t, work) {
  const records = [];
  const logger = createLogger(
    { serviceName: 'game-worker' },
    { write: (line) => records.push(JSON.parse(line)) },
  );
  const stderr = t.mock.method(globalThis.console, 'error', () => {});
  const steps = [];
  await hostWorker(
    logger,
    work,
    async () => {
      await setImmediate();
      steps.push('telemetry shut down');
    },
    () => steps.push('terminate'),
  );
  return {
    records,
    steps,
    stderr: stderr.mock.calls.map((call) => call.arguments),
  };
}

const levelsAndMessages = (records) =>
  records.map(({ level, msg }) => [level, msg]);

test('a settled role records fixed text and shuts telemetry down once', async (t) => {
  const { records, steps, stderr } = await host(t, async (log) => {
    log('secret-message', new Error('secret-error'));
  });
  assert.deepEqual(levelsAndMessages(records), [
    ['info', 'worker starting'],
    ['error', 'worker diagnostic'],
    ['info', 'worker stopped'],
  ]);
  for (const record of records)
    assert.deepEqual(Object.keys(record).sort(), [
      'level',
      'msg',
      'service',
      'time',
    ]);
  assert.deepEqual(steps, ['telemetry shut down']);
  assert.deepEqual(stderr, []);
});

test('a failed role shuts telemetry down before terminating', async (t) => {
  const error = Object.assign(new Error('secret-message'), {
    name: 'secret-name',
    stack: 'secret-stack',
    detail: 'secret-property',
  });
  const { records, steps, stderr } = await host(t, async () => {
    throw error;
  });
  assert.deepEqual(levelsAndMessages(records), [
    ['info', 'worker starting'],
    ['error', 'worker failed'],
  ]);
  assert.deepEqual(steps, ['telemetry shut down', 'terminate']);
  assert.deepEqual(stderr, []);
  assert.doesNotMatch(JSON.stringify(records), /secret-/);
});

test('a configuration refusal is printed locally and not logged', async (t) => {
  const { records, stderr } = await host(t, async () => {
    throw new ConfigurationError('Invalid Worker configuration: WORKER_ROLE');
  });
  assert.deepEqual(stderr, [['Invalid Worker configuration: WORKER_ROLE']]);
  assert.doesNotMatch(JSON.stringify(records), /WORKER_ROLE/);
});
