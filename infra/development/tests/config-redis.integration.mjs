// Specification tests of the development configuration: the optional Redis service.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { setupService } from '../config/services.mjs';
import { projectName } from '../config/checkout.mjs';
import { readRole } from '../config/role.mjs';
import { setupHost } from '../config/host.mjs';
import { checkout, dbOnly, lines, options } from './config.fixture.mjs';

const REDIS_FILES = [
  '.env.redis.ports',
  '.env.redis.probe',
  '.env.redis.runtime',
];

const sha = (text) => createHash('sha256').update(text).digest('hex');

const aclPath = (dir) =>
  join(dir, '.offscreen-dev-runtime', 'redis', 'users.acl');

test('DEV-15 setupService creates three private role files and a hashes-only ACL with the exact grants', () => {
  const dir = dbOnly();
  const project = setupService(dir, 'redis', { port: '16379' });
  assert.equal(project, projectName(dir));
  for (const name of REDIS_FILES)
    assert.equal(statSync(join(dir, name)).mode & 0o777, 0o600, name);
  assert.equal(
    statSync(join(dir, '.offscreen-dev-runtime', 'redis')).mode & 0o777,
    0o700,
  );
  assert.equal(statSync(aclPath(dir)).mode & 0o777, 0o444);
  const probe = readRole(dir, 'redisProbe').REDISCLI_AUTH;
  const runtimeUrl = readRole(dir, 'redisRuntime').CACHE_REDIS_URL;
  const runtime = new URL(runtimeUrl);
  assert.equal(runtime.username, 'cache');
  assert.equal(runtime.hostname, '127.0.0.1');
  assert.equal(runtime.port, '16379');
  assert.notEqual(runtime.password, probe);
  const acl = readFileSync(aclPath(dir), 'utf8');
  assert.equal(
    acl,
    [
      'user default off',
      `user cache on #${sha(runtime.password)} ~* &story:*:hint -@all +get +set +del +ping +client|setinfo +publish +subscribe +unsubscribe +psubscribe +punsubscribe +multi +exec +incr +pexpire +pttl`,
      `user probe on #${sha(probe)} -@all +ping`,
      '',
    ].join('\n'),
  );
  assert.ok(!acl.includes(probe) && !acl.includes(runtime.password));
  assert.ok(!acl.includes('~cache:'));
});

test('redis role emissions carry only their own keys and the runtime role is never in API or Web', () => {
  const dir = checkout();
  setupHost(dir, options());
  setupService(dir, 'redis', { port: '16379' });
  const keys = (role) => lines(dir, role).map((entry) => entry.split('=')[0]);
  assert.deepEqual(keys('redisPorts'), ['COMPOSE_PROJECT_NAME', 'REDIS_PORT']);
  assert.deepEqual(keys('redisProbe'), ['REDISCLI_AUTH']);
  assert.deepEqual(keys('redisRuntime'), ['CACHE_REDIS_URL']);
  for (const role of ['api', 'web', 'compose', 'postgres', 'migrate']) {
    for (const entry of lines(dir, role))
      assert.ok(!/REDIS|CACHE_REDIS/.test(entry), `${role} ${entry}`);
  }
  assert.ok(
    readFileSync(join(dir, '.env.redis.ports'), 'utf8').endsWith('=16379\n'),
  );
});
