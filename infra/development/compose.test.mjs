// Static contract of the development Compose source. Never contacts a Docker daemon: it only
// renders configuration (`compose config`) from throwaway fixture files and checks Bash syntax.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !(
          key.startsWith('COMPOSE_') ||
          key === 'POSTGRES_PORT' ||
          key === 'REDIS_PORT' ||
          key === 'DOCKER_HOST' ||
          key === 'DOCKER_CONTEXT'
        ),
    ),
  );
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

test('DEV-5 a missing port is refused and two projects stay independent', () => {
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

const PHOENIX_IMAGE =
  'docker.io/arizephoenix/phoenix@sha256:c72f6ca6d61b19d1f037c4e0830d030ef219d6ef31076a7d2b8b0adc191dcccd';
const HAPROXY_IMAGE =
  'docker.io/library/haproxy@sha256:12f5bd5226e570b7f600a3569406c1a53b000e2359d163d5960b357b92918e82';
const PHOENIX_DUMMY_SECRET = 'abcdefghijklmnopqrstuvwxyz123456';
const PHOENIX_DUMMY_PASSWORD = 'fixture-admin-pass-b2c3d4e5';

function phoenixFixture(name, port) {
  const target = join(dir, name);
  mkdirSync(join(target, 'infra/platform/observability/phoenix'), {
    recursive: true,
  });
  copyFileSync(
    join(root, 'compose.phoenix.yaml'),
    join(target, 'compose.phoenix.yaml'),
  );
  copyFileSync(
    join(root, 'infra/platform/observability/phoenix/haproxy.cfg'),
    join(target, 'infra/platform/observability/phoenix/haproxy.cfg'),
  );
  writeFileSync(
    join(target, '.env.phoenix.ports'),
    port
      ? `COMPOSE_PROJECT_NAME=offscreen-fixture-${name}\nPHOENIX_PORT=${port}\n`
      : '# no port\n',
  );
  writeFileSync(
    join(target, '.env.phoenix'),
    `PHOENIX_SECRET=${PHOENIX_DUMMY_SECRET}\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=${PHOENIX_DUMMY_PASSWORD}\n`,
  );
  return target;
}

function composePhoenix(target, project, args) {
  return spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      target,
      '--env-file',
      join(target, '.env.phoenix.ports'),
      '-f',
      join(target, 'compose.phoenix.yaml'),
      ...args,
    ],
    { env: cleanEnv(), encoding: 'utf8' },
  );
}

test('OBP-1 the phoenix relay forwards one TCP listener with no extras', () => {
  const cfg = readFileSync(
    join(root, 'infra/platform/observability/phoenix/haproxy.cfg'),
    'utf8',
  );
  // HAProxy refuses to start on a file whose last line has no newline.
  assert.ok(cfg.endsWith('\n'), 'missing newline at end of file');
  const binds = [...cfg.matchAll(/\bbind\b/g)];
  const servers = [...cfg.matchAll(/^\s*server\s+/gm)];
  assert.equal(binds.length, 1);
  assert.equal(servers.length, 1);
  for (const word of ['log', 'stats', 'lua', 'resolvers']) {
    assert.equal(cfg.includes(word), false, `must not contain ${word}`);
  }
});

test('OBP-1 OBP-3 OBP-4 OBP-14 the phoenix file alone renders the pinned pair, an internal backend, one loopback port and a kept volume', () => {
  const target = phoenixFixture('x1', 59206);
  const project = 'offscreen-fixture-x1';
  const result = composePhoenix(target, project, [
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
  assert.deepEqual(Object.keys(config.services).sort(), ['haproxy', 'phoenix']);
  assert.deepEqual(config.volumes, {
    'phoenix-data': { name: `${project}_phoenix-data` },
  });

  const phoenix = config.services.phoenix;
  assert.equal(phoenix.image, PHOENIX_IMAGE);
  assert.equal(phoenix.platform, 'linux/amd64');
  assert.equal(phoenix.read_only, true);
  assert.deepEqual(phoenix.cap_drop, ['ALL']);
  assert.deepEqual(phoenix.security_opt, ['no-new-privileges:true']);
  assert.deepEqual(phoenix.sysctls, { 'net.ipv4.ip_forward': '0' });
  assert.equal(phoenix.restart, undefined);
  assert.equal(phoenix.ports, undefined);
  assert.deepEqual(Object.keys(phoenix.networks), ['phoenix-backend']);
  assert.deepEqual(phoenix.tmpfs, ['/tmp:size=32m']);
  assert.deepEqual(
    phoenix.volumes.map(({ type, source, target }) => ({
      type,
      source,
      target,
    })),
    [{ type: 'volume', source: 'phoenix-data', target: '/home/nonroot' }],
  );
  assert.equal(
    phoenix.deploy.resources.limits.memory,
    String(768 * 1024 * 1024),
  );
  assert.deepEqual(phoenix.logging.options, {
    'max-size': '10m',
    'max-file': '2',
  });
  assert.deepEqual(phoenix.environment, {
    PHOENIX_ALLOWED_PROVIDERS: 'NONE',
    PHOENIX_ALLOWED_SANDBOX_PROVIDERS: 'NONE',
    PHOENIX_ALLOW_EXTERNAL_RESOURCES: 'false',
    PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD: PHOENIX_DUMMY_PASSWORD,
    PHOENIX_DEFAULT_RETENTION_POLICY_DAYS: '7',
    PHOENIX_DISABLE_AGENT_ASSISTANT: 'true',
    PHOENIX_ENABLE_AUTH: 'true',
    PHOENIX_ENABLE_MCP_SERVER: 'false',
    PHOENIX_HOST: '0.0.0.0',
    PHOENIX_SECRET: PHOENIX_DUMMY_SECRET,
    PHOENIX_TELEMETRY_ENABLED: 'false',
    PHOENIX_WORKING_DIR: '/home/nonroot',
  });

  const haproxy = config.services.haproxy;
  assert.equal(haproxy.image, HAPROXY_IMAGE);
  assert.equal(haproxy.platform, 'linux/amd64');
  assert.equal(haproxy.read_only, true);
  assert.deepEqual(haproxy.cap_drop, ['ALL']);
  assert.deepEqual(haproxy.security_opt, ['no-new-privileges:true']);
  assert.deepEqual(haproxy.sysctls, { 'net.ipv4.ip_forward': '0' });
  assert.equal(haproxy.restart, undefined);
  assert.deepEqual(Object.keys(haproxy.networks).sort(), [
    'phoenix-backend',
    'phoenix-ingress',
  ]);
  assert.equal(haproxy.depends_on.phoenix.condition, 'service_started');
  assert.deepEqual(
    haproxy.ports.map((p) => [p.host_ip, p.published, p.target]),
    [['127.0.0.1', '59206', 6006]],
  );
  assert.equal(haproxy.volumes.length, 1);
  assert.equal(haproxy.volumes[0].type, 'bind');
  assert.equal(haproxy.volumes[0].read_only, true);
  assert.equal(haproxy.volumes[0].target, '/usr/local/etc/haproxy/haproxy.cfg');
  const tail = (v) => v.source.replaceAll('\\', '/').replace(/^.*\/x1\//, '');
  assert.equal(
    tail(haproxy.volumes[0]),
    'infra/platform/observability/phoenix/haproxy.cfg',
  );
  assert.equal(
    haproxy.deploy.resources.limits.memory,
    String(128 * 1024 * 1024),
  );

  assert.deepEqual(Object.keys(config.networks).sort(), [
    'phoenix-backend',
    'phoenix-ingress',
  ]);
  const backend = config.networks['phoenix-backend'];
  assert.equal(backend.internal, true);
  assert.equal(backend.external, undefined);
  assert.equal(backend.name, `${project}_phoenix-backend`);
  assert.deepEqual(backend.driver_opts, {
    'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
  });
  const ingress = config.networks['phoenix-ingress'];
  assert.equal(ingress.internal, undefined);
  assert.equal(ingress.name, `${project}_phoenix-ingress`);
});

test('phoenix refuses a missing port; the base and redis models stay unchanged', () => {
  const missing = composePhoenix(
    phoenixFixture('x0', undefined),
    'offscreen-fixture-x0',
    ['config', '--quiet'],
  );
  assert.notEqual(missing.status, 0);
  const base = render(fixture('a4', 54325), 'offscreen-fixture-a4');
  assert.deepEqual(Object.keys(base.services), ['postgres']);
  const redis = JSON.parse(
    composeRedis(redisFixture('r3', 56381), 'offscreen-fixture-r3', [
      'config',
      '--format',
      'json',
    ]).stdout,
  );
  assert.deepEqual(Object.keys(redis.services), ['redis']);
});
