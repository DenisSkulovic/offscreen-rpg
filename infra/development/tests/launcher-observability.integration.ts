// The launcher's commands for the optional observability group and Phoenix. Whether a group belongs to
// this checkout is decided by the real compose-members.ts, from what the Docker stand-in answers.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { SERVICE_PORTS } from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import { composeCalls, createLauncher } from './launcher.fixture.ts';

const OBSERVABILITY = 'compose.observability.yaml';

const PHOENIX = 'compose.phoenix.yaml';

const [OTLP_PORT, GRAFANA_PORT] = SERVICE_PORTS.observability;

const [PHOENIX_PORT] = SERVICE_PORTS.phoenix;

const foreign = ({ observability, phoenix }: DockerState) => {
  observability.directory = '/elsewhere';
  phoenix.directory = '/elsewhere';
};

test.each([
  ['observability', 'up'],
  ['observability', 'stop'],
  ['phoenix', 'up'],
  ['phoenix', 'stop'],
] as const)(
  'DEV-8 a group created from another directory is refused before Compose: %s %s',
  async (service, action) => {
    const launcher = await createLauncher();
    launcher.setup(service);
    await launcher.refuses(
      ['service', service, action],
      /not confirmed as this checkout's/,
      { docker: foreign },
    );
  },
);

test('DEV-14 DEV-49 ps and logs only read, and stop keeps the data', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability');
  const service = (action: string) =>
    launcher.succeeds(['service', 'observability', action]);
  const ps = await service('ps');
  assert.equal(
    ps.stdout,
    `collector running none\nprometheus running none\nloki running none\ntempo running none\ngrafana running none\nOTLP 127.0.0.1:${OTLP_PORT}  Grafana http://127.0.0.1:${GRAFANA_PORT}\n`,
  );
  assert.deepEqual(composeCalls(ps.log, OBSERVABILITY), []);
  const logs = await service('logs');
  assert.deepEqual(composeCalls(logs.log, OBSERVABILITY), [
    'logs --no-color --tail 200',
  ]);
  const stop = await service('stop');
  assert.equal(stop.stdout, 'dev: observability group stopped; data is kept\n');
  assert.deepEqual(composeCalls(stop.log, OBSERVABILITY), [
    'stop --timeout 30',
  ]);
});

test('DEV-14 DEV-49 ps and logs only read, and stop keeps the data', async () => {
  const launcher = await createLauncher();
  launcher.setup('phoenix');
  const service = (action: string) =>
    launcher.succeeds(['service', 'phoenix', action]);
  const ps = await service('ps');
  assert.equal(
    ps.stdout,
    `phoenix running none\nhaproxy running none\nPhoenix http://127.0.0.1:${PHOENIX_PORT}\n`,
  );
  assert.deepEqual(composeCalls(ps.log, PHOENIX), []);
  const logs = await service('logs');
  assert.deepEqual(composeCalls(logs.log, PHOENIX), [
    'logs --no-color --tail 200',
  ]);
  const stop = await service('stop');
  assert.equal(
    stop.stdout,
    'dev: Phoenix stopped; traces and API keys are kept\n',
  );
  assert.deepEqual(composeCalls(stop.log, PHOENIX), ['stop']);
  assert.ok(
    stop.log.includes(` compose --project-name ${launcher.project}-phoenix `),
  );
});

test('DEV-14 DEV-59 up makes the stopped members anew, and keeps the running ones and the data', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability');
  const { log } = await launcher.succeeds(['service', 'observability', 'up']);
  // Without `--stop` it passes over a member that runs, and without `--volumes` it keeps the data.
  assert.deepEqual(composeCalls(log, OBSERVABILITY), [
    'rm --force collector prometheus loki tempo grafana',
    'up --detach --pull never',
  ]);
});

const STARTS = [
  ['up', 'up --detach --pull never'],
  ['restart', 'restart'],
] as const;

test.each(STARTS)(
  'DEV-54 OBG-20 OBG-44 up and restart succeed only when the group is ready, and name what is not: %s',
  async (action, verb) => {
    const launcher = await createLauncher();
    launcher.setup('observability');
    const args = ['service', 'observability', action];
    const { stdout, log } = await launcher.succeeds(args);
    assert.ok(stdout.endsWith(`Grafana http://127.0.0.1:${GRAFANA_PORT}\n`));
    assert.equal(composeCalls(log, OBSERVABILITY).at(-1), verb);
    assert.ok(
      log.includes(
        `\ngroup ready ${GRAFANA_PORT} ${launcher.tree}/.env.observability.grafana\n`,
      ),
      log,
    );
    const late = await launcher.run(args, { groupNotReady: 'loki, tempo' });
    assert.notEqual(late.status, 0);
    assert.match(
      late.stderr,
      /the observability group is not ready: loki, tempo/,
    );
  },
);

test.each(STARTS)(
  'DEV-3 DEV-54 up and restart succeed only when Phoenix answers on its port: %s',
  async (action, verb) => {
    const launcher = await createLauncher();
    launcher.setup('phoenix');
    const args = ['service', 'phoenix', action];
    const { stdout, log } = await launcher.succeeds(args);
    assert.ok(stdout.endsWith(`http://127.0.0.1:${PHOENIX_PORT}\n`));
    assert.deepEqual(composeCalls(log, PHOENIX), [verb]);
    assert.ok(log.includes(`\nphoenix ready ${PHOENIX_PORT} key=unset\n`), log);
    const late = await launcher.run(args, { phoenixReady: false });
    assert.notEqual(late.status, 0);
    assert.ok(
      late.stderr.includes(
        `Phoenix did not answer on 127.0.0.1:${PHOENIX_PORT}`,
      ),
    );
  },
);

test('DEV-7 service phoenix setup forwards one port and never overwrites', async () => {
  const launcher = await createLauncher();
  const created = await launcher.succeeds([
    'service',
    'phoenix',
    'setup',
    '16006',
  ]);
  assert.equal(created.log, '');
  assert.doesNotMatch(created.stdout + created.stderr, /[A-Za-z0-9_-]{43}/);
  const files = ['.env.phoenix', '.env.phoenix.ports'];
  const before = files.map((name) => launcher.read(name));
  await launcher.refuses(
    ['service', 'phoenix', 'setup', '16007'],
    /already exists/,
  );
  assert.deepEqual(
    files.map((name) => launcher.read(name)),
    before,
  );
});

test.todo(
  'OBG-49 an answer that reaches its limit says that there may be more',
);

test.todo('OBG-46 an answer over the limit is refused, never cut');

test('OBG-38 query reads through the group itself', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability');
  const { log } = await launcher.succeeds([
    ...['service', 'observability', 'query'],
    ...['metrics', 'up'],
  ]);
  assert.deepEqual(composeCalls(log, OBSERVABILITY), [
    'exec -T prometheus wget -qO- http://localhost:9090/api/v1/query?query=up',
  ]);
});

test('DEV-8 query is refused for a group of another directory', async () => {
  const launcher = await createLauncher();
  launcher.setup('observability');
  await launcher.refuses(
    ['service', 'observability', 'query', 'metrics', 'up'],
    /not confirmed as this checkout's/,
    { docker: foreign },
  );
});

test.each([
  ['users', 'x'],
  ['logs', 'x', 'y'],
])(
  'OBG-38 a malformed query is refused before any Docker call: %s',
  async (...query) => {
    const launcher = await createLauncher();
    launcher.setup('observability');
    const { log } = await launcher.refuses(
      ['service', 'observability', 'query', ...query],
      /query <logs\|traces\|trace\|metrics>/,
    );
    assert.equal(log, '');
  },
);
