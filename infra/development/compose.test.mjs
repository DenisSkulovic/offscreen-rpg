// Static contract of the development Compose source. Never contacts a Docker daemon: it only
// renders configuration (`compose config`) from throwaway fixture files and checks Bash syntax.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const INIT = 'infra/development/postgres-init.sh';
const REDIS_IMAGE =
  'redis:8.2.11-bookworm@sha256:bb302517211721bf85ae3152b663c848a7cb36e79b02d69239ce20b5ddce95be';
let dir;

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (
      key.startsWith('COMPOSE_') ||
      key === 'POSTGRES_PORT' ||
      key === 'REDIS_PORT' ||
      key === 'DOCKER_HOST' ||
      key === 'DOCKER_CONTEXT'
    ) {
      delete env[key];
    }
  }
  return env;
}

function fixture(name, port) {
  const target = join(dir, name);
  mkdirSync(join(target, 'infra/development'), { recursive: true });
  copyFileSync(join(root, 'compose.yaml'), join(target, 'compose.yaml'));
  copyFileSync(join(root, INIT), join(target, INIT));
  writeFileSync(
    join(target, '.env.postgres'),
    'POSTGRES_PASSWORD=fixture-bootstrap-a\nGAME_MIGRATE_PASSWORD=fixture-migrate-b\nGAME_RUNTIME_PASSWORD=fixture-runtime-c\n',
  );
  writeFileSync(
    join(target, '.env.compose'),
    port ? `POSTGRES_PORT=${port}\n` : '# no port\n',
  );
  return target;
}

function compose(target, project, args) {
  return spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      target,
      '--env-file',
      join(target, '.env.compose'),
      '-f',
      join(target, 'compose.yaml'),
      ...args,
    ],
    { env: cleanEnv(), encoding: 'utf8' },
  );
}

function render(target, project) {
  const result = compose(target, project, ['config', '--format', 'json']);
  assert.equal(
    result.status,
    0,
    'compose config must succeed (Docker Compose is required)',
  );
  return JSON.parse(result.stdout);
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'offscreen-compose-'));
});
after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('init script is valid Bash and executable source', () => {
  const result = spawnSync('bash', ['-n', join(root, INIT)], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
});

test('renders exactly one project-scoped postgres service with the selected shape', () => {
  const config = render(fixture('a', 54320), 'offscreen-fixture-a');
  assert.deepEqual(Object.keys(config.services), ['postgres']);
  const service = config.services.postgres;
  assert.equal(service.image, 'postgres:18.7-trixie');
  assert.equal(service.container_name, undefined);
  assert.equal(service.restart, undefined);
  assert.deepEqual(
    service.ports.map((p) => [p.host_ip, p.published, p.target]),
    [['127.0.0.1', '54320', 5432]],
  );
  const data = service.volumes.find((v) => v.target === '/var/lib/postgresql');
  assert.equal(data.type, 'volume');
  assert.equal(data.source, 'pgdata');
  const init = service.volumes.find(
    (v) => v.target === '/docker-entrypoint-initdb.d/10-offscreen-roles.sh',
  );
  assert.equal(init.read_only, true);
  assert.deepEqual(Object.keys(config.volumes), ['pgdata']);
  assert.equal(config.volumes.pgdata.external, undefined);
  assert.equal(config.volumes.pgdata.name, 'offscreen-fixture-a_pgdata');
  assert.deepEqual(Object.keys(config.networks), ['default']);
  assert.equal(config.networks.default.external, undefined);
  assert.equal(service.environment.POSTGRES_USER, 'postgres');
  assert.equal(service.environment.POSTGRES_DB, 'game');
  assert.equal(service.healthcheck.test.includes('game_runtime'), true);
});

test('a missing port is refused and two projects stay independent', () => {
  const missing = compose(
    fixture('none', undefined),
    'offscreen-fixture-none',
    ['config', '--quiet'],
  );
  assert.notEqual(missing.status, 0);
  const a = render(fixture('p1', 54321), 'offscreen-fixture-p1');
  const b = render(fixture('p2', 54322), 'offscreen-fixture-p2');
  assert.notEqual(a.volumes.pgdata.name, b.volumes.pgdata.name);
  assert.notEqual(a.networks.default.name, b.networks.default.name);
  assert.notEqual(
    a.services.postgres.ports[0].published,
    b.services.postgres.ports[0].published,
  );
});

function redisFixture(name, port) {
  const target = join(dir, name);
  mkdirSync(join(target, 'infra/development'), { recursive: true });
  copyFileSync(
    join(root, 'compose.redis.yaml'),
    join(target, 'compose.redis.yaml'),
  );
  writeFileSync(
    join(target, '.env.redis.probe'),
    'REDISCLI_AUTH=fixture-probe-a\n',
  );
  writeFileSync(
    join(target, '.env.redis.ports'),
    port ? `REDIS_PORT=${port}\n` : '# no port\n',
  );
  return target;
}

function composeRedis(target, project, args) {
  return spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      target,
      '--env-file',
      join(target, '.env.redis.ports'),
      '-f',
      join(target, 'compose.redis.yaml'),
      ...args,
    ],
    { env: cleanEnv(), encoding: 'utf8' },
  );
}

test('the redis file alone renders only the pinned cache service on its private network', () => {
  const target = redisFixture('r1', 56379);
  const result = composeRedis(target, 'offscreen-fixture-r1', [
    'config',
    '--format',
    'json',
  ]);
  assert.equal(
    result.status,
    0,
    'compose config must succeed (Docker Compose is required)',
  );
  const config = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(config.services), ['redis']);
  const service = config.services.redis;
  assert.equal(service.image, REDIS_IMAGE);
  assert.equal(service.user, '999:999');
  assert.deepEqual(service.command, [
    'redis-server',
    '/usr/local/etc/redis/redis.conf',
  ]);
  assert.equal(service.container_name, undefined);
  assert.equal(service.restart, undefined);
  assert.equal(service.network_mode, undefined);
  assert.deepEqual(
    service.ports.map((p) => [p.host_ip, p.published, p.target]),
    [['127.0.0.1', '56379', 6379]],
  );
  assert.deepEqual(Object.keys(service.networks), ['cache']);
  assert.deepEqual(Object.keys(config.networks), ['cache']);
  assert.equal(config.networks.cache.name, 'offscreen-fixture-r1_cache');
  assert.equal(config.networks.cache.external, undefined);
  assert.equal(config.volumes, undefined);
  assert.equal(service.volumes.length, 2);
  for (const v of service.volumes) {
    assert.equal(v.type, 'bind');
    assert.equal(v.read_only, true);
  }
  // The Compose CLI may render the host path in the Docker host's own syntax; compare the tail only.
  const tail = (v) => v.source.replaceAll('\\', '/').replace(/^.*\/r1\//, '');
  assert.deepEqual(service.volumes.map((v) => [tail(v), v.target]).sort(), [
    ['.offscreen-dev-runtime/redis/users.acl', '/etc/offscreen/users.acl'],
    ['infra/development/redis.conf', '/usr/local/etc/redis/redis.conf'],
  ]);
  assert.deepEqual(service.tmpfs, ['/data:uid=999,gid=999,mode=0700']);
  assert.equal(
    service.deploy.resources.limits.memory,
    String(128 * 1024 * 1024),
  );
  assert.equal(Number(service.deploy.resources.limits.cpus), 0.5);
  assert.deepEqual(service.healthcheck.test, [
    'CMD-SHELL',
    'redis-cli --user probe ping | grep -qx PONG',
  ]);
  assert.deepEqual(Object.keys(service.environment), ['REDISCLI_AUTH']);
});

test('redis refuses a missing port; the base model stays PostgreSQL-only', () => {
  const missing = composeRedis(
    redisFixture('r0', undefined),
    'offscreen-fixture-r0',
    ['config', '--quiet'],
  );
  assert.notEqual(missing.status, 0);
  const base = render(fixture('a2', 54323), 'offscreen-fixture-a2');
  assert.deepEqual(Object.keys(base.services), ['postgres']);
  assert.deepEqual(Object.keys(base.networks), ['default']);
});

const TEMPORAL_IMAGE =
  'temporalio/temporal:1.10.1@sha256:b228dadf9cdb6c7c02a1394b89dd76f827aac9760e458fce42f0899a10141225';

function temporalFixture(name, ports) {
  const target = join(dir, name);
  mkdirSync(target, { recursive: true });
  copyFileSync(
    join(root, 'compose.temporal.yaml'),
    join(target, 'compose.temporal.yaml'),
  );
  writeFileSync(
    join(target, '.env.temporal.ports'),
    ports
      ? `TEMPORAL_PORT=${ports[0]}\nTEMPORAL_UI_PORT=${ports[1]}\n`
      : '# no ports\n',
  );
  return target;
}

function composeTemporal(target, project, args) {
  return spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      target,
      '--env-file',
      join(target, '.env.temporal.ports'),
      '-f',
      join(target, 'compose.temporal.yaml'),
      ...args,
    ],
    { env: cleanEnv(), encoding: 'utf8' },
  );
}

test('the temporal file alone renders only the pinned dev server with a named volume at the image home', () => {
  const target = temporalFixture('t1', [57233, 58233]);
  const result = composeTemporal(target, 'offscreen-fixture-t1', [
    'config',
    '--format',
    'json',
  ]);
  assert.equal(
    result.status,
    0,
    'compose config must succeed (Docker Compose is required)',
  );
  const config = JSON.parse(result.stdout);
  assert.deepEqual(Object.keys(config.services), ['temporal']);
  const service = config.services.temporal;
  assert.equal(service.image, TEMPORAL_IMAGE);
  assert.deepEqual(service.command, [
    'server',
    'start-dev',
    '--ip',
    '0.0.0.0',
    '--port',
    '7233',
    '--ui-ip',
    '0.0.0.0',
    '--ui-port',
    '8233',
    '--db-filename',
    '/home/temporal/temporal.db',
    '--namespace',
    'offscreen-fixture-t1',
  ]);
  assert.equal(service.container_name, undefined);
  assert.equal(service.restart, undefined);
  assert.equal(service.network_mode, undefined);
  assert.equal(service.user, undefined);
  assert.deepEqual(
    service.ports.map((p) => [p.host_ip, p.published, p.target]),
    [
      ['127.0.0.1', '57233', 7233],
      ['127.0.0.1', '58233', 8233],
    ],
  );
  assert.equal(service.volumes.length, 1);
  assert.equal(service.volumes[0].type, 'volume');
  assert.equal(service.volumes[0].source, 'temporal-data');
  assert.equal(service.volumes[0].target, '/home/temporal');
  assert.deepEqual(Object.keys(config.volumes), ['temporal-data']);
  assert.equal(config.volumes['temporal-data'].external, undefined);
  assert.equal(
    config.volumes['temporal-data'].name,
    'offscreen-fixture-t1_temporal-data',
  );
  assert.deepEqual(Object.keys(service.networks), ['temporal']);
  assert.deepEqual(Object.keys(config.networks), ['temporal']);
  assert.equal(config.networks.temporal.name, 'offscreen-fixture-t1_temporal');
  assert.equal(config.networks.temporal.external, undefined);
  assert.equal(
    service.deploy.resources.limits.memory,
    String(768 * 1024 * 1024),
  );
  assert.equal(Number(service.deploy.resources.limits.cpus), 1);
  assert.deepEqual(service.healthcheck.test, [
    'CMD',
    'temporal',
    'operator',
    'cluster',
    'health',
    '--address',
    '127.0.0.1:7233',
  ]);
  assert.equal(service.environment, undefined);
});

test('temporal refuses a missing port; the base and redis models stay unchanged', () => {
  const missing = composeTemporal(
    temporalFixture('t0', undefined),
    'offscreen-fixture-t0',
    ['config', '--quiet'],
  );
  assert.notEqual(missing.status, 0);
  const base = render(fixture('a3', 54324), 'offscreen-fixture-a3');
  assert.deepEqual(Object.keys(base.services), ['postgres']);
  assert.deepEqual(Object.keys(base.volumes), ['pgdata']);
  const redis = JSON.parse(
    composeRedis(redisFixture('r2', 56380), 'offscreen-fixture-r2', [
      'config',
      '--format',
      'json',
    ]).stdout,
  );
  assert.deepEqual(Object.keys(redis.services), ['redis']);
  assert.equal(redis.volumes, undefined);
});
