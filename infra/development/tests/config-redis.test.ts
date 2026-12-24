// Specification tests of the development configuration: the optional Redis service.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { projectName } from '../config/checkout.ts';
import { emit } from '../config/emit.ts';
import { readRole } from '../config/role.ts';
import { setupService } from '../config/services.ts';
import type * as HostIdentity from '../host-identity.ts';
import { ROLES, dbOnly, lines, read } from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const REDIS_DIR = join('.offscreen-dev-runtime', 'redis');

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

function withRedis(): string {
  const dir = dbOnly();
  setupService(dir, 'redis', '16379');
  return dir;
}

test('DEV-15 setupService creates three private role files', () => {
  const dir = withRedis();
  const mode = (name: string) => statSync(join(dir, name)).mode & 0o777;
  for (const name of ['ports', 'probe', 'runtime']) {
    assert.equal(mode(`.env.redis.${name}`), 0o600, name);
  }
  assert.equal(mode(REDIS_DIR), 0o700);
  assert.equal(mode(join(REDIS_DIR, 'users.acl')), 0o444);
  assert.equal(
    read(dir, '.env.redis.ports'),
    `COMPOSE_PROJECT_NAME=${projectName(dir)}\nREDIS_PORT=16379\n`,
  );
});

test('DEV-15 the access list holds hashes only, with the exact grants', () => {
  const dir = withRedis();
  const probe = readRole(dir, 'redisProbe').REDISCLI_AUTH;
  const runtime = new URL(readRole(dir, 'redisRuntime').CACHE_REDIS_URL);
  assert.equal(
    runtime.href,
    `redis://cache:${runtime.password}@127.0.0.1:16379`,
  );
  assert.notEqual(runtime.password, probe);
  assert.equal(
    read(dir, join(REDIS_DIR, 'users.acl')),
    [
      'user default off',
      `user cache on #${sha(runtime.password)} ~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe +psubscribe +punsubscribe +multi +exec +incr +pexpire +pttl`,
      `user probe on #${sha(probe)} -@all +ping`,
      '',
    ].join('\n'),
  );
});

test('redis role emissions carry only their own keys and the runtime role is never in API or Web', () => {
  const dir = withRedis();
  const keys = (role: string) =>
    lines(dir, role).map((entry) => entry.split('=')[0]);
  assert.deepEqual(keys('redisPorts'), ['COMPOSE_PROJECT_NAME', 'REDIS_PORT']);
  assert.deepEqual(keys('redisProbe'), ['REDISCLI_AUTH']);
  assert.deepEqual(keys('redisRuntime'), ['CACHE_REDIS_URL']);
  for (const role of ROLES) {
    assert.doesNotMatch(emit(dir, role), /REDIS/, role);
  }
});
