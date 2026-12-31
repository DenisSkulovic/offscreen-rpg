// What the modules wire, over the real loaded wiring and role: a refused setting or an
// unreachable Temporal fails the start. Telemetry, the exit and Temporal's connect are stand-ins.
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import { Connection, type ConnectionOptions } from '@temporalio/client';
import { AmqpConnectClient } from '../../src/host/amqp/amqp-connect.client.js';
import { HealthServer } from '../../src/host/health.server.js';
import { StopState } from '../../src/host/stop.state.js';
import { WorkerHostService } from '../../src/host/worker-host.service.js';
import * as hosting from '../../src/hosting.module.js';
import {
  billingEnv,
  database,
  env,
  liveEnv,
  liveWriterRoute,
  scriptedWriterRoute,
} from '../fixtures/env.js';
import { recordingLogger } from '../fixtures/logger.js';

/** Loaded as a file by the role, as a deployment's own is. */
const script = fileURLToPath(new URL('../fixtures/script.ts', import.meta.url));

/**
 * Starts the role of `given`, which must fail after asking for exactly `connections` to Temporal,
 * and returns what it printed to stderr.
 */
async function refusal(
  given: Record<string, string>,
  connections: ConnectionOptions[] = [],
) {
  // No Temporal server answers, as the client reports it once its own attempts are over.
  const connect = vi
    .spyOn(Connection, 'connect')
    .mockRejectedValue(new Error('secret-canary: unreachable'));
  const printed = vi
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  // A case may start twice.
  connect.mockClear();
  printed.mockClear();
  const { logger, lines, records } = recordingLogger();
  const exits: number[] = [];
  await new WorkerHostService(
    () => ({ shutdown: () => Promise.resolve() }),
    new HealthServer(),
    () => Promise.resolve({ ...hosting, createWorkerLogger: () => logger }),
    (code) => exits.push(code),
  ).startProcess(given, new StopState());
  const stderr = printed.mock.calls
    .map((line) => `${line.join(' ')}\n`)
    .join('');
  assert.deepEqual(exits, [1]);
  assert.deepEqual(
    connect.mock.calls,
    connections.map((options) => [options]),
  );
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
    await refusal({ ...env, ...database, WORKER_ROLES: 'secret-canary' }),
    invalid('WORKER_ROLES'),
  );
  assert.equal(await refusal({}), invalid('WORKER_ROLES'));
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
    await refusal({ ...env, ...database, MODELS_SCRIPT_MODULE: script }, [
      { address: env.TEMPORAL_ADDRESS },
    ]),
    '',
  );
});

test('WRK-25 WRK-51: a complete configuration with a live route composes the role', async () => {
  assert.equal(
    await refusal({ ...liveEnv, ...database }, [
      { address: env.TEMPORAL_ADDRESS },
    ]),
    '',
  );
});

test.each([
  {
    mode: 'scripted',
    supplier: 'openrouter',
    given: env,
    route: scriptedWriterRoute,
  },
  {
    mode: 'live',
    supplier: 'scripted',
    given: liveEnv,
    route: liveWriterRoute,
  },
])(
  'WRK-2 MOD-181: a $mode route naming a supplier other than its transport bills through refuses to start',
  async ({ mode, supplier, given, route }) => {
    assert.equal(
      await refusal({
        ...given,
        ...database,
        ...(mode === 'scripted' && { MODELS_SCRIPT_MODULE: script }),
        WRITER_ROUTES: JSON.stringify({ [mode]: { ...route, supplier } }),
      }),
      invalid(
        `WRITER_ROUTES (the ${mode} route: the model names supplier ${supplier}, which its transport does not bill through)`,
      ),
    );
  },
);

test.todo(
  'WRK-54 WRK-55: the role starts agent tracing and its Activities reach the tracer',
);

test('WRK-25 WRK-79 WRK-108: the billing role composes, and fails when no broker answers, naming it', async () => {
  const connect = vi
    .spyOn(AmqpConnectClient.prototype, 'connect')
    .mockRejectedValue(
      Object.assign(new Error('secret-canary'), { code: 'ECONNREFUSED' }),
    );
  const { logger, records } = recordingLogger();
  const exits: number[] = [];
  await new WorkerHostService(
    () => ({ shutdown: () => Promise.resolve() }),
    new HealthServer(),
    () => Promise.resolve({ ...hosting, createWorkerLogger: () => logger }),
    (code) => exits.push(code),
  ).startProcess(billingEnv, new StopState());
  const { failed, role, code } = records().at(-1) ?? {};
  assert.deepEqual(
    { exits, failed, role, code },
    { exits: [1], failed: 'rabbitmq', role: 'billing', code: 'ECONNREFUSED' },
  );
  assert.equal(connect.mock.calls[0]?.[0], billingEnv.RABBITMQ_URL);
  assert.doesNotMatch(JSON.stringify(records()), /secret-?canary/);
});

test('WRK-79: a start that cannot reach Temporal names it', async () => {
  vi.spyOn(Connection, 'connect').mockRejectedValue(
    new Error('secret-canary: unreachable'),
  );
  const { logger, records } = recordingLogger();
  await new WorkerHostService(
    () => ({ shutdown: () => Promise.resolve() }),
    new HealthServer(),
    () => Promise.resolve({ ...hosting, createWorkerLogger: () => logger }),
    () => undefined,
  ).startProcess({ ...liveEnv, ...database }, new StopState());
  assert.equal(records().at(-1)?.failed, 'temporal');
});
