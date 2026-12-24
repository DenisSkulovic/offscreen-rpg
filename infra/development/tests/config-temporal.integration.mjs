// Specification tests of the development configuration: the optional Temporal dev server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setupHost } from '../config/host.mjs';
import { setupService } from '../config/services.mjs';
import { projectName } from '../config/checkout.mjs';
import { SENTINEL, emit } from '../config/emit.mjs';
import { readRole } from '../config/role.mjs';
import { checkout, dbOnly, lines, options, write } from './config.fixture.mjs';

const TEMPORAL_FILE = '.env.temporal.ports';

test('temporal setup writes only a private project-bound ports file with no secret material', () => {
  const dir = checkout();
  setupHost(dir, options());
  const project = setupService(dir, 'temporal', {
    port: '17233',
    uiPort: '18233',
  });
  assert.equal(project, projectName(dir));
  assert.equal(statSync(join(dir, TEMPORAL_FILE)).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(join(dir, TEMPORAL_FILE), 'utf8'),
    `COMPOSE_PROJECT_NAME=${project}\nTEMPORAL_PORT=17233\nTEMPORAL_UI_PORT=18233\n`,
  );
  assert.ok(!existsSync(join(dir, '.offscreen-dev-runtime', 'redis')));
  assert.deepEqual(
    lines(dir, 'temporalPorts').map((entry) => entry.split('=')[0]),
    ['COMPOSE_PROJECT_NAME', 'TEMPORAL_PORT', 'TEMPORAL_UI_PORT'],
  );
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  for (const role of ['api', 'web', 'compose', 'postgres', 'migrate'])
    for (const entry of lines(dir, role))
      assert.ok(!/TEMPORAL/.test(entry), `${role} ${entry}`);
});

test('temporal setup is exclusive and never overwrites or adopts an existing file', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  const before = readFileSync(join(dir, TEMPORAL_FILE), 'utf8');
  assert.throws(
    () => setupService(dir, 'temporal', { port: '17234', uiPort: '18234' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(dir, TEMPORAL_FILE), 'utf8'), before);
  const planted = dbOnly();
  write(planted, TEMPORAL_FILE, 'X=1\n');
  assert.throws(
    () => setupService(planted, 'temporal', { port: '17233', uiPort: '18233' }),
    /already exists/,
  );
  assert.equal(readFileSync(join(planted, TEMPORAL_FILE), 'utf8'), 'X=1\n');
});

test('temporal ports must be two distinct canonical ports that avoid base and optional metadata', () => {
  const dir = dbOnly();
  const project = projectName(dir);
  const bad = [
    ['1023', '18233'],
    ['17233', '65536'],
    ['017233', '18233'],
    ['17233', ' 18233'],
    ['17233', '18233x'],
    ['', '18233'],
    ['17233', ''],
    [undefined, '18233'],
    ['17233', undefined],
    ['17233', '17233'],
    ['3100', '18233'],
    ['17233', '3101'],
    ['15432', '18233'],
  ];
  for (const [port, uiPort] of bad)
    assert.throws(
      () => setupService(dir, 'temporal', { port, uiPort }),
      undefined,
      `${port} ${uiPort}`,
    );
  write(
    dir,
    '.env.objects.ports',
    `COMPOSE_PROJECT_NAME=${project}\nOBJECT_STORAGE_PORT=18333\n`,
  );
  setupService(dbOnly(), 'redis', { port: '16379' });
  const withRedis = dbOnly();
  setupService(withRedis, 'redis', { port: '16379' });
  for (const [port, uiPort] of [
    ['18333', '18233'],
    ['17233', '18333'],
  ])
    assert.throws(
      () => setupService(dir, 'temporal', { port, uiPort }),
      /other optional/,
    );
  for (const [port, uiPort] of [
    ['16379', '18233'],
    ['17233', '16379'],
  ])
    assert.throws(
      () => setupService(withRedis, 'temporal', { port, uiPort }),
      /other optional/,
    );
  assert.ok(!existsSync(join(dir, TEMPORAL_FILE)));
  assert.ok(!existsSync(join(withRedis, TEMPORAL_FILE)));
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
});

test('redis setup and admission refuse a configured temporal port and vice versa, without self-collision', () => {
  const dir = dbOnly();
  setupService(dir, 'temporal', { port: '17233', uiPort: '18233' });
  for (const taken of ['17233', '18233'])
    assert.throws(
      () => setupService(dir, 'redis', { port: taken }),
      /other optional/,
    );
  setupService(dir, 'redis', { port: '16379' });
  assert.ok(emit(dir, 'redisPorts', { admit: true }).endsWith(`${SENTINEL}\0`));
  assert.ok(
    emit(dir, 'temporalPorts', { admit: true }).endsWith(`${SENTINEL}\0`),
  );
  // A later conflicting redis port file is caught at temporal admission.
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nREDIS_PORT=18233\n`,
  );
  assert.throws(
    () => emit(dir, 'temporalPorts', { admit: true }),
    /another optional port/,
  );
  assert.ok(emit(dir, 'temporalPorts').endsWith(`${SENTINEL}\0`));
});

test('temporal role validation refuses foreign project, equal or base-colliding ports and loose mode', () => {
  const dir = dbOnly();
  const project = projectName(dir);
  const body = (p, a, b) =>
    `COMPOSE_PROJECT_NAME=${p}\nTEMPORAL_PORT=${a}\nTEMPORAL_UI_PORT=${b}\n`;
  write(dir, TEMPORAL_FILE, body('offscreen-0000000000000000', 17233, 18233));
  assert.throws(() => readRole(dir, 'temporalPorts'), /does not match/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 17233));
  assert.throws(() => readRole(dir, 'temporalPorts'), /must differ/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 3100));
  assert.throws(() => readRole(dir, 'temporalPorts'), /base port/);
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, `${body(project, 17233, 18233)}EXTRA=1\n`);
  assert.throws(() => readRole(dir, 'temporalPorts'));
  rmSync(join(dir, TEMPORAL_FILE));
  write(dir, TEMPORAL_FILE, body(project, 17233, 18233));
  chmodSync(join(dir, TEMPORAL_FILE), 0o644);
  assert.throws(() => emit(dir, 'temporalPorts'), /0600|group or others/);
});

test('malformed unrelated optional metadata blocks only temporal setup, never DB-only reads', () => {
  const dir = dbOnly();
  write(dir, '.env.objects.ports', 'garbage\n');
  for (const role of ['compose', 'postgres', 'migrate'])
    assert.ok(emit(dir, role).endsWith(`${SENTINEL}\0`), role);
  assert.throws(() =>
    setupService(dir, 'temporal', { port: '17233', uiPort: '18233' }),
  );
  assert.ok(!existsSync(join(dir, TEMPORAL_FILE)));
});
