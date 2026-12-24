import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setupPlay } from '../config/play.mjs';
import { setupService } from '../config/services.mjs';
import {
  PHX,
  all,
  bin,
  configured,
  configuredPhoenix,
  freePort,
  keysOf,
  mainKeys,
  obsAnswer,
  owned,
  ownedRedis,
  ownedTemporal,
  phoenixPort,
  ports,
  project,
  receipts,
  repo,
  run,
  stub,
  temporalConfigured,
  tree,
} from './launcher.fixture.mjs';

// Export activation in `pnpm dev` (OBG-24, OBG-25). The stand-ins are the fixture's.
const TELEMETRY = [
  'DEPLOYMENT_ENVIRONMENT',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_SDK_DISABLED',
];

const APPS = [
  ['api-start', (log) => mainKeys(log, 'API-MAIN')],
  ['web', (log) => keysOf(log, 'pnpm exec next')],
];

const EXPORT_OFF =
  'dev: observability export is off (the observability group is not running); starting without it\n';

/** Launches one application with scripted ownership answers and a private TMPDIR that must be left empty. */
async function appRun(action, answers, scenario = owned(), extraEnv = {}) {
  writeFileSync(join(bin, 'members.json'), JSON.stringify(answers));
  writeFileSync(join(bin, 'members-env.log'), '');
  const scratch = mkdtempSync(join(tree, 'tmp-'));
  const result = await run(action.split(' '), scenario, {
    TMPDIR: scratch,
    OTEL_EXPORTER_OTLP_HEADERS: 'ambient',
    OTEL_EXPORTER_OTLP_TRACES_HEADERS: 'ambient',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'ambient',
    OTEL_SDK_DISABLED: 'ambient',
    ...extraEnv,
  });
  assert.deepEqual(readdirSync(scratch), [], 'scratch is removed before exec');
  rmSync(scratch, { recursive: true });
  return result;
}

function assertDisabled(result, keys, name) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, EXPORT_OFF, name);
  assert.equal(result.stdout, '', name);
  const got = keys(result.log);
  for (const key of [...TELEMETRY, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

function configuredObservability() {
  if (!existsSync(join(tree, '.env.observability.ports')))
    setupService(tree, 'observability', { port: '24317', uiPort: '23000' });
}

function withoutObservability(body) {
  configuredObservability();
  const paths = ['.env.observability.ports', '.env.observability.grafana'].map(
    (path) => join(tree, path),
  );
  for (const path of paths) renameSync(path, `${path}.away`);
  return Promise.resolve()
    .then(body)
    .finally(() => {
      for (const path of paths) renameSync(`${path}.away`, path);
    });
}

test('OBG-24 without observability configuration the applications start with export off and no group call', async () => {
  await withoutObservability(async () => {
    for (const [action, keys] of APPS) {
      const result = await appRun(action, []);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.doesNotMatch(result.log, /^members .* collector /m);
      for (const key of TELEMETRY) assert.ok(!keys(result.log).has(key), key);
    }
  });
});

test('OBG-24 OBG-25 a running Collector adds exactly the three telemetry fields and never a Grafana credential', async () => {
  configuredObservability();
  for (const [action, keys] of APPS) {
    const off = await appRun(action, [obsAnswer(all('exited'))]);
    assertDisabled(off, keys, `${action}: stopped`);
    const on = await appRun(action, [obsAnswer(all('running'))]);
    assert.equal(on.status, 0, on.stderr);
    assert.equal(on.stderr, '');
    assert.equal(on.stdout, '');
    assert.deepEqual(
      [...keys(on.log)].filter((key) => !keys(off.log).has(key)).sort(),
      TELEMETRY,
      action,
    );
    for (const key of keys(off.log)) assert.ok(keys(on.log).has(key), key);
    for (const key of [
      'OTEL_EXPORTER_OTLP_HEADERS',
      'GF_SECURITY_ADMIN_PASSWORD',
      'GF_SECURITY_ADMIN_USER',
      'OTLP_PORT',
      'GRAFANA_PORT',
    ])
      assert.ok(!keys(on.log).has(key), `${action}: ${key}`);
  }
});

test('OBG-24 a stopped, absent or foreign group starts the applications with export off and one line', async () => {
  configuredObservability();
  for (const [action, keys] of APPS) {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      [
        'collector stopped',
        obsAnswer(['exited', 'running', 'running', 'running', 'running']),
      ],
      ['foreign', null],
    ])
      assertDisabled(
        await appRun(action, [answer]),
        keys,
        `${action}: ${name}`,
      );
  }
});

// `play worker`. Its role already says OTEL_SDK_DISABLED=true, so only the other two fields are new.
const ENDPOINT_FIELDS = TELEMETRY.filter((key) => key !== 'OTEL_SDK_DISABLED');

const WORKER_CREDENTIALS = [
  'DATABASE_URL',
  'PAYLOAD_CODEC_KEYS',
  'REDIS_URL',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'MODELS_API_KEY',
];

function ownedObjects(port) {
  return {
    volume: {
      name: `${project}_objects-data`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.volume': 'objects-data',
      },
    },
    network: {
      name: `${project}_objects`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.network': 'objects',
      },
    },
    container: {
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.service': 'objects',
        'com.docker.compose.project.working_dir': tree,
        'com.docker.compose.project.config_files': `${tree}/compose.objects.yaml`,
        'com.docker.compose.container-number': '1',
        'com.docker.compose.oneoff': 'False',
      },
      ports: { '8333/tcp': [{ HostIp: '127.0.0.1', HostPort: port }] },
      mounts: [
        {
          Type: 'volume',
          Name: `${project}_objects-data`,
          Destination: '/data',
        },
        {
          Type: 'bind',
          Source: `${tree}/.offscreen-dev-runtime/objects/s3.json`,
          Destination: '/etc/offscreen/s3.json',
          RW: false,
        },
      ],
      networks: { [`${project}_objects`]: {} },
      status: 'running',
      health: { Status: 'healthy' },
    },
  };
}

/** A docker stub that, unlike the shared one, answers for all four services `play` checks at once. */
function playDockerStub(objectsPort) {
  const dir = join(bin, 'play');
  mkdirSync(dir, { recursive: true });
  const services = {
    postgres: owned(),
    redis: ownedRedis(),
    temporal: ownedTemporal(),
    objects: ownedObjects(objectsPort),
  };
  const volumes = [];
  const networks = [];
  const cases = [];
  const answer = (pattern, file, value) => {
    writeFileSync(join(dir, file), `${JSON.stringify(value)}\n`);
    cases.push(`${pattern}) cat "$dir/play/${file}" ;;`);
  };
  Object.entries(services).forEach(([service, state], index) => {
    const id = 'abcd'[index].repeat(12);
    for (const [kind, list] of [
      ['volume', volumes],
      ['network', networks],
    ]) {
      const resource = state[kind];
      if (!resource) continue;
      list.push(resource.name);
      answer(
        `*" ${kind} inspect "*" ${resource.name} "*`,
        `${service}.${kind}`,
        resource,
      );
    }
    answer(
      `*" container inspect "*" ${id} "*`,
      `${service}.container`,
      state.container,
    );
    cases.push(`*"service=${service} "*|*"-${service}-1\\$ "*) echo ${id} ;;`);
  });
  return `dir="$(dirname "$0")"
echo "docker $*" >> "$dir/receipts.log"
if [ -f "$dir/dockerfail" ]; then fail="$(cat "$dir/dockerfail")"
  case " $* " in *"$fail"*) exit 1 ;; esac; fi
case " $* " in
" context inspect "*) echo 'unix:///var/run/docker.sock|false' ;;
*" volume ls "*) printf '%s\\n' ${volumes.join(' ')} ;;
*" network ls "*) printf '%s\\n' ${networks.join(' ')} ;;
*" port postgres 5432 "*) echo 127.0.0.1:${ports.pg} ;;
${cases.join('\n')}
esac`;
}

let objectsPort;

/**
 * Live-mode story play (fake provider key, no call is made) so the Worker holds every credential it
 * can. The play files are removed again: they would also change what the API role receives.
 */
async function withPlayWorker(body) {
  configuredObservability();
  await configured();
  await temporalConfigured();
  if (!objectsPort) {
    objectsPort = await freePort();
    setupService(tree, 'objects', { port: objectsPort });
    mkdirSync(join(tree, 'apps/worker/dist'), { recursive: true });
    writeFileSync(
      join(tree, 'apps/worker/dist/main.js'),
      `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'WORKER-MAIN sdk-disabled=' + process.env.OTEL_SDK_DISABLED + ' ' + Object.keys(process.env).sort().join(',') + '\\n');`,
    );
  }
  setupPlay(tree, await freePort());
  const playFiles = [
    '.env.play',
    '.env.play.provider',
    '.env.play.route.json',
  ].map((name) => join(tree, name));
  writeFileSync(playFiles[1], 'MODELS_API_KEY=fake-key\n', { mode: 0o600 });
  writeFileSync(
    playFiles[2],
    JSON.stringify({
      transport: 'live',
      routeId: 'live-test',
      routeVersion: '1',
      supplier: 'openrouter',
      providerId: 'openai',
      modelId: 'openai/gpt-4o-mini',
      issuer: 'dev',
      billingNamespace: 'dev',
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      priceVersion: 'dev-1',
      unitPrices: {
        inputMicrousdPerMillionTokens: '150000',
        outputMicrousdPerMillionTokens: '600000',
      },
      maxInputTokensPerStep: 128_000,
      maxPhysicalDispatches: 1,
      maxOutputTokensPerStep: 8192,
      capMicrousd: {
        initialization: '300000',
        opening: '250000',
        continuation: '200000',
      },
    }),
    { mode: 0o600 },
  );
  const shared = join(bin, 'docker');
  renameSync(shared, `${shared}.shared`);
  stub('docker', playDockerStub(objectsPort));
  try {
    await body();
  } finally {
    renameSync(`${shared}.shared`, shared);
    for (const path of playFiles) rmSync(path, { force: true });
  }
}

function assertWorkerExportOff(result, name, stderr) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, stderr, name);
  assert.match(result.log, /^WORKER-MAIN sdk-disabled=true /m, name);
  const got = mainKeys(result.log, 'WORKER-MAIN');
  for (const key of [...ENDPOINT_FIELDS, 'OTEL_EXPORTER_OTLP_HEADERS'])
    assert.ok(!got.has(key), `${name}: ${key}`);
}

test('OBG-24 the play worker gets the endpoint and deployment from a running Collector', async () => {
  await withPlayWorker(async () => {
    const off = await appRun('play worker', [obsAnswer(all('exited'))]);
    const on = await appRun('play worker', [obsAnswer(all('running'))]);
    assert.equal(on.status, 0, on.stderr);
    assert.equal(on.stderr, '');
    assert.equal(on.stdout, '');
    assert.match(on.log, /^WORKER-MAIN sdk-disabled=false /m);
    const offKeys = mainKeys(off.log, 'WORKER-MAIN');
    const onKeys = mainKeys(on.log, 'WORKER-MAIN');
    assert.deepEqual(
      [...onKeys].filter((key) => !offKeys.has(key)).sort(),
      ENDPOINT_FIELDS,
    );
    for (const key of offKeys) assert.ok(onKeys.has(key), key);
    for (const key of WORKER_CREDENTIALS)
      assert.ok(onKeys.has(key), `worker: ${key}`);
    const group = readFileSync(join(bin, 'members-env.log'), 'utf8');
    for (const key of WORKER_CREDENTIALS)
      assert.ok(!group.includes(key), `group child: ${key}`);
  });
});

test('OBG-24 the play worker launches with export off when the group is not running or not configured', async () => {
  await withPlayWorker(async () => {
    for (const [name, answer] of [
      ['absent', obsAnswer(all('absent'))],
      ['stopped', obsAnswer(all('exited'))],
      ['foreign', null],
    ])
      assertWorkerExportOff(
        await appRun('play worker', [answer]),
        name,
        EXPORT_OFF,
      );
    await withoutObservability(async () => {
      const result = await appRun('play worker', []);
      assertWorkerExportOff(result, 'not configured', '');
      assert.doesNotMatch(result.log, /^members .* collector /m);
    });
  });
});

// The story Worker's agent tracing activation (OBP-11, OBP-12). The stand-ins above answer for Phoenix.
const AGENT_TRACING = ['AGENT_TRACING_API_KEY', 'AGENT_TRACING_ENDPOINT'];

const PHOENIX_INGEST_KEY = 'a'.repeat(43);

const tracingOff = (reason) =>
  `dev: agent tracing is off (${reason}); starting without it\n`;

function writePhoenixIngest(
  body = `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\n`,
  mode = 0o600,
) {
  const path = join(tree, '.env.phoenix.ingest');
  rmSync(path, { force: true });
  writeFileSync(path, body, { mode });
  chmodSync(path, mode);
}

/** Starts the Worker with the observability group stopped and the given Phoenix answers. */
function workerRun(phoenixMembers, accepts = 'accepted') {
  writeFileSync(
    join(bin, 'phoenix-members.json'),
    JSON.stringify(phoenixMembers),
  );
  writeFileSync(join(bin, 'phoenix-accepts.json'), JSON.stringify(accepts));
  rmSync(join(bin, 'phoenix-key'), { force: true });
  return appRun('play worker', [obsAnswer(all('exited'))]);
}

function assertTracingOff(result, name, reason) {
  assert.equal(result.status, 0, `${name}: ${result.stderr}`);
  assert.equal(result.stderr, `${EXPORT_OFF}${tracingOff(reason)}`, name);
  const got = mainKeys(result.log, 'WORKER-MAIN');
  for (const key of AGENT_TRACING) assert.ok(!got.has(key), `${name}: ${key}`);
  assert.ok(!result.log.includes(PHOENIX_INGEST_KEY), name);
}

test('OBP-11 without an ingest key file the worker starts untraced, silently and without asking Phoenix', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    const result = await workerRun([PHX('running')]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, EXPORT_OFF);
    assert.doesNotMatch(result.log, /^(members .* phoenix haproxy|phoenix )/m);
    for (const key of AGENT_TRACING)
      assert.ok(!mainKeys(result.log, 'WORKER-MAIN').has(key), key);
  });
});

test('OBP-11 OBP-12 a running Phoenix that accepts the key gives the worker alone the endpoint and key', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    writePhoenixIngest();
    try {
      const on = await workerRun([PHX('running')]);
      assert.equal(on.status, 0, on.stderr);
      assert.equal(on.stderr, EXPORT_OFF);
      assert.deepEqual(
        [...mainKeys(on.log, 'WORKER-MAIN')]
          .filter((key) => key.startsWith('AGENT_TRACING'))
          .sort(),
        AGENT_TRACING,
      );
      assert.equal(
        readFileSync(join(bin, 'phoenix-key'), 'utf8'),
        PHOENIX_INGEST_KEY,
      );
      assert.match(
        on.log,
        new RegExp(`^phoenix accepts ${phoenixPort} key=set$`, 'm'),
      );
      assert.ok(!(on.log + on.stdout + on.stderr).includes(PHOENIX_INGEST_KEY));
      for (const [action, keys] of APPS) {
        const app = await appRun(action, [obsAnswer(all('exited'))]);
        assert.equal(app.status, 0, app.stderr);
        for (const key of [
          ...AGENT_TRACING,
          'PHOENIX_SECRET',
          'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
          'PHOENIX_API_KEY',
        ])
          assert.ok(!keys(app.log).has(key), `${action}: ${key}`);
      }
      for (const key of [
        'PHOENIX_SECRET',
        'PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD',
        'PHOENIX_API_KEY',
      ])
        assert.ok(!mainKeys(on.log, 'WORKER-MAIN').has(key), key);
    } finally {
      rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    }
  });
});

test('OBP-11 a stopped, foreign or key-refusing Phoenix, or an invalid key file, starts the worker untraced and says why', async () => {
  await configuredPhoenix();
  await withPlayWorker(async () => {
    try {
      writePhoenixIngest();
      for (const [name, members] of [
        ['absent', [PHX('absent')]],
        ['stopped', [PHX('exited')]],
        ['relay stopped', [PHX('running', 'exited')]],
        ['foreign', [null]],
      ])
        assertTracingOff(
          await workerRun(members),
          name,
          'Phoenix is not running',
        );
      assertTracingOff(
        await workerRun([PHX('running')], 'refused'),
        'refused',
        'Phoenix refused the key in .env.phoenix.ingest; save a current system key there',
      );
      assertTracingOff(
        await workerRun([PHX('running')], 'unreachable'),
        'unreachable',
        'Phoenix did not answer',
      );
      for (const [name, body, mode] of [
        ['loose mode', `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\n`, 0o644],
        [
          'extra entry',
          `PHOENIX_API_KEY=${PHOENIX_INGEST_KEY}\nOTHER=1\n`,
          0o600,
        ],
        ['bad key', 'PHOENIX_API_KEY=has space\n', 0o600],
      ]) {
        writePhoenixIngest(body, mode);
        const result = await workerRun([PHX('running')]);
        assertTracingOff(result, name, '.env.phoenix.ingest is invalid');
        assert.doesNotMatch(result.log, /^phoenix accepts/m, name);
      }
    } finally {
      rmSync(join(tree, '.env.phoenix.ingest'), { force: true });
    }
  });
});

const HOSTILE_INSPECTION = {
  DEV_INSPECTORS: 'ambient',
  PREVIEW_REDIS_URL: 'ambient',
  PREVIEW_SUBSCRIBER_REDIS_URL: 'ambient',
  OFFSCREEN_DEV_WORKBENCH: '1',
};

const SCRIPTS = ['dev.sh', 'dev-actions.sh'];

/** Appends one line to a fixture role file for the duration of `body`. */
async function withRoleLine(name, line, body) {
  const path = join(tree, name);
  const original = readFileSync(path, 'utf8');
  writeFileSync(path, `${original}${line}\n`);
  try {
    await body();
  } finally {
    writeFileSync(path, original);
  }
}

async function launch(action, script) {
  writeFileSync(join(bin, 'members.json'), '[null]');
  const result = await run(
    action.split(' '),
    owned(),
    HOSTILE_INSPECTION,
    script,
  );
  assert.equal(result.status, 0, `${script} ${action}: ${result.stderr}`);
  return result;
}

test('inherited inspection settings reach neither the API nor Web', async () => {
  for (const script of SCRIPTS) {
    const api = mainKeys((await launch('api-start', script)).log, 'API-MAIN');
    assert.ok(!api.has('DEV_INSPECTORS'), script);
    assert.ok(!api.has('PREVIEW_SUBSCRIBER_REDIS_URL'), script);
    const web = keysOf((await launch('web', script)).log, 'pnpm exec next');
    assert.ok(!web.has('OFFSCREEN_DEV_WORKBENCH'), script);
  }
});

test('the role files turn inspection on for the API and Web, and never preview', async () => {
  await withRoleLine('.env.web', 'OFFSCREEN_DEV_WORKBENCH=1', async () => {
    const web = keysOf((await launch('web')).log, 'pnpm exec next');
    assert.ok(web.has('OFFSCREEN_DEV_WORKBENCH'));
  });
  await withPlayWorker(() =>
    withRoleLine('.env.api', 'DEV_INSPECTORS=fixture-user', async () => {
      for (const script of SCRIPTS) {
        const api = mainKeys(
          (await launch('api-start', script)).log,
          'API-MAIN',
        );
        assert.ok(api.has('DEV_INSPECTORS'), script);
        assert.ok(api.has('OFFSCREEN_DEPLOYMENT'), script);
        assert.ok(!api.has('PREVIEW_SUBSCRIBER_REDIS_URL'), script);

        const worker = mainKeys(
          (await launch('play worker', script)).log,
          'WORKER-MAIN',
        );
        for (const key of WORKER_CREDENTIALS)
          assert.ok(worker.has(key), `${script}: ${key}`);
        for (const key of [
          'DEV_INSPECTORS',
          'PREVIEW_REDIS_URL',
          'PREVIEW_SUBSCRIBER_REDIS_URL',
        ])
          assert.ok(!worker.has(key), `${script}: ${key}`);
      }
    }),
  );
});

test('DEV-28 the tool that publishes storytellers receives the database address and no other secret of the API', async () => {
  const tool = join(tree, 'tools/storyteller-publish/dist/src');
  mkdirSync(tool, { recursive: true });
  writeFileSync(
    join(tool, 'cli.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'PUBLISH-MAIN ' + Object.keys(process.env).sort().join(',') + '\\n');`,
  );
  copyFileSync(
    join(repo, 'infra/development/object-storage-bucket.mjs'),
    join(tree, 'infra/development/object-storage-bucket.mjs'),
  );
  const stripe = [
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'STRIPE_MEMBERSHIP_PRICE_ID',
  ];
  await withPlayWorker(() =>
    withRoleLine(
      '.env.api',
      stripe.map((key) => `${key}=`).join('\n'),
      async () => {
        const { log } = await launch(`play prepare ${await freePort()}`);
        const given = mainKeys(log, 'PUBLISH-MAIN');
        assert.ok(given.has('DATABASE_URL'));
        for (const key of [
          ...stripe,
          'BETTER_AUTH_SECRET',
          'GITHUB_CLIENT_SECRET',
        ])
          assert.ok(!given.has(key), key);
      },
    ),
  );
});

test('an inspector list without story play stops the API', async () => {
  await withRoleLine('.env.api', 'DEV_INSPECTORS=fixture-user', async () => {
    const result = await run(['api-start']);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.log, /API-MAIN/);
    assert.doesNotMatch(result.stderr, /fixture-user/);
  });
});
