// Specification tests of the development configuration: the optional Phoenix service and the agent tracing projection.
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { setupService } from '../config/services.ts';
import { dbOnly, lines, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);

const PHOENIX_PORTS = '.env.phoenix.ports';

const PHOENIX_SECRETS = '.env.phoenix';

test('DEV-7 DEV-34 phoenix setup writes a project-bound ports file and private auth secrets', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'phoenix', '16006');
  assert.equal(project, projectName(dir));
  assert.equal(
    read(dir, PHOENIX_PORTS),
    `COMPOSE_PROJECT_NAME=${project}\nPHOENIX_PORT=16006\n`,
  );
  const [, signing, admin] =
    /^PHOENIX_SECRET=([a-z0-9]{64})\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=([A-Za-z0-9_-]{43})\n$/.exec(
      read(dir, PHOENIX_SECRETS),
    ) ?? [];
  assert.ok(signing !== undefined && admin !== undefined);
  assert.notEqual(signing, admin);
  for (const name of [PHOENIX_PORTS, PHOENIX_SECRETS]) {
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  }
});

test('DEV-7 the ports role carries the project and the port, and no secret', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'phoenix', '16006');
  assert.deepEqual(lines(dir, 'phoenixPorts'), [
    `COMPOSE_PROJECT_NAME=${project}`,
    'PHOENIX_PORT=16006',
  ]);
});

test('OBP-11 the tracing projection is the configured Phoenix port and the ingest key, never through the worker role', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', '16006');
  const key = 'a'.repeat(43);
  write(dir, '.env.phoenix.ingest', `PHOENIX_API_KEY=${key}\n`);
  assert.deepEqual(lines(dir, 'agentTracingClient'), [
    'AGENT_TRACING_ENDPOINT=http://127.0.0.1:16006/v1/traces',
    `AGENT_TRACING_API_KEY=${key}`,
  ]);
  assert.throws(() => lines(dir, 'worker'), /\.env\.play is missing/);
});
