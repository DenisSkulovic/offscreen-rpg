// The launcher's commands over all backing services, and what each service may be asked.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { DATABASE_PORT } from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import { composeCalls, createLauncher } from './launcher.fixture.ts';

const foreignRedis = ({ redis }: DockerState) => {
  redis.container.labels['com.docker.compose.project'] = 'other';
};

test.todo('DEV-32 up refuses where memory or disk is short, or cannot be read');

test.todo(
  'DEV-50 a command of its own deletes the data of the named projects after a confirmation',
);

test.todo('DEV-56 what up would change is shown without changing it');

test.each([
  ['up', 'redis'],
  ['up', 'grafana'],
  ['stop-all', 'redis'],
  ['status', 'redis'],
  ['db', 'redis'],
  ['migrate', 'redis'],
  ['dev', 'redis'],
  ['service', 'other', 'up'],
  ['service', 'redis', 'down'],
  ['service', 'redis', 'up', 'now'],
  ['service', 'phoenix', 'up', 'now'],
  ['service', 'redis', 'setup'],
  ['service', 'rabbitmq', 'setup', '15672'],
  ['admin', 'setup'],
  ['data', 'drop'],
  ['data', 'statements', 'all'],
  ['play', 'prepare'],
])(
  'DEV-55 an unknown, missing or surplus argument changes nothing: %s %s',
  async (...args) => {
    const launcher = await createLauncher();
    for (const service of ['redis', 'temporal', 'objects'] as const) {
      launcher.setup(service);
    }
    await launcher.refuses(args, /usage: /);
  },
);

test('DEV-26 up starts PostgreSQL, names the service that fails and passes over what is not set up', async () => {
  const launcher = await createLauncher();
  launcher.setup('redis');
  const up = await launcher.run(['up'], { docker: foreignRedis });
  assert.notEqual(up.status, 0);
  assert.deepEqual(
    composeCalls(up.log, 'compose.yaml').at(-1),
    'up -d --wait postgres',
  );
  assert.match(up.stdout, /^postgres +up$/m);
  assert.match(up.stdout, /^redis +failed$/m);
  assert.match(up.stderr, /Redis resource is not owned/);
  assert.doesNotMatch(up.log, /temporal|objects|observability/);
});

test.each([['service', 'objects', 'up'], ['up'], ['play', 'prepare', '19533']])(
  'DEV-90 the expiry rule is put into force in the object store: %s %s',
  async (...args) => {
    const launcher = await createLauncher();
    launcher.setupPlay();
    const { log } = await launcher.succeeds(args);
    // No question to the store without a time limit.
    assert.doesNotMatch(
      log,
      /^docker (?!.* timeout \d+ weed shell).* weed shell/m,
    );
    assert.match(
      composeCalls(log, 'compose.objects.yaml').join('\n'),
      /^exec -T objects sh -s -- offscreen-dev 5$/m,
    );
  },
);

test('DEV-26 DEV-31 up succeeds where only PostgreSQL is set up', async () => {
  const launcher = await createLauncher();
  const { stdout } = await launcher.succeeds(['up']);
  assert.match(stdout, /^postgres +up$/m);
});

test('DEV-26 DEV-80 up and stop take RabbitMQ with the rest once it is set up', async () => {
  const launcher = await createLauncher();
  launcher.setup('rabbitmq');
  const up = await launcher.succeeds(['up']);
  assert.match(up.stdout, /^rabbitmq +up$/m);
  assert.deepEqual(composeCalls(up.log, 'compose.rabbitmq.yaml'), [
    'up -d --wait rabbitmq',
  ]);
  const stop = await launcher.succeeds(['stop-all']);
  assert.deepEqual(composeCalls(stop.log, 'compose.rabbitmq.yaml'), [
    'stop rabbitmq',
  ]);
});

test('DEV-26 up starts the Grafana group with the rest, and leaves Phoenix to its own command', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability', 'phoenix');
  const { stdout, log } = await launcher.succeeds(['up']);
  assert.match(stdout, /^postgres +up$/m);
  assert.match(stdout, /^observability +up$/m);
  assert.equal(
    composeCalls(log, 'compose.observability.yaml').at(-1),
    'up --detach --pull never',
  );
  assert.deepEqual(composeCalls(log, 'compose.phoenix.yaml'), []);
});

test('DEV-26 up names a Grafana group that is not ready, and starts the others all the same', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability');
  const up = await launcher.run(['up'], { groupNotReady: 'loki' });
  assert.notEqual(up.status, 0);
  assert.match(up.stdout, /^postgres +up$/m);
  assert.match(up.stdout, /^observability +failed$/m);
  assert.match(up.stderr, /the observability group is not ready: loki/);
});

test('DEV-27 stop names the service that fails and still stops the others', async () => {
  const launcher = await createLauncher();
  launcher.setup('redis');
  const stop = await launcher.run(['stop-all'], { docker: foreignRedis });
  assert.notEqual(stop.status, 0);
  assert.deepEqual(composeCalls(stop.log, 'compose.yaml'), ['stop postgres']);
  assert.match(stop.stdout, /^redis +failed$/m);
});

test('DEV-49 status prints one line for each service and only reads', async () => {
  const launcher = await createLauncher();
  const { stdout, log } = await launcher.succeeds(['status']);
  const [services = ''] = stdout.split('\n\n');
  assert.deepEqual(services.split(/ *\n/), [
    `postgres       up           127.0.0.1:${DATABASE_PORT}`,
    'redis          not set up',
    'rabbitmq       not set up',
    'temporal       not set up',
    'objects        not set up',
    'observability  not set up',
    'phoenix        not set up',
  ]);
  assert.doesNotMatch(log, / (up|start|stop|restart|rm) /);
});

test.each<[string, (state: DockerState) => void]>([
  [
    'stopped',
    ({ postgres }) => {
      postgres.container.status = 'exited';
    },
  ],
  [
    'not healthy',
    ({ postgres }) => {
      postgres.container.health.Status = 'unhealthy';
    },
  ],
])('DEV-49 status tells a service that is %s', async (word, docker) => {
  const launcher = await createLauncher();
  const { stdout } = await launcher.run(['status'], { docker });
  assert.match(stdout, new RegExp(`^postgres +${word} +127`, 'm'));
});

test.each([
  ['redis', 'down'],
  ['redis', 'stop', '-v'],
  ['temporal', 'down', '-v'],
  ['observability', 'down'],
  ['phoenix', 'down'],
  ['postgres', 'down'],
])(
  'a service takes only its literal actions, so nothing can remove its container or volume: %s %s',
  async (...args) => {
    const launcher = await createLauncher();
    launcher.setup('redis', 'temporal', 'observability', 'phoenix');
    const { log } = await launcher.refuses(['service', ...args], /^dev: /m);
    assert.equal(log, '');
  },
);

test.each(['up', 'stop-all'])(
  'DEV-62 where Docker does not answer, each service that fails says so: %s',
  async (action) => {
    const launcher = await createLauncher();
    launcher.setup('redis', 'observability');
    const { status, stderr } = await launcher.run([action], {
      docker: (state) => {
        state.stopped = true;
      },
    });
    assert.notEqual(status, 0);
    assert.equal(stderr.match(/^dev: Docker does not answer\./gm)?.length, 3);
    assert.doesNotMatch(stderr, /context|not confirmed/i);
  },
);

test('DEV-49 DEV-62 status says once why its services are unknown', async () => {
  const launcher = await createLauncher();
  launcher.setup('redis', 'temporal', 'observability', 'phoenix');
  const { stdout, stderr } = await launcher.succeeds(['status'], {
    docker: (state) => {
      state.stopped = true;
    },
  });
  assert.equal(stdout.match(/ unknown +127/gm)?.length, 5);
  assert.match(stderr, /^dev: Docker does not answer\.[^\n]*\n$/);
});
