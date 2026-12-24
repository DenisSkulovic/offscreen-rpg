import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  AMBIENT,
  ID,
  TEMPORAL_COMPOSE,
  freePort,
  ownedTemporal,
  project,
  run,
  setTemporalPorts,
  temporalConfigured,
  temporalPorts,
  tree,
} from './launcher.fixture.mjs';

const ABSENT_TEMPORAL = () =>
  ownedTemporal({ ps: '', ls: '', container: 'null' });

test('an unconfigured temporal refuses every action with the setup instruction and no Docker call', async () => {
  for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
    const result = await run(['service', 'temporal', action]);
    assert.notEqual(result.status, 0, action);
    assert.match(
      result.stderr,
      /pnpm dev:service temporal setup <port> <ui-port>/,
    );
    assert.equal(result.log, '', action);
  }
});

test('service temporal setup forwards two ports, creates only local files and never overwrites', async () => {
  const [a, b] = [await freePort(), await freePort()];
  const created = await run(['service', 'temporal', 'setup', a, b]);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(created.log, '');
  setTemporalPorts([a, b]);
  const again = await run([
    'service',
    'temporal',
    'setup',
    await freePort(),
    await freePort(),
  ]);
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
  assert.equal(again.log, '');
  for (const args of [
    ['service', 'temporal', 'setup'],
    ['service', 'temporal', 'setup', '1'],
    ['service', 'temporal', 'setup', '1', '2', '3'],
  ]) {
    const result = await run(args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('the temporal grammar admits only its six literal actions without passthrough', async () => {
  await temporalConfigured();
  for (const args of [
    ['service', 'temporal'],
    ['service', 'temporal', 'bogus'],
    ['service', 'temporal', 'down'],
    ['service', 'temporal', 'exec', 'sh'],
    ['service', 'temporal', 'up', '-v'],
    ['service', 'temporal', 'up', '--remove-orphans'],
    ['service', 'temporal', 'ps', 'x'],
    ['service', 'temporal', 'logs', '-f'],
    ['service', 'temporal', 'stop', '-v'],
    ['service', 'temporal', 'restart', 'x'],
  ]) {
    const result = await run(args, ownedTemporal());
    assert.notEqual(result.status, 0, args.join(' '));
    assert.equal(result.log, '', args.join(' '));
  }
});

test('temporal up, ps, logs and stop verify the owned resource first and run one literal Compose call', async () => {
  await temporalConfigured();
  for (const [action, tail] of [
    ['up', 'up -d --wait temporal'],
    ['ps', 'ps temporal'],
    ['logs', 'logs temporal'],
    ['stop', 'stop temporal'],
  ]) {
    const result = await run(['service', 'temporal', action], ownedTemporal());
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.log,
      /^docker context inspect ctx --format \{\{\.Endpoints\.docker\.Host\}\}\|\{\{\.Endpoints\.docker\.SkipTLSVerify\}\}\n/,
    );
    assert.match(
      result.log,
      /docker --context ctx container inspect --format /,
    );
    assert.match(result.log, TEMPORAL_COMPOSE(tail));
    assert.doesNotMatch(
      result.log,
      / down |-v\b|prune|--remove-orphans|--force-recreate|--build| rm |volume rm/,
    );
    assert.doesNotMatch(result.log, /postgres|redis/);
    const keys = new Set(result.envLog.trim().split(','));
    for (const name of [
      'COMPOSE_PROJECT_NAME',
      'TEMPORAL_PORT',
      'TEMPORAL_UI_PORT',
      'DOCKER_CONTEXT',
    ])
      assert.ok(keys.has(name), name);
    for (const name of [
      ...AMBIENT,
      'REDIS_PORT',
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
    ])
      assert.ok(!keys.has(name), `${action}: ${name}`);
  }
});

test('an absent temporal container may be started (volume and network retained or absent); stop is a no-op and restart refuses', async () => {
  await temporalConfigured();
  for (const retained of [false, true]) {
    const started = await run(['service', 'temporal', 'up'], {
      ...ABSENT_TEMPORAL(),
      volumes: retained ? `${project}_temporal-data` : 'other',
      networks: retained ? `${project}_temporal` : 'other',
    });
    assert.equal(started.status, 0, started.stderr);
    assert.match(started.log, TEMPORAL_COMPOSE('up -d --wait temporal'));
  }
  const stopped = await run(['service', 'temporal', 'stop'], ABSENT_TEMPORAL());
  assert.equal(stopped.status, 0);
  assert.doesNotMatch(stopped.log, / compose --project-name /);
  const restarted = await run(
    ['service', 'temporal', 'restart'],
    ABSENT_TEMPORAL(),
  );
  assert.notEqual(restarted.status, 0);
  assert.doesNotMatch(restarted.log, / compose --project-name /);
});

test('DEV-5 this checkout’s volume and network are found however many others the machine has', async () => {
  await temporalConfigured();
  const others = Array.from({ length: 20_000 }, (_, i) => `other-${i}`);
  const status = await run(['service', 'temporal', 'ps'], {
    ...ownedTemporal(),
    volumes: [`${project}_temporal-data`, ...others].join('\n'),
    networks: [`${project}_temporal`, ...others].join('\n'),
  });
  assert.equal(status.status, 0, status.stderr);
});

test('temporal restart waits for health and stop never removes the named volume', async () => {
  await temporalConfigured();
  const restarted = await run(
    ['service', 'temporal', 'restart'],
    ownedTemporal(),
  );
  assert.equal(restarted.status, 0, restarted.stderr);
  const lines = restarted.log.trimEnd().split('\n');
  const at = lines.findIndex((line) =>
    / compose --project-name .* restart temporal$/.test(line),
  );
  assert.ok(at > 0);
  assert.match(lines.slice(at + 1).join('\n'), /container inspect/);
  assert.doesNotMatch(restarted.log, / down | stop |-v\b|--force-recreate/);
  const scenario = ownedTemporal();
  scenario.container.health = { Status: 'starting' };
  const stuck = await run(['service', 'temporal', 'restart'], scenario);
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.stderr, /did not become healthy/);
  const stopped = await run(['service', 'temporal', 'stop'], ownedTemporal());
  assert.doesNotMatch(stopped.log, /volume rm|volume prune| down |-v\b/);
});

const temporalBad = () => {
  const mutateTemporal = (change) => {
    const scenario = ownedTemporal();
    change(scenario);
    return scenario;
  };
  return {
    'TCP endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'daemon error is not absence': { ps: null },
    'label-only container': { ls: '' },
    'two containers': { ps: `${ID}\n${'b'.repeat(12)}` },
    'volume listing error': { volumes: null },
    'network listing error': { networks: null },
    'container without volume': { volumes: 'other', volume: 'null' },
    'container without network': { networks: 'other', network: 'null' },
    'volume foreign project': mutateTemporal((s) => {
      s.volume.labels['com.docker.compose.project'] = 'other';
    }),
    'volume foreign label': mutateTemporal((s) => {
      s.volume.labels['com.docker.compose.volume'] = 'pgdata';
    }),
    'network foreign project': mutateTemporal((s) => {
      s.network.labels['com.docker.compose.project'] = 'other';
    }),
    'container on another network': mutateTemporal((s) => {
      s.container.networks = { other: {} };
    }),
    'foreign working directory': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.project.working_dir'] =
        '/elsewhere';
    }),
    'redis compose file': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.project.config_files'] =
        `${tree}/compose.redis.yaml`;
    }),
    'foreign service': mutateTemporal((s) => {
      s.container.labels['com.docker.compose.service'] = 'redis';
    }),
    'wildcard mapping': mutateTemporal((s) => {
      s.container.ports['7233/tcp'][0].HostIp = '0.0.0.0';
    }),
    'other ui host port': mutateTemporal((s) => {
      s.container.ports['8233/tcp'][0].HostPort = '9999';
    }),
    'swapped ports': mutateTemporal((s) => {
      const [g, u] = [
        s.container.ports['7233/tcp'],
        s.container.ports['8233/tcp'],
      ];
      s.container.ports['7233/tcp'] = u;
      s.container.ports['8233/tcp'] = g;
    }),
    'missing ui mapping': mutateTemporal((s) => {
      delete s.container.ports['8233/tcp'];
    }),
    'extra mapping': mutateTemporal((s) => {
      s.container.ports['5432/tcp'] = [{ HostIp: '127.0.0.1', HostPort: '1' }];
    }),
    'extra mount': mutateTemporal((s) => {
      s.container.mounts.push({ Type: 'bind', Source: '/', Destination: '/x' });
    }),
    'bind instead of the named volume': mutateTemporal((s) => {
      s.container.mounts[0] = {
        Type: 'bind',
        Source: '/data',
        Destination: '/home/temporal',
      };
    }),
    'volume at another path': mutateTemporal((s) => {
      s.container.mounts[0].Destination = '/data';
    }),
    'foreign volume name': mutateTemporal((s) => {
      s.container.mounts[0].Name = 'other_temporal-data';
    }),
  };
};

test('foreign, stale, ambiguous or unreadable temporal state is refused without any mutation', async () => {
  await temporalConfigured();
  for (const [name, patch] of Object.entries(temporalBad())) {
    const scenario = { ...ownedTemporal(), ...patch };
    for (const action of ['up', 'ps', 'logs', 'stop', 'restart']) {
      const result = await run(['service', 'temporal', action], scenario);
      assert.notEqual(result.status, 0, `${action}: ${name}`);
      assert.doesNotMatch(
        result.log,
        / compose --project-name /,
        `${action}: ${name}`,
      );
    }
  }
});

test('temporal admission refuses a start colliding with another optional port; other actions do not admit', async () => {
  await temporalConfigured();
  const redisFile = join(tree, '.env.redis.ports');
  let saved = null;
  try {
    saved = readFileSync(redisFile, 'utf8');
  } catch {
    // Redis metadata may not exist in this order.
  }
  writeFileSync(
    redisFile,
    `COMPOSE_PROJECT_NAME=${project}\nREDIS_PORT=${temporalPorts[1]}\n`,
    { mode: 0o600 },
  );
  try {
    const up = await run(['service', 'temporal', 'up'], ABSENT_TEMPORAL());
    assert.notEqual(up.status, 0);
    assert.doesNotMatch(up.log, / compose --project-name /);
    const ps = await run(['service', 'temporal', 'ps'], ownedTemporal());
    assert.equal(ps.status, 0, ps.stderr);
  } finally {
    if (saved === null) rmSync(redisFile, { force: true });
    else writeFileSync(redisFile, saved, { mode: 0o600 });
  }
});

test('temporal and redis state never gate or alter the PostgreSQL commands', async () => {
  await temporalConfigured();
  const started = await run(['db']);
  assert.equal(started.status, 0, started.stderr);
  assert.doesNotMatch(started.log, /temporal/);
  const stopped = await run(['stop']);
  assert.equal(stopped.status, 0, stopped.stderr);
  assert.doesNotMatch(stopped.log, /temporal/);
});
