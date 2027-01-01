// What each Compose file must keep of its service, as Docker Compose renders it.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { portOf, render, serviceOf } from './tests/compose.fixture.ts';
import type { RenderedService } from './tests/compose.fixture.ts';

const MIB = 1024 * 1024;

const limitOf = (service: RenderedService) =>
  Number(service.deploy?.resources.limits.memory) / MIB;

const portsOf = (service: RenderedService) =>
  service.ports.map(({ published, target }) => [published, target]);

/** Mount targets with what is mounted there; a host path is its part inside the checkout. */
const mountsOf = (service: RenderedService) =>
  Object.fromEntries(
    service.volumes.map(({ type, source = '', target, read_only: fixed }) => [
      target,
      type === 'volume'
        ? source
        : // The client may print the host path in the syntax of the Docker host.
          `${source.replaceAll('\\', '/').replace(/^.*\/offscreen-compose-[^/]+\//, '')}${fixed === true ? ' (read-only)' : ''}`,
    ]),
  );

test('renders exactly one project-scoped postgres service with the selected shape', () => {
  const config = render('compose.yaml');
  assert.deepEqual(Object.keys(config.services), ['postgres']);
  const service = serviceOf(config, 'postgres');
  assert.equal(service.image, 'postgres:18.7-trixie');
  assert.equal(service.restart, undefined);
  assert.deepEqual(portsOf(service), [[portOf('POSTGRES_PORT'), 5432]]);
  assert.deepEqual(mountsOf(service), {
    '/var/lib/postgresql': 'pgdata',
    '/docker-entrypoint-initdb.d/10-offscreen-roles.sh':
      'infra/development/postgres-init.sh (read-only)',
  });
  assert.equal(service.environment.POSTGRES_USER, 'postgres');
  assert.equal(service.environment.POSTGRES_DB, 'game');
});

test('DEV-69 the database records what statements cost, utility statements left out', () => {
  const command = serviceOf(render('compose.yaml'), 'postgres').command ?? [];
  for (const setting of [
    'shared_preload_libraries=pg_stat_statements',
    'pg_stat_statements.track_utility=off',
  ]) {
    assert.ok(command.includes(setting), setting);
  }
});

test('the redis file alone renders only the pinned cache service on its private network', () => {
  const config = render('compose.redis.yaml');
  assert.deepEqual(Object.keys(config.services), ['redis']);
  assert.deepEqual(Object.keys(config.networks), ['cache']);
  assert.deepEqual(config.volumes, {});
  const service = serviceOf(config, 'redis');
  assert.match(service.image, /^redis:8\.2\.11-bookworm@sha256:[0-9a-f]{64}$/);
  assert.equal(service.user, '999:999');
  assert.equal(service.restart, undefined);
  assert.deepEqual(Object.keys(service.networks), ['cache']);
  assert.deepEqual(portsOf(service), [[portOf('REDIS_PORT'), 6379]]);
  assert.deepEqual(mountsOf(service), {
    '/etc/offscreen/users.acl':
      '.offscreen-dev-runtime/redis/users.acl (read-only)',
    '/usr/local/etc/redis/redis.conf':
      'infra/development/redis.conf (read-only)',
  });
  assert.deepEqual(service.tmpfs, ['/data:uid=999,gid=999,mode=0700']);
  assert.equal(limitOf(service), 128);
});

test('DEV-80 the rabbitmq file alone renders only the pinned broker, its data in a volume', () => {
  const config = render('compose.rabbitmq.yaml');
  assert.deepEqual(Object.keys(config.services), ['rabbitmq']);
  assert.deepEqual(Object.keys(config.networks), ['broker']);
  const service = serviceOf(config, 'rabbitmq');
  assert.match(
    service.image,
    /^rabbitmq:4\.4\.2-management-alpine@sha256:[0-9a-f]{64}$/,
  );
  // As the server's own user: a health check as root could write its cookie first.
  assert.equal(service.user, 'rabbitmq');
  assert.equal(service.restart, undefined);
  assert.deepEqual(portsOf(service), [
    [portOf('RABBITMQ_PORT'), 5672],
    [portOf('RABBITMQ_MANAGEMENT_PORT'), 15672],
  ]);
  assert.deepEqual(mountsOf(service), {
    '/var/lib/rabbitmq': 'rabbitmq-data',
    '/etc/rabbitmq/conf.d/20-definitions.conf':
      'infra/development/rabbitmq.conf (read-only)',
    '/etc/rabbitmq/definitions/10-users.json':
      '.offscreen-dev-runtime/rabbitmq/users.json (read-only)',
    '/etc/rabbitmq/definitions/20-topology.json':
      'infra/kubernetes/platform/rabbitmq/chart/definitions/topology.json (read-only)',
  });
  assert.equal(limitOf(service), 512);
});

test('DEV-88 the temporal file alone renders the pinned dev server, its page behind a relay, with a named volume at the image home', () => {
  const config = render('compose.temporal.yaml');
  assert.deepEqual(Object.keys(config.services).sort(), [
    'temporal',
    'temporal-relay',
  ]);
  assert.deepEqual(Object.keys(config.networks), ['temporal']);
  const service = serviceOf(config, 'temporal');
  assert.match(
    service.image,
    /^temporalio\/temporal:1\.10\.2@sha256:[0-9a-f]{64}$/,
  );
  assert.equal(service.restart, undefined);
  assert.deepEqual(portsOf(service), [
    [portOf('TEMPORAL_PORT'), 7233],
    [portOf('TEMPORAL_UI_PORT'), 8233],
  ]);
  assert.deepEqual(mountsOf(service), { '/home/temporal': 'temporal-data' });
  // Its data is a file in that volume, in this checkout's own namespace.
  const command = service.command?.join(' ') ?? '';
  assert.match(command, /--db-filename \/home\/temporal\/temporal\.db/);
  assert.match(command, /--namespace dev-spec(?: |$)/);
  // Nothing in the container's network reaches the page around the relay.
  assert.match(command, /--ui-ip 127\.0\.0\.1 --ui-port 8234(?: |$)/);
  assert.equal(limitOf(service), 768);

  const relay = serviceOf(config, 'temporal-relay');
  assert.match(
    relay.image,
    /^docker\.io\/library\/haproxy@sha256:[0-9a-f]{64}$/,
  );
  assert.equal(relay.network_mode, 'service:temporal');
  assert.deepEqual(relay.ports, []);
  assert.deepEqual(mountsOf(relay), {
    '/usr/local/etc/haproxy/haproxy.cfg':
      'infra/development/temporal-relay.cfg (read-only)',
  });
  assert.equal(relay.restart, undefined);
  // Ready means that the page answers through the relay to a request it allows.
  const check = relay.healthcheck?.test.join(' ') ?? '';
  assert.match(check, /wget .*http:\/\/127\.0\.0\.1:8233\/$/);
  assert.equal(relay.read_only, true);
  assert.deepEqual(relay.cap_drop, ['ALL']);
  assert.deepEqual(relay.security_opt, ['no-new-privileges:true']);
  assert.equal(limitOf(relay), 128);
});

const HARDENED = {
  platform: 'linux/amd64',
  read_only: true,
  cap_drop: ['ALL'],
  security_opt: ['no-new-privileges:true'],
  sysctls: { 'net.ipv4.ip_forward': '0' },
};

const hardeningOf = ({
  platform,
  read_only,
  cap_drop,
  security_opt,
  sysctls,
}: RenderedService) => ({
  platform,
  read_only,
  cap_drop,
  security_opt,
  sysctls,
});

test('DEV-4 the phoenix file alone renders the pinned, hardened pair under memory limits', () => {
  const config = render('compose.phoenix.yaml');
  assert.deepEqual(Object.keys(config.services).sort(), ['haproxy', 'phoenix']);
  const phoenix = serviceOf(config, 'phoenix');
  const haproxy = serviceOf(config, 'haproxy');
  assert.match(
    phoenix.image,
    /^docker\.io\/arizephoenix\/phoenix@sha256:[0-9a-f]{64}$/,
  );
  assert.match(
    haproxy.image,
    /^docker\.io\/library\/haproxy@sha256:[0-9a-f]{64}$/,
  );
  for (const service of [phoenix, haproxy]) {
    assert.deepEqual(hardeningOf(service), HARDENED);
    assert.equal(service.restart, undefined);
  }
  assert.deepEqual(phoenix.tmpfs, ['/tmp:size=32m']);
  assert.equal(limitOf(phoenix), 768);
  assert.equal(limitOf(haproxy), 128);
  assert.deepEqual(phoenix.logging?.options, {
    'max-size': '10m',
    'max-file': '2',
  });
});

test.todo('OBG-50 Tempo is on an internal network alone');

test.todo('OBP-20 the sign-in cookies of two checkouts have different names');

test('OBP-1 Phoenix is on an internal network, behind one loopback port of the relay', () => {
  const config = render('compose.phoenix.yaml');
  const phoenix = serviceOf(config, 'phoenix');
  const haproxy = serviceOf(config, 'haproxy');
  assert.deepEqual(phoenix.ports, []);
  assert.deepEqual(Object.keys(phoenix.networks), ['phoenix-backend']);
  assert.deepEqual(portsOf(haproxy), [[portOf('PHOENIX_PORT'), 6006]]);
  assert.deepEqual(Object.keys(haproxy.networks).sort(), [
    'phoenix-backend',
    'phoenix-ingress',
  ]);
  assert.equal(haproxy.depends_on?.phoenix?.condition, 'service_started');
  assert.deepEqual(mountsOf(haproxy), {
    '/usr/local/etc/haproxy/haproxy.cfg':
      'infra/platform/observability/phoenix/haproxy.cfg (read-only)',
  });
  const backend = config.networks['phoenix-backend'];
  assert.equal(backend?.internal, true);
  assert.deepEqual(backend.driver_opts, {
    'com.docker.network.bridge.gateway_mode_ipv4': 'isolated',
  });
  assert.equal(config.networks['phoenix-ingress']?.internal, undefined);
});

test('DEV-14 OBP-3 Phoenix keeps its data in a volume for seven days, asks for a login and reaches no provider', () => {
  const config = render('compose.phoenix.yaml');
  const phoenix = serviceOf(config, 'phoenix');
  assert.deepEqual(mountsOf(phoenix), { '/home/nonroot': 'phoenix-data' });
  assert.deepEqual(phoenix.environment, {
    FIXTURE: '1',
    PHOENIX_ALLOWED_PROVIDERS: 'NONE',
    PHOENIX_ALLOWED_SANDBOX_PROVIDERS: 'NONE',
    PHOENIX_ALLOW_EXTERNAL_RESOURCES: 'false',
    PHOENIX_DEFAULT_RETENTION_POLICY_DAYS: '7',
    PHOENIX_DISABLE_AGENT_ASSISTANT: 'true',
    PHOENIX_ENABLE_AUTH: 'true',
    PHOENIX_ENABLE_MCP_SERVER: 'false',
    PHOENIX_HOST: '0.0.0.0',
    PHOENIX_TELEMETRY_ENABLED: 'false',
    PHOENIX_WORKING_DIR: '/home/nonroot',
  });
});
