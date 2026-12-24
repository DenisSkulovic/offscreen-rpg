// Specification tests of the development configuration: the optional Phoenix service and the agent tracing projection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { setupService } from '../config/services.mjs';
import { projectName } from '../config/checkout.mjs';
import { setupHost } from '../config/host.mjs';
import { setupPlay } from '../config/play.mjs';
import { SENTINEL, emit } from '../config/emit.mjs';
import { readRole } from '../config/role.mjs';
import { checkout, dbOnly, lines, options, write } from './config.fixture.mjs';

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

test('phoenix setup is exclusive and refuses any partial state', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const portsBefore = readFileSync(join(dir, PHOENIX_PORTS), 'utf8');
  const secretsBefore = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  assert.throws(
    () => setupService(dir, 'phoenix', { port: '16007' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(dir, PHOENIX_PORTS), 'utf8'), portsBefore);
  assert.equal(readFileSync(join(dir, PHOENIX_SECRETS), 'utf8'), secretsBefore);
  for (const [planted, other] of [
    [PHOENIX_PORTS, PHOENIX_SECRETS],
    [PHOENIX_SECRETS, PHOENIX_PORTS],
  ]) {
    const fresh = dbOnly();
    write(fresh, planted, 'X=1\n');
    assert.throws(
      () => setupService(fresh, 'phoenix', { port: '16006' }),
      /already exists/,
    );
    assert.ok(!existsSync(join(fresh, other)), other);
  }
});

test('phoenix port grammar and collisions with base, optional metadata and worker health refuse before writing', () => {
  const dir = dbOnly();
  for (const bad of [
    '1023',
    '65536',
    '016006',
    ' 16006',
    '16006x',
    '',
    undefined,
    '3100',
    '3101',
    '15432',
  ]) {
    assert.throws(
      () => setupService(dir, 'phoenix', { port: bad }),
      undefined,
      String(bad),
    );
  }
  const project = projectName(dir);
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=16379\n`,
  );
  assert.throws(
    () => setupService(dir, 'phoenix', { port: '16379' }),
    /other optional/,
  );
  assert.ok(!existsSync(join(dir, PHOENIX_PORTS)));
  assert.ok(!existsSync(join(dir, PHOENIX_SECRETS)));
  setupService(dir, 'phoenix', { port: '16006' });
  const withRedis = dbOnly();
  setupService(withRedis, 'redis', { port: '16380' });
  assert.throws(
    () => setupService(withRedis, 'phoenix', { port: '16380' }),
    /other optional/,
  );
  const playDir = checkout();
  setupHost(playDir, options('4110', '4111', '15452'));
  setupService(playDir, 'redis', { port: '16481' });
  setupService(playDir, 'temporal', { port: '17435', uiPort: '18435' });
  setupService(playDir, 'objects', { port: '18535' });
  setupPlay(playDir, '19634');
  assert.throws(
    () => setupService(playDir, 'phoenix', { port: '19634' }),
    /worker health/,
  );
  setupService(playDir, 'phoenix', { port: '16006' });
  assert.throws(() => setupPlay(playDir, '16006'), /other ports/);
});

test('phoenix admission and role validation refuse foreign, malformed or unsafe state without echoing secrets', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  assert.ok(
    emit(dir, 'phoenixPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  const project = projectName(dir);
  const portsBody = (p, portValue) =>
    `COMPOSE_PROJECT_NAME=${p}\nPHOENIX_PORT=${portValue}\n`;
  write(dir, PHOENIX_PORTS, portsBody('offscreen-0000000000000000', 16006));
  assert.throws(() => readRole(dir, 'phoenixPorts'), /does not match/);
  write(dir, PHOENIX_PORTS, portsBody(project, 3100));
  assert.throws(() => readRole(dir, 'phoenixPorts'), /base port/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  const secrets = readFileSync(join(dir, PHOENIX_SECRETS), 'utf8');
  const signing = /PHOENIX_SECRET=([a-z0-9]+)/.exec(secrets)[1];
  const refuseEmit = (pattern) => {
    assert.throws(() => emit(dir, 'phoenixPorts', { admit: true }), pattern);
    assert.throws(
      () => emit(dir, 'phoenixPorts', { admit: true }),
      (error) => !error.message.includes(signing),
    );
  };
  write(
    dir,
    PHOENIX_SECRETS,
    'PHOENIX_SECRET=short\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n',
  );
  refuseEmit(/malformed/);
  write(
    dir,
    PHOENIX_SECRETS,
    `PHOENIX_SECRET=${'a'.repeat(32)}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=short\n`,
  );
  refuseEmit(/malformed/);
  const duplicate = `${'a'.repeat(42)}1`;
  write(
    dir,
    PHOENIX_SECRETS,
    `PHOENIX_SECRET=${duplicate}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=${duplicate}\n`,
  );
  refuseEmit(/independent/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  write(dir, PHOENIX_SECRETS, secrets);
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=16006\n`,
  );
  refuseEmit(/another optional port/);
  write(dir, PHOENIX_PORTS, portsBody(project, 16006));
  chmodSync(join(dir, PHOENIX_PORTS), 0o644);
  assert.throws(() => emit(dir, 'phoenixPorts'), /0600|group or others/);
  const linked = dbOnly();
  setupService(linked, 'phoenix', { port: '16007' });
  rmSync(join(linked, PHOENIX_PORTS));
  symlinkSync(join(dir, PHOENIX_PORTS), join(linked, PHOENIX_PORTS));
  assert.throws(() => readRole(linked, 'phoenixPorts'), /regular file/);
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

test('agent tracing ingest refuses malformed, duplicate, symlink or unsafe files without echoing the key', () => {
  const dir = dbOnly();
  setupService(dir, 'phoenix', { port: '16006' });
  const key = 'b'.repeat(43);
  const refuse = (body, pattern) => {
    write(dir, PHOENIX_INGEST, body);
    chmodSync(join(dir, PHOENIX_INGEST), 0o600);
    assert.throws(
      () => emit(dir, 'agentTracingClient'),
      (error) => pattern.test(error.message) && !error.message.includes(key),
    );
  };
  refuse('PHOENIX_API_KEY=\n', /malformed|must not be empty/);
  refuse(`PHOENIX_API_KEY=${'x'.repeat(513)}\n`, /malformed/);
  refuse('PHOENIX_API_KEY=has space\n', /literal/);
  refuse(`PHOENIX_API_KEY=${key}\nEXTRA=1\n`, /literal|expected keys/);
  refuse(`PHOENIX_API_KEY=${key}\nPHOENIX_API_KEY=other\n`, /repeat/);
  chmodSync(join(dir, PHOENIX_INGEST), 0o644);
  assert.throws(() => emit(dir, 'agentTracingClient'), /0600|group or others/);
  const linked = dbOnly();
  setupService(linked, 'phoenix', { port: '16007' });
  write(linked, PHOENIX_INGEST, `PHOENIX_API_KEY=${key}\n`);
  chmodSync(join(linked, PHOENIX_INGEST), 0o600);
  rmSync(join(dir, PHOENIX_INGEST));
  symlinkSync(join(linked, PHOENIX_INGEST), join(dir, PHOENIX_INGEST));
  assert.throws(() => emit(dir, 'agentTracingClient'), /regular file/);
});
