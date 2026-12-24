// Specification tests of the development configuration: the optional Temporal dev server.
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { SENTINEL, emit } from '../config/emit.ts';
import { setupService } from '../config/services.ts';
import type * as HostIdentity from '../host-identity.ts';
import { ROLES, dbOnly, lines, read, write } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const TEMPORAL_FILE = '.env.temporal.ports';

const admitted = (dir: string, role: string) =>
  emit(dir, role, { admit: true }).endsWith(`${SENTINEL}\0`);

function withTemporal(): string {
  const dir = dbOnly();
  setupService(dir, 'temporal', '17233', '18233');
  return dir;
}

test('temporal setup writes only a private project-bound ports file with no secret material', () => {
  const dir = withTemporal();
  assert.equal(statSync(join(dir, TEMPORAL_FILE)).mode & 0o777, 0o600);
  assert.equal(
    read(dir, TEMPORAL_FILE),
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nTEMPORAL_PORT=17233\nTEMPORAL_UI_PORT=18233\n`,
  );
  assert.ok(!existsSync(join(dir, '.offscreen-dev-runtime')));
});

test('the temporal ports reach their own role alone', () => {
  const dir = withTemporal();
  assert.deepEqual(lines(dir, 'temporalPorts'), [
    `COMPOSE_PROJECT_NAME=${projectName(dir)}`,
    'TEMPORAL_PORT=17233',
    'TEMPORAL_UI_PORT=18233',
  ]);
  for (const role of ROLES) {
    assert.doesNotMatch(emit(dir, role), /TEMPORAL/, role);
  }
});

test.each(['17233', '18233'])(
  'redis setup refuses the configured temporal port %s',
  (taken) => {
    assert.throws(
      () => setupService(withTemporal(), 'redis', taken),
      /other optional/,
    );
  },
);

test('redis and temporal are admitted beside each other, without self-collision', () => {
  const dir = withTemporal();
  setupService(dir, 'redis', '16379');
  assert.ok(admitted(dir, 'redisPorts'));
  assert.ok(admitted(dir, 'temporalPorts'));
});

test('temporal admission refuses a port that a later redis file took', () => {
  const dir = withTemporal();
  write(
    dir,
    '.env.redis.ports',
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nREDIS_PORT=18233\n`,
  );
  assert.throws(() => admitted(dir, 'temporalPorts'), /another optional port/);
  assert.ok(emit(dir, 'temporalPorts').endsWith(`${SENTINEL}\0`));
});
