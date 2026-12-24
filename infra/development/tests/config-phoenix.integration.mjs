// Specification tests of the development configuration: the optional Phoenix service and the agent tracing projection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setupService } from '../config/services.mjs';
import { projectName } from '../config/checkout.mjs';
import { dbOnly, lines, write } from './config.fixture.mjs';

const PHOENIX_PORTS = '.env.phoenix.ports';

const PHOENIX_SECRETS = '.env.phoenix';

test('phoenix setup writes a project-bound ports file and private auth secrets', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'phoenix', { port: '16006' });
  assert.equal(project, projectName(dir));
  assert.equal(
    readFileSync(join(dir, PHOENIX_PORTS), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nPHOENIX_PORT=16006\n`,
  );
  const secrets = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  assert.match(
    secrets,
    /^PHOENIX_SECRET=[a-z0-9]{64}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=[A-Za-z0-9_-]{43}\n$/,
  );
  const signing = /PHOENIX_SECRET=([a-z0-9]+)/.exec(secrets)[1];
  const admin = /PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=([A-Za-z0-9_-]+)/.exec(
    secrets,
  )[1];
  assert.notEqual(signing, admin);
  for (const name of [PHOENIX_PORTS, PHOENIX_SECRETS])
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  assert.deepEqual(
    lines(dir, 'phoenixPorts').map((entry) => entry.split('=')[0]),
    ['COMPOSE_PROJECT_NAME', 'PHOENIX_PORT'],
  );
  const emitted = lines(dir, 'phoenixPorts').join('\n');
  assert.ok(!emitted.includes(signing));
  assert.ok(!emitted.includes(admin));
  assert.ok(!/PHOENIX_SECRET|ADMIN_INITIAL/.test(emitted));
});

const PHOENIX_INGEST = '.env.phoenix.ingest';

test('OBP-11 the tracing projection is the configured Phoenix port and the ingest key, never through the worker role', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const key = 'a'.repeat(43);
  write(dir, PHOENIX_INGEST, `PHOENIX_API_KEY=${key}\n`);
  chmodSync(join(dir, PHOENIX_INGEST), 0o600);
  assert.deepEqual(lines(dir, 'agentTracingClient'), [
    'AGENT_TRACING_ENDPOINT=http://127.0.0.1:16006/v1/traces',
    `AGENT_TRACING_API_KEY=${key}`,
  ]);
  assert.throws(() => lines(dir, 'worker'), /readable regular file/);
});
