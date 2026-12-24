import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AMBIENT,
  ID,
  REDIS_COMPOSE,
  configured,
  freePort,
  ownedRedis,
  project,
  redisPort,
  run,
  setRedisPort,
  tree,
} from './launcher.fixture.mjs';

const ABSENT_REDIS = () => ownedRedis({ ps: '', ls: '', container: 'null' });

test('an unconfigured redis refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'redis', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(result.stderr, /pnpm dev:service redis setup <port>/);
    assert.equal(result.log, '', action);
  }
});

test('DEV-7 service redis setup forwards one port, creates only local files and never overwrites', async () => {
  setRedisPort(await freePort());
  const created = await run(['service', 'redis', 'setup', redisPort]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const again = await run(['service', 'redis', 'setup', await freePort()]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  assert.equal(again.log, '');
});

test('the service grammar admits only redis and its six literal actions without passthrough', async () => {
  await configured();
  for (const args of [
    ['service'],
    ['service', 'redis'],
    ['service', 'redis', 'bogus'],
    ['service', 'redis', 'down'],
    ['service', 'redis', 'exec', 'sh'],
    ['service', 'postgres', 'up'],
    ['service', 'object-store', 'up'],
    ['service', 'redis', 'up', '-v'],
    ['service', 'redis', 'up', '--remove-orphans'],
    ['service', 'redis', 'ps', 'x'],
    ['service', 'redis', 'logs', '-f'],
    ['service', 'redis', 'stop', '-v'],
    ['service', 'redis', 'restart', 'x'],
    ['service', 'redis', 'setup'],
    ['service', 'redis', 'setup', '1', '2'],
  ]) {
    const result = await run(args, ownedRedis());
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('redis up, ps, logs and stop verify the owned resource first and run one literal Compose call', async () => {
  await configured();
  for (const [action, tail] of [
    ['up', 'up -d --wait redis'],
    ['ps', 'ps redis'],
    ['logs', 'logs redis'],
    ['stop', 'stop redis'],
  ]) {
    const result = await run(['service', 'redis', action], ownedRedis());
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.log,
      /^docker context inspect ctx --format \{\{\.Endpoints\.docker\.Host\}\}\|\{\{\.Endpoints\.docker\.SkipTLSVerify\}\}\n/,
    );
    assert.match(
      result.log,
      /docker --context ctx container inspect --format /,
    );
    assert.match(result.log, REDIS_COMPOSE(tail));
    assert.doesNotMatch(
      result.log,
      / down |-v\b|prune|--remove-orphans|--force-recreate|--build| rm /,
    );
    assert.doesNotMatch(result.log, /postgres|volume /);
    const keys = new Set(result.envLog.trim().split(','));
    for (const name of ['COMPOSE_PROJECT_NAME', 'REDIS_PORT', 'DOCKER_CONTEXT'])
      assert.ok(keys.has(name), name);
    for (const name of [
      ...AMBIENT,
      'REDISCLI_AUTH',
      'CACHE_REDIS_URL',
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
    ])
      assert.ok(!keys.has(name), `${action}: ${name}`);
  }
});

test('an absent redis container may be started (network retained or absent); stop is a no-op and restart refuses', async () => {
  await configured();
  for (const networks of ['other', `${project}_cache`]) {
    const started = await run(['service', 'redis', 'up'], {
      ...ABSENT_REDIS(),
      networks,
    });
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.log, REDIS_COMPOSE('up -d --wait redis'));
  }
  const stopped = await run(['service', 'redis', 'stop'], ABSENT_REDIS());
  assert.equal(stopped.status, 0);
  assert.doesNotMatch(stopped.log, / compose --project-name /);
  const restarted = await run(['service', 'redis', 'restart'], ABSENT_REDIS());
  assert.notEqual(restarted.status, 0);
  assert.doesNotMatch(restarted.log, / compose --project-name /);
});

test('restart runs the native restart, then waits for the owned container to be healthy', async () => {
  await configured();
  const restarted = await run(['service', 'redis', 'restart'], ownedRedis());
  assert.equal(restarted.status, 0, restarted.stderr);
  const lines = restarted.log.trimEnd().split('\n');
  const at = lines.findIndex((line) =>
    / compose --project-name .* restart redis$/.test(line),
  );
  assert.ok(at > 0);
  assert.match(lines.slice(at + 1).join('\n'), /container inspect/);
  assert.doesNotMatch(restarted.log, / down | stop |-v\b|--force-recreate/);
  const scenario = ownedRedis();
  scenario.container.health = { Status: 'starting' };
  const stuck = await run(['service', 'redis', 'restart'], scenario);
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.stderr, /did not become healthy/);
  assert.match(stuck.log, / restart redis\n/);
});

const redisBad = () => {
  const mutateRedis = (change) => {
    const scenario = ownedRedis();
    change(scenario);
    return scenario;
  };
  return {
    'TCP endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'unreadable context': { ctxhost: null },
    'daemon error is not absence': { ps: null },
    'name listing error': { ls: null },
    'label-only container': { ls: '' },
    'name-only container': { ps: '' },
    'two containers': { ps: `${ID}\n${'b'.repeat(12)}` },
    'conflicting containers': { ls: 'b'.repeat(12) },
    'network listing error': { networks: null },
    'container without network': { networks: 'other', network: 'null' },
    'network foreign project': mutateRedis((s) => {
      s.network.labels['com.docker.compose.project'] = 'other';
    }),
    'network foreign name': mutateRedis((s) => {
      s.network.name = 'other_cache';
    }),
    'container on another network': mutateRedis((s) => {
      s.container.networks = { other: {} };
    }),
    'container on an extra network': mutateRedis((s) => {
      s.container.networks[`${project}_default`] = {};
    }),
    'foreign working directory': mutateRedis((s) => {
      s.container.labels['com.docker.compose.project.working_dir'] =
        '/elsewhere';
    }),
    'base compose file': mutateRedis((s) => {
      s.container.labels['com.docker.compose.project.config_files'] =
        `${tree}/compose.yaml`;
    }),
    'foreign service': mutateRedis((s) => {
      s.container.labels['com.docker.compose.service'] = 'postgres';
    }),
    'one-off container': mutateRedis((s) => {
      s.container.labels['com.docker.compose.oneoff'] = 'True';
    }),
    'second container number': mutateRedis((s) => {
      s.container.labels['com.docker.compose.container-number'] = '2';
    }),
    'wildcard mapping': mutateRedis((s) => {
      s.container.ports['6379/tcp'][0].HostIp = '0.0.0.0';
    }),
    'other host port': mutateRedis((s) => {
      s.container.ports['6379/tcp'][0].HostPort = '9999';
    }),
    'extra mapping': mutateRedis((s) => {
      s.container.ports['5432/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '1' }];
    }),
    'extra mount': mutateRedis((s) => {
      s.container.mounts.push({ Type: 'bind', Source: '/', Destination: '/x' });
    }),
    'writable config': mutateRedis((s) => {
      s.container.mounts[0].RW = true;
    }),
    'foreign ACL source': mutateRedis((s) => {
      s.container.mounts[1].Source = '/elsewhere/users.acl';
    }),
    'persistent data volume instead of tmpfs': mutateRedis((s) => {
      s.container.mounts[2] = {
        Type: 'volume',
        Name: 'x',
        Destination: '/data',
      };
    }),
  };
};

test('foreign, stale, ambiguous or unreadable redis state is refused without any mutation', async () => {
  await configured();
  for (const [name, patch] of Object.entries(redisBad())) {
    const scenario = { ...ownedRedis(), ...patch };
    for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
      const result = await run(['service', 'redis', action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name /,
        `${action}: ${name}`,
      );
      assert.doesNotMatch(result.stderr, /ambient|redis:\/\/|REDISCLI/);
    }
  }
});

test('redis state never gates or alters the PostgreSQL commands', async () => {
  await configured();
  const started = await run(['db']);
  assert.equal(started.status, 0, started.stderr);
  assert.doesNotMatch(started.log, /redis/);
  const stopped = await run(['stop']);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.doesNotMatch(stopped.log, /redis/);
});
