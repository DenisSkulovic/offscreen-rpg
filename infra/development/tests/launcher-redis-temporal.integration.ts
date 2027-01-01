// The launcher's commands for the optional Redis and Temporal services.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ID } from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import {
  AMBIENT,
  assertNames,
  composeCalls,
  createLauncher,
  environmentOf,
} from './launcher.fixture.ts';

type Change = (state: DockerState) => void;

test('redis stop verifies the owned resource first and runs one literal Compose call', async () => {
  const launcher = await createLauncher();
  launcher.setup('redis');
  const { log, dockerLog } = await launcher.succeeds([
    'service',
    'redis',
    'stop',
  ]);
  const { tree, project } = launcher;
  const calls = log.trim().split('\n');
  assert.match(calls[0] ?? '', /^docker context inspect ctx /);
  assert.ok(calls.some((call) => call.includes(' container inspect ')));
  const compose = `docker --context ctx compose --project-name ${project} --project-directory ${tree} --env-file ${tree}/.env.redis.ports -f ${tree}/compose.redis.yaml stop redis`;
  assert.deepEqual(
    calls.filter((call) => call.includes(' compose ')),
    [compose],
  );
  assert.equal(calls.at(-1), compose);
  assertNames(
    environmentOf(dockerLog, compose),
    ['COMPOSE_PROJECT_NAME', 'REDIS_PORT', 'DOCKER_CONTEXT'],
    [
      ...AMBIENT,
      'REDISCLI_AUTH',
      'CACHE_REDIS_URL',
      'DATABASE_URL',
      'BETTER_AUTH_SECRET',
    ],
  );
});

test.each([
  ['redis', 'up', ['up -d --wait redis']],
  ['redis', 'ps', ['ps redis']],
  ['redis', 'logs', ['logs redis']],
  ['temporal', 'up', ['up -d --wait temporal', 'up -d --wait temporal-relay']],
  ['temporal', 'stop', ['stop temporal temporal-relay']],
] as const)(
  '%s %s is one literal Compose call and keeps the volume',
  async (service, action, calls) => {
    const launcher = await createLauncher();
    launcher.setup(service);
    const { log } = await launcher.succeeds(['service', service, action]);
    assert.deepEqual(composeCalls(log, `compose.${service}.yaml`), calls);
  },
);

test('DEV-5 this checkout’s volume and network are found however many others the machine has', async () => {
  const launcher = await createLauncher();
  launcher.setup('temporal');
  const others = Array.from(
    { length: 20_000 },
    (_, index) => `other-${String(index)}`,
  );
  await launcher.succeeds(['service', 'temporal', 'ps'], {
    docker(state) {
      state.volumes = [state.temporal.volume?.name, ...others].join('\n');
      state.networks = [state.temporal.network?.name, ...others].join('\n');
    },
  });
});

// One state for each guard of resource_state that the PostgreSQL launcher test does not reach.
test.each<[string, string, Change, RegExp]>([
  [
    'an unreadable list of containers',
    'up',
    ({ redis }) => {
      redis.byName = null;
    },
    /Docker does not answer/,
  ],
  [
    'two different containers',
    'stop',
    ({ redis }) => {
      redis.byName = 'e'.repeat(12);
    },
    /conflicting Redis containers/,
  ],
  [
    'an unreadable list of networks',
    'restart',
    (state) => {
      state.networks = null;
    },
    /Docker networks are unreadable/,
  ],
  [
    'another network',
    'stop',
    ({ redis }) => {
      redis.container.networks = { other: {} };
    },
    /not owned by this checkout \(networks\)/,
  ],
  [
    'a further mount',
    'up',
    ({ redis }) => {
      redis.container.mounts.push({
        Type: 'bind',
        Source: '/',
        Destination: '/x',
      });
    },
    /not owned by this checkout \(mounts\)/,
  ],
])(
  'foreign, ambiguous or unreadable Redis state is refused without any mutation: %s, %s',
  async (_, action, docker, why) => {
    const launcher = await createLauncher();
    launcher.setup('redis');
    await launcher.refuses(['service', 'redis', action], why, { docker });
  },
);

// One state for each guard that neither the PostgreSQL nor the Redis test reaches.
test.each<[string, string, Change, RegExp]>([
  [
    'an unreadable context',
    'up',
    (state) => {
      state.engine = null;
    },
    /no readable context under the name in DOCKER_CONTEXT/,
  ],
  [
    'two containers',
    'stop',
    ({ temporal }) => {
      temporal.byLabel = `${ID.temporal}\n${'e'.repeat(12)}`;
    },
    /ambiguous Temporal containers/,
  ],
  [
    'an unreadable list of volumes',
    'restart',
    (state) => {
      state.volumes = null;
    },
    /Docker volumes are unreadable/,
  ],
  [
    'no volume',
    'up',
    (state) => {
      state.volumes = 'other';
    },
    /not owned by this checkout \(volume missing\)/,
  ],
  [
    'a volume of another project',
    'stop',
    ({ temporal }) => {
      Object.assign(temporal.volume?.labels ?? {}, {
        'com.docker.compose.project': 'other',
      });
    },
    /not owned by this checkout \(volume labels\)/,
  ],
  [
    'no network',
    'restart',
    (state) => {
      state.networks = 'other';
    },
    /not owned by this checkout \(network missing\)/,
  ],
  [
    'a port open to the network',
    'up',
    ({ temporal }) => {
      Object.assign(temporal.container.ports['7233/tcp']?.[0] ?? {}, {
        HostIp: '0.0.0.0',
      });
    },
    /not owned by this checkout \(port mapping\)/,
  ],
])(
  'foreign, ambiguous or unreadable Temporal state is refused without any mutation: %s, %s',
  async (_, action, docker, why) => {
    const launcher = await createLauncher();
    launcher.setup('temporal');
    await launcher.refuses(['service', 'temporal', action], why, { docker });
  },
);

test('DEV-8 a Temporal relay that another folder made is refused without any mutation', async () => {
  const launcher = await createLauncher();
  launcher.setup('temporal');
  await launcher.refuses(
    ['service', 'temporal', 'stop'],
    /not owned by this checkout \(label com\.docker\.compose\.project\.working_dir\)/,
    {
      docker(state) {
        state['temporal-relay'].container.labels[
          'com.docker.compose.project.working_dir'
        ] = '/elsewhere';
      },
    },
  );
});

const staleRelay: Change = (state) => {
  state['temporal-relay'].started = '2027-01-01T09:59:59.5Z';
};

const unhealthyRelay: Change = (state) => {
  state['temporal-relay'].container.health.Status = 'unhealthy';
};

const noRelay: Change = (state) => {
  state['temporal-relay'].byLabel = '';
  state['temporal-relay'].byName = '';
};

test.each<[string, Change]>([
  ['started before its server', staleRelay],
  ['unhealthy', unhealthyRelay],
  ['not there', noRelay],
])(
  'DEV-3 temporal up makes a relay anew that is %s, once the server is up',
  async (_, docker) => {
    const launcher = await createLauncher();
    launcher.setup('temporal');
    const { log } = await launcher.succeeds(['service', 'temporal', 'up'], {
      docker,
    });
    assert.deepEqual(composeCalls(log, 'compose.temporal.yaml'), [
      'up -d --wait temporal',
      'up -d --wait --no-deps --force-recreate temporal-relay',
    ]);
  },
);

test.each<[string, Change]>([
  ['started before its server', staleRelay],
  ['unhealthy', unhealthyRelay],
  ['not there', noRelay],
])(
  'DEV-49 status tells that Temporal is not healthy where the relay is %s',
  async (_, docker) => {
    const launcher = await createLauncher();
    launcher.setup('temporal');
    const { stdout } = await launcher.run(['status'], { docker });
    assert.match(stdout, /^temporal +not healthy +127/m);
  },
);

test('DEV-27 temporal stop stops a relay whose server is gone', async () => {
  const launcher = await createLauncher();
  launcher.setup('temporal');
  const { log } = await launcher.succeeds(['service', 'temporal', 'stop'], {
    docker(state) {
      state.temporal.byLabel = '';
      state.temporal.byName = '';
    },
  });
  assert.deepEqual(composeCalls(log, 'compose.temporal.yaml'), [
    'stop temporal temporal-relay',
  ]);
});
