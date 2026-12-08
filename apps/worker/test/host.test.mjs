import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '@offscreen/observability';
import { ConfigurationError } from '../dist/config/env.schema.js';
import { hostWorker } from '../dist/host.js';

/** Runs the host with captured log records and stderr. */
async function host(t, work) {
  const records = [];
  const logger = createLogger(
    { serviceName: 'game-worker' },
    { write: (line) => records.push(JSON.parse(line)) },
  );
  const stderr = t.mock.method(globalThis.console, 'error', () => {});
  const succeeded = await hostWorker(logger, work);
  return {
    succeeded,
    records,
    stderr: stderr.mock.calls.map((call) => call.arguments),
  };
}

const levelsAndMessages = (records) =>
  records.map(({ level, msg }) => [level, msg]);

test('a settled role records fixed text and succeeds', async (t) => {
  const { succeeded, records, stderr } = await host(t, async (log) => {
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
  assert.equal(succeeded, true);
  assert.deepEqual(stderr, []);
});

test('a failed role reports failure without anything from its error', async (t) => {
  const error = Object.assign(new Error('secret-message'), {
    name: 'secret-name',
    stack: 'secret-stack',
    detail: 'secret-property',
  });
  const { succeeded, records, stderr } = await host(t, async () => {
    throw error;
  });
  assert.deepEqual(levelsAndMessages(records), [
    ['info', 'worker starting'],
    ['error', 'worker failed'],
  ]);
  assert.equal(succeeded, false);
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
