import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '@offscreen/observability';
import { ConfigurationError } from '../dist/config/env.errors.js';
import { WorkerHostService } from '../dist/host/worker-host.service.js';
import {
  settledComposition,
  telemetry,
  unlistened,
} from './fixtures/composition.mjs';

/** Runs the host, with `work` as what composing its role does; captures records and stderr. */
async function host(t, work) {
  const records = [];
  const logger = createLogger(
    { serviceName: 'game-worker' },
    { write: (line) => records.push(JSON.parse(line)) },
  );
  const stderr = t.mock.method(globalThis.console, 'error', () => {
    void 0;
  });
  const exits = [];
  await new WorkerHostService(
    telemetry,
    unlistened,
    async () =>
      settledComposition({
        logger,
        createRole: (_env, _settings, log, attemptEnded) =>
          work(log, attemptEnded),
      }),
    (code) => exits.push(code),
  ).startProcess({});
  return {
    succeeded: exits.length === 0,
    records,
    stderr: stderr.mock.calls.map((call) => call.arguments),
  };
}

const levelsAndMessages = (records) =>
  records.map(({ level, msg }) => [level, msg]);

test('WRK-34 WRK-35 WRK-36: a settled role records fixed text and succeeds', async (t) => {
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

test('WRK-34 WRK-35: a failed role reports failure without anything from its error', async (t) => {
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

test('WRK-2 WRK-35: a configuration refusal is printed locally and not logged', async (t) => {
  const { records, stderr } = await host(t, async () => {
    throw new ConfigurationError('Invalid Worker configuration: WORKER_ROLE');
  });
  assert.deepEqual(stderr, [['Invalid Worker configuration: WORKER_ROLE']]);
  assert.doesNotMatch(JSON.stringify(records), /WORKER_ROLE/);
});

test('WRK-36: declared role messages keep their text and others become worker diagnostic', async (t) => {
  const known = [
    'database connection error',
    'redis error',
    'redis connection error',
    'agent_tracing_config_invalid',
    'agent_tracing_span_rejected',
    'agent_tracing_shutdown_failed',
    'agent_tracing_start_failed',
  ];
  const { records } = await host(t, async (log) => {
    for (const message of known) log(message, new Error('secret-error'));
    log('redis error: secret-suffix');
  });
  assert.deepEqual(levelsAndMessages(records.slice(1, -1)), [
    ...known.map((message) => ['error', message]),
    ['error', 'worker diagnostic'],
  ]);
  assert.doesNotMatch(JSON.stringify(records), /secret-/);
});

test('WRK-64: each attempt-end report is one record with exactly its fields, warn unless published', async (t) => {
  const identity = {
    storyId: '6f1b3c1e-1111-4222-8333-444455556666',
    attemptId: '6f1b3c1e-7777-4222-8333-444455556666',
    stepKind: 'opening',
    mode: 'scripted',
  };
  const { records } = await host(t, async (_log, ended) => {
    ended({ ...identity, outcome: 'published' });
    ended({ ...identity, outcome: 'failed', reason: 'model_failure' });
  });
  const written = records.slice(1, -1).map((record) => {
    const kept = { ...record };
    delete kept.service;
    delete kept.time;
    return kept;
  });
  const record = (level, fields) => ({
    level,
    msg: 'story attempt ended',
    ...identity,
    ...fields,
  });
  assert.deepEqual(written, [
    record('info', { outcome: 'published' }),
    record('warn', { outcome: 'failed', reason: 'model_failure' }),
  ]);
});
