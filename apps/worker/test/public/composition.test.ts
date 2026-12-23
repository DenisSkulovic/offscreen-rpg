// What the modules wire, over the real loaded wiring and role: a refused setting or an
// unreachable Temporal fails the start. Telemetry, the exit and Temporal's connect are stand-ins.
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Connection } from '@temporalio/client';
import { HealthServer } from '../../src/host/health.server.js';
import { WorkerHostService } from '../../src/host/worker-host.service.js';
import * as hosting from '../../src/hosting.module.js';
import { database, env, scriptedWriterRoute } from '../fixtures/env.js';
import { recordingLogger } from '../fixtures/logger.js';

/** Loaded as a file by the role, so it is not compiled. */
const script = fileURLToPath(
  new URL('../../../test/fixtures/script.mjs', import.meta.url),
);

/** No Temporal server answers, as the client reports it once its own attempts are over. */
const connect = mock.method(Connection, 'connect', () =>
  Promise.reject(new Error('secret-canary: unreachable')),
);

/**
 * Starts the role of `given`, which must fail after `connections` attempts to reach Temporal, and
 * returns what it printed to stderr.
 */
async function refusal(given: Record<string, string>, connections = 0) {
  connect.mock.resetCalls();
  const { logger, lines, records } = recordingLogger();
  const printed = mock.method(console, 'error', () => undefined);
  const exits: number[] = [];
  try {
    await new WorkerHostService(
      () => ({ shutdown: () => Promise.resolve() }),
      new HealthServer(),
      () => Promise.resolve({ ...hosting, createWorkerLogger: () => logger }),
      (code) => exits.push(code),
    ).startProcess(given);
  } finally {
    printed.mock.restore();
  }
  const stderr = printed.mock.calls
    .map((call) => `${call.arguments.join(' ')}\n`)
    .join('');
  assert.deepEqual(exits, [1]);
  assert.equal(connect.mock.callCount(), connections);
  assert.deepEqual(
    records().map(({ msg }) => msg),
    ['worker starting', 'worker failed'],
  );
  assert.doesNotMatch(lines.join('') + stderr, /secret-canary/);
  return stderr;
}

const invalid = (name: string) => `Invalid Worker configuration: ${name}\n`;

test('WRK-1 WRK-2: a refused setting stops the start before anything is opened', async () => {
  assert.equal(
    await refusal({ ...env, ...database, WORKER_ROLE: 'secret-canary' }),
    invalid('WORKER_ROLE'),
  );
  assert.match(
    await refusal({}),
    /^Invalid Worker configuration: WORKER_ROLE, /,
  );
});

test('WRK-2 WRK-50: the role names a missing database or script setting', async () => {
  assert.equal(
    await refusal(env),
    'Invalid database configuration: DATABASE_URL\n',
  );
  assert.equal(
    await refusal({ ...env, ...database }),
    invalid('MODELS_SCRIPT_MODULE'),
  );
});

test('WRK-25: a complete configuration composes the role and fails when Temporal is unreachable', async () => {
  assert.equal(
    await refusal({ ...env, ...database, MODELS_SCRIPT_MODULE: script }, 1),
    '',
  );
  assert.deepEqual(connect.mock.calls[0]?.arguments, [
    { address: env.TEMPORAL_ADDRESS },
  ]);
});

test('SP-203: a route naming a supplier other than its transport bills through refuses to start', async () => {
  assert.equal(
    await refusal({
      ...env,
      ...database,
      MODELS_SCRIPT_MODULE: script,
      WRITER_ROUTES: JSON.stringify({
        scripted: { ...scriptedWriterRoute, supplier: 'openrouter' },
      }),
    }),
    'Invalid Worker configuration: WRITER_ROUTES (the scripted route names supplier openrouter, which its transport does not bill through)\n',
  );
});

await test.todo(
  'WRK-54 WRK-55: the role starts agent tracing and its Activities reach the tracer',
);
