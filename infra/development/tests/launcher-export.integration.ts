// Telemetry export (OBG-24, DEV-42) and the Worker's agent tracing (OBP-11, DEV-42) in `pnpm dev`,
// and what the start of the Worker runs to find out both (DEV-60, DEV-61).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'vitest';
import { SERVICE_PORTS, allMembers } from './docker-state.fixture.ts';
import type { DockerState } from './docker-state.fixture.ts';
import {
  assertNames,
  createLauncher,
  environmentOf,
} from './launcher.fixture.ts';
import type { LauncherRun, RunOptions } from './launcher.fixture.ts';

const TELEMETRY = [
  'DEPLOYMENT_ENVIRONMENT',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_SDK_DISABLED',
];

/** Ambient, or of the group itself: no application gets one. */
const NEVER = [
  'OTEL_EXPORTER_OTLP_HEADERS',
  'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  'GF_SECURITY_ADMIN_PASSWORD',
  'GF_SECURITY_ADMIN_USER',
  'OTLP_PORT',
  'GRAFANA_PORT',
];

const EXPORT_OFF =
  'dev: observability export is off (the observability group is not running); starting without it\n';

/** Each application's action, and the receipt of its start. */
const API = ['api-start', 'API-MAIN'] as const;
const WEB = ['web', 'pnpm exec next'] as const;

const groupStopped = ({ observability }: DockerState) => {
  allMembers(observability, 'exited');
};

/** A checkout with the group, story play and Phoenix set up, and an API that answers. */
async function observedLauncher() {
  const launcher = await createLauncher();
  await launcher.serveApi();
  launcher.setup('observability', 'phoenix');
  return launcher;
}

test.each([API, WEB])(
  'DEV-42 OBG-24 a running Collector adds exactly the three telemetry fields and never a Grafana credential: %s',
  async (action, receipt) => {
    const launcher = await observedLauncher();
    const off = await launcher.succeeds([action], { docker: groupStopped });
    assert.equal(off.stderr, EXPORT_OFF);
    const on = await launcher.succeeds([action]);
    assert.equal(on.stderr, '');
    const before = environmentOf(off.log, receipt);
    assertNames(before, [], [...TELEMETRY, ...NEVER]);
    const after = environmentOf(on.log, receipt);
    assert.deepEqual([...after].sort(), [...before, ...TELEMETRY].sort());
  },
);

test.each<[string, readonly [string, string], (state: DockerState) => void]>([
  [
    'a stopped Collector',
    WEB,
    ({ observability }) => {
      observability.status.collector = 'exited';
    },
  ],
  [
    'a foreign group',
    API,
    ({ observability }) => {
      observability.directory = '/elsewhere';
    },
  ],
])(
  'OBG-24 a stopped Collector or a foreign group starts the applications with export off and one line: %s, %s',
  async (_, [action, receipt], docker) => {
    const launcher = await observedLauncher();
    const { stdout, stderr, log } = await launcher.succeeds([action], {
      docker,
    });
    assert.equal(stderr, EXPORT_OFF);
    assert.equal(stdout, '');
    assertNames(environmentOf(log, receipt), [], [...TELEMETRY, ...NEVER]);
  },
);

test.todo(
  'OBG-47 where the group was never set up, a line says that export is off',
);

test('the launcher leaves no temporary file behind an application', async () => {
  const launcher = await observedLauncher();
  const scratch = join(launcher.tree, 'scratch');
  mkdirSync(scratch);
  await launcher.succeeds(['api-start'], { env: { TMPDIR: scratch } });
  assert.deepEqual(readdirSync(scratch), []);
});

const WORKER_CREDENTIALS = [
  'DATABASE_URL',
  'PAYLOAD_CODEC_KEYS',
  'REDIS_URL',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'MODELS_API_KEY',
];

test('OBG-24 the play worker gets the endpoint and deployment from a running Collector', async () => {
  const launcher = await observedLauncher();
  launcher.setupPlay();
  const { stdout, stderr, log } = await launcher.succeeds(['play', 'worker']);
  assert.equal(stderr, '');
  assert.equal(stdout, '');
  assert.match(log, /^WORKER-MAIN .* sdk-disabled=false /m);
  assertNames(
    environmentOf(log, 'WORKER-MAIN'),
    [...TELEMETRY, ...WORKER_CREDENTIALS],
    NEVER,
  );
});

test('no credential of the worker reaches the check of the telemetry group', async () => {
  const launcher = await observedLauncher();
  launcher.setupPlay();
  const { dockerLog } = await launcher.succeeds(['play', 'worker']);
  assertNames(
    environmentOf(dockerLog, 'docker --context ctx ps --all --quiet'),
    ['PATH'],
    WORKER_CREDENTIALS,
  );
});

test('DEV-60 the start of the Worker reads the base configuration of the checkout once', async () => {
  const launcher = await observedLauncher();
  launcher.setupPlay();
  const started = join(launcher.bin, 'node.log');
  launcher.stub(
    'node',
    `echo "$*" >> "${started}"\nexec "${process.execPath}" "$@"`,
  );
  await launcher.succeeds(['play', 'worker']);
  const reads = launcher
    .read('bin/node.log')
    .split('\n')
    .filter((line) => line.endsWith('/config.ts emit compose'));
  assert.equal(reads.length, 1);
});

test('DEV-61 the programs of the launcher keep what Node compiled, and the Worker is not told of it', async () => {
  const launcher = await observedLauncher();
  launcher.setupPlay();
  const { log } = await launcher.succeeds(['play', 'worker']);
  assertNames(environmentOf(log, 'WORKER-MAIN'), [], ['NODE_COMPILE_CACHE']);
  const kept = join(launcher.tree, 'node_modules/.cache/offscreen-dev');
  assert.ok(existsSync(kept) && readdirSync(kept).length > 0, 'nothing kept');
});

const AGENT_TRACING = ['AGENT_TRACING_API_KEY', 'AGENT_TRACING_ENDPOINT'];

const PHOENIX_SECRETS = [
  'PHOENIX_SECRET',
  'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
  'PHOENIX_API_KEY',
];

const INGEST_KEY = 'a'.repeat(43);

/** A checkout with story play whose Phoenix has given the Worker a key. */
async function tracedLauncher() {
  const launcher = await observedLauncher();
  launcher.setupPlay();
  launcher.write('.env.phoenix.ingest', `PHOENIX_API_KEY=${INGEST_KEY}\n`);
  return launcher;
}

const assertKeyUnseen = ({ log, dockerLog, stdout, stderr }: LauncherRun) => {
  assert.ok(!`${log}${dockerLog}${stdout}${stderr}`.includes(INGEST_KEY));
};

test('DEV-42 OBP-11 a running Phoenix that accepts the key gives the worker the endpoint and key', async () => {
  const launcher = await tracedLauncher();
  const result = await launcher.succeeds(['play', 'worker']);
  assert.equal(result.stderr, '');
  assertNames(
    environmentOf(result.log, 'WORKER-MAIN'),
    AGENT_TRACING,
    PHOENIX_SECRETS,
  );
  const [port] = SERVICE_PORTS.phoenix;
  assert.ok(result.log.includes(`\nphoenix accepts ${port} key=set\n`));
  assert.equal(launcher.read('bin/phoenix-key'), INGEST_KEY);
  assertKeyUnseen(result);
});

test.each([API, WEB])(
  'DEV-42 no other application gets the tracing key: %s',
  async (action, receipt) => {
    const launcher = await tracedLauncher();
    const { log } = await launcher.succeeds([action]);
    assertNames(
      environmentOf(log, receipt),
      [],
      [...AGENT_TRACING, ...PHOENIX_SECRETS],
    );
  },
);

test.each<[string, RunOptions, string]>([
  [
    'its relay is stopped',
    {
      docker: ({ phoenix }) => {
        phoenix.status.haproxy = 'exited';
      },
    },
    'Phoenix is not running',
  ],
  [
    'it refuses the key',
    { phoenixAnswer: 'refused' },
    'Phoenix refused the key in .env.phoenix.ingest; save a current system key there',
  ],
  [
    'it does not answer',
    { phoenixAnswer: 'unreachable' },
    'Phoenix did not answer',
  ],
])(
  'OBP-11 the worker starts untraced and says why when Phoenix cannot trace: %s',
  async (_, options, reason) => {
    const launcher = await tracedLauncher();
    const result = await launcher.succeeds(['play', 'worker'], options);
    assert.equal(
      result.stderr,
      `dev: agent tracing is off (${reason}); starting without it\n`,
    );
    assertNames(environmentOf(result.log, 'WORKER-MAIN'), [], AGENT_TRACING);
    assertKeyUnseen(result);
  },
);

test('OBP-11 the worker starts untraced when others can read the key file, and the key is not used', async () => {
  const launcher = await tracedLauncher();
  launcher.write(
    '.env.phoenix.ingest',
    `PHOENIX_API_KEY=${INGEST_KEY}\n`,
    0o644,
  );
  const result = await launcher.succeeds(['play', 'worker']);
  assert.match(result.stderr, /\.env\.phoenix\.ingest is invalid/);
  assertNames(environmentOf(result.log, 'WORKER-MAIN'), [], AGENT_TRACING);
  assert.ok(!existsSync(join(launcher.bin, 'phoenix-key')));
});
