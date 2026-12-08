// Offline proof of the P0 identity and admission predicates: temporary directories and stubbed
// Git/engine/role/structure observations only. No daemon, app or native claim.
/* global structuredClone */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';
import { runInNewContext } from 'node:vm';

import { projectName, SENTINEL } from '../../../development/config.mjs';
import { SERVICE_SPECS } from '../../../development/observability-custody.mjs';
import {
  readMetricsPassword,
  setupObservabilityIdentity,
} from '../../../development/observability-identity.mjs';
import {
  admit,
  checkAuthRefused,
  checkCaptureContract,
  checkLogMarker,
  classifySeries,
  cliDeps,
  COMMAND_OUTPUT_LIMIT,
  commandRunner,
  evaluateSample,
  evaluateShutdown,
  evaluateWireMatrix,
  loopbackRequest,
  METRIC_FAMILIES,
  owned,
  parseArgs,
  parseVector,
  parseWireExport,
  positiveProjection,
  realObservers,
  receiverArgv,
  receiverConfig,
  receiverConfigText,
  RECORD_DIR,
  RESPONSE_LIMIT,
  scrubEnvironment,
  run,
  SERVICE_LIMIT_MIB,
  SHUTDOWN_SEQUENCE,
  summarizeSamples,
  TTL_MS,
  WIRE_CASES,
  WIRE_FILE_LIMIT,
  wireChildEnv,
  wireDriver,
} from './d1-qualification.mjs';

const SOURCE = 'a'.repeat(40);
const TRIAL = 'b'.repeat(32);
const DB_ID = 'c'.repeat(64);
const NOW = 1_800_000_000_000;
const REQUEST_ID = '11111111-2222-4333-8444-555555555555';

const memberId = (i) => String(i + 1).repeat(64);
/** `inspectGroup`-shaped records; one status applies to all, more override by position. */
const group = (...statuses) =>
  SERVICE_SPECS.map(({ service }, i) => {
    const status = statuses[i] ?? statuses[0];
    const id = status === 'absent' ? null : memberId(i);
    return { service, id, status, health: 'none' };
  });
const serviceIndex = (name) =>
  SERVICE_SPECS.findIndex(({ service }) => service === name);

const absentDb = () => ({
  composeIds: [],
  namedIds: [],
  volume: false,
  network: false,
  healthy: false,
});
const presentDb = () => ({
  composeIds: [DB_ID],
  namedIds: [DB_ID],
  volume: true,
  network: true,
  healthy: true,
});

function fixture(t) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'graf-d1-')));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const roots = { a: join(parent, 'a'), b: join(parent, 'b') };
  mkdirSync(roots.a);
  mkdirSync(roots.b);
  const state = { now: NOW, git: {}, engine: {}, role: {}, structure: {} };
  const ports = {
    a: { web: 4100, api: 4101, postgres: 4102, otlp: 4103, grafana: 4104 },
    b: { web: 4200, api: 4201, postgres: 4202, otlp: 4203, grafana: 4204 },
  };
  for (const [member, root] of Object.entries(roots)) {
    state.git[root] = {
      head: SOURCE,
      detached: true,
      clean: true,
      registered: true,
      commonDir: '/repo/.git',
    };
    state.role[root] = {
      project: projectName(root),
      context: 'default',
      ports: ports[member],
    };
    state.structure[root] = {
      db: absentDb(),
      members: group('absent'),
      labeledResources: 0,
      unknownHolder: false,
      appListeners: false,
    };
  }
  state.engine = {
    daemonId: 'DAEMON:ONE',
    host: 'unix:///var/run/docker.sock',
    skipTlsVerify: false,
    probe: '',
  };
  const deps = {
    now: () => state.now,
    observations: {
      git: (root) => structuredClone(state.git[root]),
      engine: () => structuredClone(state.engine),
      role: (root) => structuredClone(state.role[root]),
      structure: (root) => structuredClone(state.structure[root]),
    },
  };
  const argv = (member, phase, wire) => [
    '--root',
    roots[member],
    '--source',
    SOURCE,
    '--context',
    'default',
    '--trial',
    TRIAL,
    '--phase',
    phase,
    ...(wire === undefined ? [] : ['--wire-port', String(wire)]),
    ...(member === 'a' && phase === 'observe'
      ? ['--request-id', REQUEST_ID]
      : []),
  ];
  const call = async (member, phase, wire) =>
    (await run(argv(member, phase, wire), deps)).err.trim() || 'ok';
  const file = (member, name = 'trial.json') =>
    join(roots[member], RECORD_DIR, name);
  return { parent, roots, state, deps, argv, call, file };
}

/** Both records enrolled, then the post-`dev:db` state: A owns a DB, both groups running. */
async function enrolled(t) {
  const f = fixture(t);
  assert.equal(await f.call('a', 'enroll', 4300), 'ok');
  assert.equal(await f.call('b', 'enroll', 0), 'ok');
  writeFileSync(f.file('a', 'db-id'), `${DB_ID}\n`, { mode: 0o600 });
  f.state.structure[f.roots.a].db = presentDb();
  f.state.structure[f.roots.a].members = group('running');
  f.state.structure[f.roots.b].members = group('running');
  return f;
}

/** Admission alone, without running the phase. */
const admitted = (f, member, phase) =>
  assert.doesNotReject(admit(parseArgs(f.argv(member, phase)), f.deps));

function editRecord(f, member, edit) {
  const record = JSON.parse(readFileSync(f.file(member), 'utf8'));
  edit(record);
  writeFileSync(f.file(member), `${JSON.stringify(record)}\n`);
}

test('argument grammar is exact', () => {
  const base = [
    '--root',
    '/t/a',
    '--source',
    SOURCE,
    '--context',
    'default',
    '--trial',
    TRIAL,
  ];
  assert.equal(
    parseArgs([...base, '--phase', 'enroll', '--wire-port', '0']).wirePort,
    0,
  );
  const at = (member, ...rest) => [
    '--root',
    `/t/${member}`,
    ...base.slice(2),
    ...rest,
  ];
  const observe = ['--phase', 'observe'];
  const sample = ['--phase', 'sample'];
  const id = ['--request-id', REQUEST_ID];
  const stopped = (name) => ['--expected-stopped', name];
  assert.equal(parseArgs(at('a', ...observe, ...id)).requestId, REQUEST_ID);
  assert.equal(parseArgs(at('b', ...observe)).phase, 'observe');
  assert.equal(parseArgs(at('a', ...sample)).expectedStopped, undefined);
  for (const name of ['prometheus', 'loki']) {
    const args = parseArgs(at('a', ...sample, ...stopped(name)));
    assert.equal(args.expectedStopped, name);
  }
  for (const argv of [
    at('a', ...observe),
    at('a', ...observe, '--request-id', 'not-a-uuid'),
    at('a', ...observe, '--request-id', REQUEST_ID.replace('-4', '-1')),
    at('a', ...observe, ...id, ...id),
    at('b', ...observe, ...id),
    at('a', ...observe, ...id, '--worker', 'stopped'),
    at('b', ...observe, '--worker', 'running'),
    at('a', ...sample, '--worker', 'running'),
    at('a', ...sample, ...id),
    at('a', '--phase', 'wire', ...id),
    at('a', '--phase', 'shutdown', ...stopped('loki')),
    at('a', ...observe, ...id, ...stopped('loki')),
    at('b', ...sample, ...stopped('loki')),
    at('a', ...sample, ...stopped('grafana')),
    at('a', '--phase', 'enroll', '--wire-port', '0', ...id),
    [...base, '--phase', 'enroll'],
    [...base, '--phase', 'observe', '--wire-port', '0'],
    [...base, '--phase', 'start'],
    [...base, '--phase', 'observe', '--url', 'https://example.invalid'],
    [...base, '--phase', 'observe', '--phase', 'observe'],
    [...base, '--phase'],
    [...base, '--phase', 'enroll', '--wire-port', '80'],
    [...base, '--phase', 'enroll', '--wire-port', '65536'],
    [...base, '--phase', 'enroll', '--wire-port', '04300'],
    ['--root', 't/a', ...base.slice(2), '--phase', 'observe'],
    ['--root', '/t/x/../a', ...base.slice(2), '--phase', 'observe'],
  ]) {
    assert.throws(() => parseArgs(argv), { code: 'usage' }, argv.join(' '));
  }
});

// Only paths that fail before any process or engine contact: usage and a root that does not exist.
test('the real CLI is bound and refuses bad input before any effect', () => {
  const script = fileURLToPath(
    new URL('./d1-qualification.mjs', import.meta.url),
  );
  const cli = (...extra) => {
    const r = spawnSync(
      process.execPath,
      [
        script,
        '--root',
        '/nonexistent/a',
        '--source',
        SOURCE,
        '--context',
        'default',
        '--trial',
        TRIAL,
        ...extra,
      ],
      { encoding: 'utf8', env: { PATH: '/nonexistent' } },
    );
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /^refuse [a-z-]+\n$/);
    assert.notEqual(r.stderr, 'refuse internal\n');
    return r.status;
  };
  assert.equal(cli(), 2);
  for (const phase of ['sample', 'wire', 'shutdown']) {
    assert.equal(cli('--phase', phase), 1);
  }
  assert.equal(cli('--phase', 'observe'), 2);
  assert.equal(cli('--phase', 'observe', '--request-id', REQUEST_ID), 1);
  assert.equal(cli('--phase', 'enroll', '--wire-port', '4300'), 1);
});

test('CLI inputs bind the collector pin and query', () => {
  const deps = cliDeps();
  assert.deepEqual(Object.keys(deps), ['observations', 'query', 'wire']);
  assert.equal(
    deps.wire.image,
    SERVICE_SPECS.find(({ service }) => service === 'collector').image,
  );
});

const emitted = (values) =>
  `${Object.entries(values)
    .map(([key, value]) => `${key}=${value}\0`)
    .join('')}${SENTINEL}\0`;
const ROLE_FRAMES = {
  compose: {
    COMPOSE_PROJECT_NAME: 'offscreen-x',
    DOCKER_CONTEXT: 'ctx',
    WEB_PORT: '4100',
    API_PORT: '4101',
    POSTGRES_PORT: '4102',
  },
  observabilityPorts: {
    COMPOSE_PROJECT_NAME: 'offscreen-x',
    OTLP_PORT: '4103',
    GRAFANA_PORT: '4104',
    OBS_UID: '1000',
    OBS_GID: '1000',
  },
};
const emitRole = (root, role) => emitted(ROLE_FRAMES[role]);

test('role observer projects the emitted base and observability ports', () => {
  assert.deepEqual(realObservers({ emitRole }).role('/trial/a'), {
    project: 'offscreen-x',
    context: 'ctx',
    ports: {
      web: 4100,
      api: 4101,
      postgres: 4102,
      otlp: 4103,
      grafana: 4104,
    },
  });
  assert.throws(
    () => realObservers({ emitRole: () => 'A=1\0' }).role('/trial/a'),
    { code: 'role-projection' },
  );
});

test('structure observer retains the member records and never absorbs a refusal', async (t) => {
  const f = fixture(t);
  const structure = (inspect) =>
    realObservers({
      emitRole,
      inspect,
      io: stubIo,
      runner: async () => '',
    }).structure(f.roots.a);
  const records = group('running', 'exited', 'absent');
  const seen = await structure((options) => {
    assert.deepEqual(options, {
      root: f.roots.a,
      context: 'ctx',
      project: 'offscreen-x',
      otlpPort: '4103',
      grafanaPort: '4104',
    });
    return records;
  });
  assert.deepEqual(seen.members, records);
  assert.deepEqual(Object.keys(seen).sort(), [
    'appListeners',
    'db',
    'labeledResources',
    'members',
    'unknownHolder',
  ]);
  const refusal = new Error('network-holder');
  await assert.rejects(
    structure(() => {
      throw refusal;
    }),
    refusal,
  );
});

test('valid A and B enrollment writes private exact records', async (t) => {
  const f = await enrolled(t);
  const a = JSON.parse(readFileSync(f.file('a'), 'utf8'));
  const b = JSON.parse(readFileSync(f.file('b'), 'utf8'));
  assert.equal(statSync(f.file('a')).mode & 0o7777, 0o600);
  assert.equal(statSync(join(f.roots.a, RECORD_DIR)).mode & 0o7777, 0o700);
  assert.equal(a.expiresAt, NOW + TTL_MS);
  assert.deepEqual(a.phases, ['observe', 'sample', 'wire', 'shutdown']);
  assert.deepEqual(b.phases, ['observe', 'sample']);
  assert.equal(b.ports.wire, 0);
  assert.equal(a.rootIno, String(statSync(f.roots.a, { bigint: true }).ino));
  for (const member of ['a', 'b']) {
    for (const phase of ['observe', 'sample']) await admitted(f, member, phase);
  }
  f.state.structure[f.roots.a].members = group('exited', 'created');
  f.state.structure[f.roots.b].members = group('exited');
  await admitted(f, 'a', 'wire');
  await admitted(f, 'a', 'shutdown');
  assert.equal(await f.call('b', 'wire'), 'refuse phase');
});

test('enrollment refuses and writes nothing', async (t) => {
  const cases = {
    'refuse git-source': (f) => (f.state.git[f.roots.a].head = 'd'.repeat(40)),
    'refuse git-not-detached': (f) => (f.state.git[f.roots.a].detached = false),
    'refuse git-dirty': (f) => (f.state.git[f.roots.b].clean = false),
    'refuse git-unregistered': (f) =>
      (f.state.git[f.roots.a].registered = false),
    'refuse peer-common-dir': (f) =>
      (f.state.git[f.roots.b].commonDir = '/other/.git'),
    'refuse role-project': (f) =>
      (f.state.role[f.roots.a].project = 'offscreen-ordinary'),
    'refuse role-context': (f) => (f.state.role[f.roots.a].context = 'other'),
    'refuse role-projection': (f) =>
      (f.state.role[f.roots.a].password = 'leaked-canary'),
    'refuse engine-projection': (f) => delete f.state.engine.daemonId,
    'refuse engine-refused': (f) => (f.state.engine.host = 'tcp://remote:2375'),
    'refuse engine-tls': (f) => (f.state.engine.skipTlsVerify = true),
    'refuse ports-duplicate': (f) => (f.state.role[f.roots.b].ports.web = 4300),
    'refuse resources-present': (f) =>
      (f.state.structure[f.roots.a].db = presentDb()),
    'refuse app-listeners': (f) =>
      (f.state.structure[f.roots.a].appListeners = true),
    'refuse unknown-holder': (f) =>
      (f.state.structure[f.roots.a].unknownHolder = true),
    'refuse structure-projection': (f) =>
      (f.state.structure[f.roots.a].env = ['TOKEN=x']),
    'refuse observation-failed': (f) =>
      (f.deps.observations.structure = () => {
        throw new Error('leaked-canary');
      }),
    'refuse parent-directory': (f) => chmodSync(f.parent, 0o755),
    'refuse already-enrolled': (f) => {
      mkdirSync(join(f.roots.a, RECORD_DIR), { recursive: true, mode: 0o700 });
      writeFileSync(f.file('a', 'db-id'), `${DB_ID}\n`, { mode: 0o600 });
    },
  };
  for (const [expected, mutate] of Object.entries(cases)) {
    const f = fixture(t);
    mutate(f);
    assert.equal(await f.call('a', 'enroll', 4300), expected);
    assert.equal(existsSync(f.file('a')), false, expected);
  }
  const f = fixture(t);
  assert.equal(await f.call('a', 'enroll', 0), 'refuse wire-port');
  assert.equal(await f.call('b', 'enroll', 4300), 'refuse wire-port');
  assert.equal(await f.call('b', 'enroll', 0), 'refuse record-absent');
  assert.equal(await f.call('a', 'enroll', 4300), 'ok');
  assert.equal(await f.call('a', 'enroll', 4300), 'refuse already-enrolled');
  assert.equal(await f.call('a', 'observe'), 'refuse record-absent');
});

test('ordinary and symlinked roots refuse', async (t) => {
  const f = fixture(t);
  assert.equal(await f.call('a', 'observe'), 'refuse record-absent');
  const ordinary = f.argv('a', 'enroll', 4300);
  ordinary[1] = f.parent;
  assert.equal((await run(ordinary, f.deps)).err, 'refuse root-layout\n');
  renameSync(f.roots.a, join(f.parent, 'real'));
  symlinkSync(join(f.parent, 'real'), f.roots.a);
  assert.equal(await f.call('a', 'enroll', 4300), 'refuse root-directory');
});

test('changed, stale or foreign identity refuses every phase', async (t) => {
  const cases = [
    [
      'refuse git-source',
      (f) => (f.state.git[f.roots.a].head = 'd'.repeat(40)),
    ],
    ['refuse git-dirty', (f) => (f.state.git[f.roots.a].clean = false)],
    ['refuse record-engine', (f) => (f.state.engine.daemonId = 'DAEMON:TWO')],
    ['refuse role-context', (f) => (f.state.role[f.roots.a].context = 'other')],
    ['refuse record-ports', (f) => (f.state.role[f.roots.a].ports.api = 4999)],
    ['refuse record-expired', (f) => (f.state.now = NOW + TTL_MS)],
    ['refuse record-future', (f) => (f.state.now = NOW - 1)],
    [
      'refuse record-trial',
      (f) => editRecord(f, 'b', (r) => (r.trialId = 'e'.repeat(32))),
    ],
    [
      'refuse record-source',
      (f) => editRecord(f, 'a', (r) => (r.source = 'e'.repeat(40))),
    ],
    ['refuse record-root', (f) => editRecord(f, 'a', (r) => (r.rootIno = '1'))],
    [
      'refuse record-project',
      (f) => editRecord(f, 'a', (r) => (r.project = 'offscreen-x')),
    ],
    [
      'refuse record-common-dir',
      (f) => editRecord(f, 'a', (r) => (r.gitCommonDir = '/x')),
    ],
    [
      'refuse record-invalid',
      (f) => editRecord(f, 'a', (r) => (r.password = 'leaked-canary')),
    ],
    [
      'refuse phases',
      (f) => editRecord(f, 'a', (r) => r.phases.push('enroll')),
    ],
    [
      'refuse record-ports',
      (f) => editRecord(f, 'a', (r) => (r.ports.extra = 5000)),
    ],
    [
      'refuse ports-duplicate',
      (f) => editRecord(f, 'a', (r) => (r.ports.wire = r.ports.web)),
    ],
    ['refuse record-unsafe', (f) => chmodSync(f.file('a'), 0o644)],
    [
      'refuse record-directory',
      (f) => chmodSync(join(f.roots.a, RECORD_DIR), 0o755),
    ],
    ['refuse record-absent', (f) => rmSync(f.file('b'))],
  ];
  for (const [expected, mutate] of cases) {
    const f = await enrolled(t);
    mutate(f);
    assert.equal(await f.call('a', 'observe'), expected);
  }
});

test('symlinked, duplicate-keyed, oversized and copied records refuse', async (t) => {
  let f = await enrolled(t);
  renameSync(f.file('a'), f.file('a', 'moved'));
  symlinkSync(f.file('a', 'moved'), f.file('a'));
  assert.equal(await f.call('a', 'observe'), 'refuse record-unsafe');

  f = await enrolled(t);
  const text = readFileSync(f.file('a'), 'utf8');
  writeFileSync(f.file('a'), text.replace('{', '{"version":1,'));
  assert.equal(await f.call('a', 'observe'), 'refuse record-invalid');
  writeFileSync(f.file('a'), ' '.repeat(8193));
  assert.equal(await f.call('a', 'observe'), 'refuse record-unsafe');

  const other = await enrolled(t);
  f = await enrolled(t);
  copyFileSync(other.file('a'), f.file('a'));
  assert.equal(await f.call('a', 'observe'), 'refuse record-root');
});

test('A requires its exact recorded database', async (t) => {
  const cases = {
    'refuse db-id-presence': (f) => rmSync(f.file('a', 'db-id')),
    'refuse db-id-invalid': (f) => writeFileSync(f.file('a', 'db-id'), DB_ID),
    'refuse db-id-unsafe': (f) => chmodSync(f.file('a', 'db-id'), 0o640),
    'refuse db-selection': (f) =>
      writeFileSync(f.file('a', 'db-id'), `${'f'.repeat(64)}\n`),
    'refuse structure-projection': (f) =>
      (f.state.structure[f.roots.a].db.namedIds = ['short']),
    'refuse group-state': (f) =>
      (f.state.structure[f.roots.a].members = group('exited')),
  };
  for (const [expected, mutate] of Object.entries(cases)) {
    const f = await enrolled(t);
    mutate(f);
    assert.equal(await f.call('a', 'observe'), expected);
  }
  const f = await enrolled(t);
  assert.equal(await f.call('a', 'wire'), 'refuse group-state');
  const structure = f.state.structure[f.roots.a];
  structure.members = group('exited');
  f.state.structure[f.roots.b].members = group('exited');
  structure.appListeners = true;
  assert.equal(await f.call('a', 'shutdown'), 'refuse app-listeners');
  structure.db.healthy = false;
  assert.equal(await f.call('a', 'wire'), 'refuse db-unhealthy');
  structure.db.namedIds = [];
  assert.equal(await f.call('a', 'wire'), 'refuse db-selection');
});

test('wire and shutdown require both complete stopped groups and a bare B', async (t) => {
  const cases = {
    'refuse group-state': (b) => (b.members = group('running')),
    'refuse db-unexpected': (b) => (b.db = presentDb()),
    'refuse app-listeners': (b) => (b.appListeners = true),
    'refuse unknown-holder': (b) => (b.unknownHolder = true),
    'refuse db-id-presence': (b, f) =>
      writeFileSync(f.file('b', 'db-id'), `${DB_ID}\n`, { mode: 0o600 }),
  };
  for (const [expected, mutate] of Object.entries(cases)) {
    const f = await wireFixture(t);
    mutate(f.state.structure[f.roots.b], f);
    for (const phase of [f.wire, f.shutdown]) {
      assert.equal((await phase()).err, `${expected}\n`);
    }
    assert.deepEqual(f.events, [], expected);
  }
  const partial = await wireFixture(t);
  partial.state.structure[partial.roots.b].members = group('exited', 'absent');
  assert.equal((await partial.wire()).err, 'refuse group-state\n');
  assert.deepEqual(partial.events, []);
});

test('member records are exact, ordered and fully identified', async (t) => {
  for (const mutate of [
    (m) => m.pop(),
    (m) => m.push({ ...m[0], id: 'f'.repeat(64) }),
    (m) => m.reverse(),
    (m) => (m[0].service = 'unknown'),
    (m) => (m[0].id = 'short'),
    (m) => (m[0].id = null),
    (m) => (m[1].id = m[0].id),
    (m) => (m[0].env = ['TOKEN=x']),
  ]) {
    const f = await enrolled(t);
    mutate(f.state.structure[f.roots.a].members);
    assert.equal(await f.call('a', 'sample'), 'refuse structure-projection');
  }
});

test('B is group-only: any database or db-id refuses', async (t) => {
  const f = await enrolled(t);
  await admitted(f, 'b', 'observe');
  f.state.structure[f.roots.b].db = presentDb();
  assert.equal(await f.call('b', 'observe'), 'refuse db-unexpected');
  f.state.structure[f.roots.b].db = absentDb();
  writeFileSync(f.file('b', 'db-id'), `${DB_ID}\n`, { mode: 0o600 });
  assert.equal(await f.call('b', 'sample'), 'refuse db-id-presence');
});

const CANARY = 'synthetic-secret';
const PASSWORD = 'fixture-password';
const MIB = 1024 * 1024;
const ok = (data) => ({
  status: 200,
  body: JSON.stringify({ status: 'success', data }),
});
const vector = (series) =>
  ok({
    resultType: 'vector',
    result: Object.entries(series).map(([instance, value]) => ({
      metric: { instance },
      value: [NOW / 1000, String(value)],
    })),
  });
const LOG_STREAM = {
  service_name: 'game-api',
  deployment_environment_name: 'development',
  service_instance_id: '22222222-2222-4222-8222-222222222222',
  scope_name: '@opentelemetry/instrumentation-pino',
  requestId: REQUEST_ID,
  method: 'GET',
  status: '404',
  responseTime: '3',
  severity_number: '9',
  severity_text: 'info',
};
const streams = (patch = {}, line = 'request completed') =>
  ok({
    resultType: 'streams',
    result: [{ stream: { ...LOG_STREAM, ...patch }, values: [['1', line]] }],
  });
const OWN_SCRAPE = 'own-scrape-password';
const PEER_SCRAPE = 'peer-scrape-password';

// A healthy Grafana as seen through the injected transport; `override` replaces one answer.
function grafana(override = () => undefined) {
  const seen = [];
  const request = async ({ port, path, auth }) => {
    seen.push({ port, path });
    const url = new URL(path, 'http://stub');
    const query = url.searchParams.get('query') ?? '';
    const replaced = override({ url, query, auth });
    if (replaced) return replaced;
    if (url.pathname === '/api/health') {
      return { status: 200, body: '{"database":"ok"}' };
    }
    if (url.pathname === '/metrics' || auth?.password !== PASSWORD) {
      return { status: 401, body: '' };
    }
    if (url.pathname.includes('offscreen-logs')) return streams();
    if (query.startsWith('up')) return vector({ g: 1 });
    if (query.startsWith('timestamp(')) return vector({ i: NOW / 1000 - 5 });
    if (query.startsWith('sum ')) return vector({ i: 4096 });
    return vector({ i: 0 });
  };
  return { request, seen };
}

async function observeWith(t, member, override, query = {}, extra = []) {
  const f = await enrolled(t);
  const stub = grafana(override);
  let clock = NOW;
  f.deps.now = () => clock;
  f.deps.query = {
    auth: () => ({ user: 'admin', password: PASSWORD }),
    scrape: (record) => ({
      password: record.member === member ? OWN_SCRAPE : PEER_SCRAPE,
    }),
    request: stub.request,
    sleep: async (ms) => {
      clock += ms;
    },
    ...query,
  };
  const result = await run(
    [
      ...['--root', f.roots[member], '--source', SOURCE],
      ...['--context', 'default', '--trial', TRIAL, '--phase', 'observe'],
      ...(member === 'a' ? ['--request-id', REQUEST_ID] : []),
      ...extra,
    ],
    f.deps,
  );
  return { result, stub, elapsed: clock - NOW };
}

test('observe uses only the recorded port and proxy UIDs with a redacted receipt', async (t) => {
  const { result, stub } = await observeWith(t, 'a');
  assert.deepEqual(result, {
    code: 0,
    out: 'ok observe a scrape=up auth=refused game-api=fresh:1,stale:0 game-web=fresh:1,stale:0 marker=found\n',
    err: '',
  });
  assert.ok(stub.seen.every((r) => r.port === 4104));
  const paths = stub.seen.map((r) => r.path.split('?')[0]);
  assert.ok(
    paths.includes('/api/datasources/proxy/uid/offscreen-metrics/api/v1/query'),
  );
  assert.ok(
    paths.includes(
      '/api/datasources/proxy/uid/offscreen-logs/loki/api/v1/query_range',
    ),
  );
  const logs = stub.seen.at(-1).path.split('?')[1];
  assert.match(
    new URLSearchParams(logs).get('query'),
    new RegExp(`\\| requestId="${REQUEST_ID}"$`),
  );

  const b = await observeWith(t, 'b');
  assert.equal(b.result.out, 'ok observe b scrape=up auth=refused\n');
  assert.ok(b.stub.seen.every((r) => r.port === 4204));
});

test('observe refuses absent, stale, wrong and unauthenticated evidence', async (t) => {
  const when = (match, response) => (call) =>
    match(call) ? response : undefined;
  const timestamps = ({ query }) => query.startsWith('timestamp(');
  const logs = ({ url, auth }) =>
    url.pathname.includes('offscreen-logs') && auth?.password === PASSWORD;
  const cases = {
    'metric-absent': when(timestamps, vector({})),
    'metric-stale': when(timestamps, vector({ i: NOW / 1000 - 600 })),
    'heap-absent': when(({ query }) => query.startsWith('sum '), vector({})),
    'scrape-down': when(
      ({ query, auth }) => query.startsWith('up{') && auth,
      vector({ g: 0 }),
    ),
    'marker-absent': when(logs, ok({ resultType: 'streams', result: [] })),
    'marker-wrong': when(logs, streams({ requestId: 'other' })),
    'log-body': when(logs, streams({}, 'request failed')),
    'log-field': when(logs, streams({ url_path: '/' })),
    'canary-leak': when(logs, streams({ extra: CANARY })),
    'auth-accepted': when(({ url }) => url.pathname === '/metrics', {
      status: 200,
      body: '',
    }),
    'auth-failed': when(({ query, auth }) => query.startsWith('up{') && auth, {
      status: 401,
      body: '',
    }),
    'health-unready': when(({ url }) => url.pathname === '/api/health', {
      status: 503,
      body: '',
    }),
  };
  for (const [code, override] of Object.entries(cases)) {
    const { result } = await observeWith(t, 'a', override);
    assert.deepEqual(result, { code: 1, out: '', err: `refuse ${code}\n` });
  }
  const bounded = await observeWith(t, 'a', cases['health-unready']);
  assert.equal(bounded.elapsed, 29_000);
  const leaking = await observeWith(t, 'a', undefined, {
    auth: () => {
      throw new Error(PASSWORD);
    },
  });
  assert.equal(leaking.result.err, 'refuse credential-unavailable\n');
  assert.equal(leaking.stub.seen.length, 0);
  for (const patch of [
    { method: 'POST' },
    { status: '200' },
    { status: undefined },
    { service_name: 'game-web' },
    { responseTime: 'NaN' },
    { detected_level: 'error' },
  ]) {
    const { result } = await observeWith(t, 'a', when(logs, streams(patch)));
    assert.equal(result.err, 'refuse log-field\n', JSON.stringify(patch));
  }
});

test('observe with a running Worker also needs its runtime metrics and start record', async (t) => {
  const REQUEST_ONLY = ['requestId', 'method', 'status', 'responseTime'];
  const resource = Object.fromEntries(
    Object.entries(LOG_STREAM).filter(([key]) => !REQUEST_ONLY.includes(key)),
  );
  const workerStreams = (patch = {}, line = 'worker starting') =>
    ok({
      resultType: 'streams',
      result: [
        {
          stream: { ...resource, service_name: 'game-worker', ...patch },
          values: [['1', line]],
        },
      ],
    });
  const observe = (answer = workerStreams(), override = () => undefined) =>
    observeWith(
      t,
      'a',
      (call) =>
        override(call) ??
        (call.query.includes('game-worker') &&
        call.url.pathname.includes('offscreen-logs') &&
        call.auth?.password === PASSWORD
          ? answer
          : undefined),
      {},
      ['--worker', 'running'],
    );

  const { result } = await observe();
  assert.equal(
    result.out,
    'ok observe a scrape=up auth=refused game-api=fresh:1,stale:0 game-web=fresh:1,stale:0 game-worker=fresh:1,stale:0 marker=found worker-log=found\n',
  );

  const refusals = [
    ['worker-log-absent', ok({ resultType: 'streams', result: [] })],
    ['log-body', workerStreams({}, 'worker failed')],
    ['log-field', workerStreams({ activity: 'bind' })],
    ['log-field', workerStreams({ service_name: 'game-api' })],
  ];
  for (const [code, answer] of refusals) {
    assert.equal((await observe(answer)).result.err, `refuse ${code}\n`);
  }
  const silent = await observe(workerStreams(), ({ query }) =>
    query.startsWith('timestamp(') && query.includes('game-worker')
      ? vector({})
      : undefined,
  );
  assert.equal(silent.result.err, 'refuse metric-absent\n');
});

test('observe refuses a shared or accepted peer scrape credential', async (t) => {
  for (const member of ['a', 'b']) {
    const accepted = await observeWith(t, member, ({ url, auth }) =>
      url.pathname === '/metrics' && auth?.password === PEER_SCRAPE
        ? { status: 200, body: '' }
        : undefined,
    );
    assert.equal(accepted.result.err, 'refuse auth-accepted\n');
  }
  const shared = await observeWith(t, 'a', undefined, {
    scrape: () => ({ password: OWN_SCRAPE }),
  });
  assert.equal(shared.result.err, 'refuse credential-shared\n');
  assert.equal(shared.stub.seen.length, 0);
  const unreadable = await observeWith(t, 'a', undefined, {
    scrape: () => {
      throw new Error(PEER_SCRAPE);
    },
  });
  assert.equal(unreadable.result.err, 'refuse credential-unavailable\n');
  assert.equal(unreadable.stub.seen.length, 0);

  // A peer whose structure is not verified never has its credential read.
  const f = await enrolled(t);
  f.state.structure[f.roots.b].members = [];
  let reads = 0;
  f.deps.query = {
    auth: () => ({ user: 'admin', password: PASSWORD }),
    scrape: () => (reads += 1),
  };
  assert.equal(await f.call('a', 'observe'), 'refuse structure-projection');
  assert.equal(reads, 0);
});

test('bound query reads only an exact private admin file and a validated scrape password', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'graf-d1-cred-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { auth, scrape } = cliDeps().query;
  const file = join(root, '.env.observability.grafana');
  const password = 'p'.repeat(43);
  const user = 'GF_SECURITY_ADMIN_USER=admin\n';
  const secret = `GF_SECURITY_ADMIN_PASSWORD=${password}\n`;
  const write = (text, mode = 0o600) => {
    rmSync(file, { force: true });
    writeFileSync(file, text);
    chmodSync(file, mode);
  };
  const refused = () => assert.throws(() => auth(root), /^Refusal|credential/);
  refused();
  write(user + secret);
  assert.deepEqual(auth(root), { user: 'admin', password });
  write(user + secret, 0o640);
  refused();
  for (const text of [
    user,
    user + secret + 'EXTRA=1\n',
    user + user,
    user.replace('admin', 'root') + secret,
    user + secret.replace('p\n', '\n'),
    user + secret.trimEnd(),
    user + secret + 'x'.repeat(8 * 1024),
  ]) {
    write(text);
    refused();
  }
  rmSync(file);
  writeFileSync(`${file}.real`, user + secret, { mode: 0o600 });
  symlinkSync(`${file}.real`, file);
  refused();

  const project = projectName(root);
  assert.throws(() => scrape({ root, project }));
  setupObservabilityIdentity(root, project);
  assert.deepEqual(scrape({ root, project }), {
    password: readMetricsPassword(root),
  });
  assert.throws(() => scrape({ root, project: `${project}x` }));
});

test('absent, zero and stale series stay distinct', () => {
  assert.equal(parseVector(vector({})).size, 0);
  const states = classifySeries(
    parseVector(vector({ zero: 0, live: 0.5, old: 0 })),
    parseVector(vector({ zero: 100, live: 100, old: 10 })),
    120,
  );
  assert.deepEqual(Object.fromEntries(states), {
    zero: 'zero',
    live: 'value',
    old: 'stale',
  });
  assert.throws(() => parseVector(vector({ i: 'NaN' })), /query-invalid/);
  assert.throws(() => checkAuthRefused({ status: 500 }), /auth-unknown/);
  assert.throws(
    () => checkLogMarker(streams(), '"} | x'),
    /marker-unavailable/,
  );
});

test('loopback transport refuses redirects and oversize bodies', async (t) => {
  const server = createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { location: 'http://192.0.2.1/' }).end();
    } else if (request.url === '/large') {
      response.end(Buffer.alloc(RESPONSE_LIMIT + 1));
    } else {
      response.end(request.headers.authorization ?? 'none');
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const { port } = server.address();
  const auth = { user: 'u', password: 'p' };
  assert.deepEqual(await loopbackRequest({ port, path: '/', auth }), {
    status: 200,
    body: `Basic ${Buffer.from('u:p').toString('base64')}`,
  });
  await assert.rejects(
    loopbackRequest({ port, path: '/redirect' }),
    /http-redirect/,
  );
  await assert.rejects(
    loopbackRequest({ port, path: '/large' }),
    /http-oversize/,
  );
  assert.throws(
    () => loopbackRequest({ port, path: 'http://192.0.2.1/' }),
    /http-target/,
  );
});

const snapshot = (memoryMib = 200) => ({
  containers: Object.entries(SERVICE_LIMIT_MIB).map(([service, limit]) => ({
    service,
    id: memberId(serviceIndex(service)),
    running: true,
    memoryBytes: memoryMib * MIB,
    limitBytes: limit * MIB,
  })),
  availableMemoryBytes: { wsl: 8192 * MIB, engine: 8192 * MIB },
  freeDiskBytes: { dockerData: 6144 * MIB, scratch: 6144 * MIB },
  storeBytes: { prometheus: MIB, loki: MIB, tempo: 0, grafana: MIB },
});

test('G4 sample thresholds and the expected-outage parameter', () => {
  assert.equal(
    summarizeSamples([evaluateSample(snapshot())]).steadyTarget,
    'met',
  );
  assert.equal(
    summarizeSamples([evaluateSample(snapshot(300))]).steadyTarget,
    'missed',
  );
  const refuses = (code, edit, options) => {
    const s = snapshot();
    edit(s);
    assert.throws(() => evaluateSample(s, options), { code });
  };
  refuses('memory-ceiling', (s) => (s.containers[1].memoryBytes = 385 * MIB));
  refuses('memory-limit', (s) => (s.containers[0].limitBytes = 0));
  refuses('member-stopped', (s) => (s.containers[2].running = false));
  refuses('sample-members', (s) => s.containers.pop());
  refuses('sample-projection', (s) => (s.containers[0].env = [CANARY]));
  refuses('disk-floor', (s) => (s.freeDiskBytes.scratch = 2047 * MIB));
  refuses('disk-preflight', (s) => (s.freeDiskBytes.scratch = 4096 * MIB), {
    preflight: true,
  });
  const outage = snapshot();
  Object.assign(outage.containers[1], { running: false, memoryBytes: 0 });
  assert.equal(
    evaluateSample(outage, { expectedStopped: 'prometheus' }).totalBytes,
    800 * MIB,
  );
  refuses('outage-not-stopped', () => {}, { expectedStopped: 'loki' });
  refuses('outage-member', () => {}, { expectedStopped: 'grafana' });
});

/** The lead's private evidence file; `text` replaces the whole content. */
function evidence(f, name, body, { mode = 0o600, text } = {}) {
  const path = f.file('a', name);
  rmSync(path, { force: true });
  const envelope = { version: 1, trialId: TRIAL, source: SOURCE, ...body };
  writeFileSync(path, text ?? JSON.stringify(envelope), { mode });
}

/** `count` readings 5 s apart ending at the admission clock. */
const readings = (count, memoryMib) =>
  Array.from({ length: count }, (_, i) => ({
    atMs: NOW - (count - 1 - i) * 5000,
    ...snapshot(memoryMib),
  }));

const sampleArgv = (f) => f.argv('a', 'sample');

test('sample evaluates a recorded snapshot or full window without a steady claim for one', async (t) => {
  const f = await enrolled(t);
  evidence(f, 'samples.json', { samples: readings(1) });
  assert.equal(
    (await run(sampleArgv(f), f.deps)).out,
    'ok sample a source=lead-recorded readings=1 window=snapshot elapsed-ms=0 gap-ms=- peak-mib=1000 steady-peak-mib=- under-steady-target=not-measured available-mib=wsl:8192,engine:8192 disk-free-mib=6144 store-mib=prometheus:1,loki:1,tempo:0,grafana:1\n',
  );
  const samples = readings(61);
  // A startup spike counts toward the peak but not the steady maximum.
  samples[11].containers = snapshot(300).containers;
  evidence(f, 'samples.json', { samples });
  const { out, err } = await run(sampleArgv(f), f.deps);
  assert.match(
    out,
    /window=full elapsed-ms=300000 gap-ms=5000-5000 peak-mib=1500 steady-peak-mib=1000 under-steady-target=met /,
    err,
  );
  samples[12].containers = snapshot(300).containers;
  evidence(f, 'samples.json', { samples });
  assert.match(
    (await run(sampleArgv(f), f.deps)).out,
    /steady-peak-mib=1500 under-steady-target=missed /,
  );
});

test('sample refuses bad files, envelopes, timestamps, readings and windows', async (t) => {
  const f = await enrolled(t);
  const refuses = async (code, edit = () => {}, count = 1, options) => {
    const body = { samples: readings(count) };
    edit(body.samples, body);
    evidence(f, 'samples.json', body, options);
    const { err } = await run(sampleArgv(f), f.deps);
    assert.equal(err, `refuse ${code}\n`);
  };
  assert.equal(
    (await run(sampleArgv(f), f.deps)).err,
    'refuse sample-unavailable\n',
  );
  await refuses('sample-file', undefined, 1, { mode: 0o644 });
  await refuses('sample-file', undefined, 1, { text: '{' });
  await refuses('sample-file', undefined, 1, {
    text: ' '.repeat(256 * 1024 + 1),
  });
  await refuses('sample-identity', (_, b) => (b.trialId = 'c'.repeat(32)));
  await refuses('sample-identity', (_, b) => (b.source = 'c'.repeat(40)));
  await refuses('sample-projection', (_, b) => (b.note = CANARY));
  await refuses('sample-count', (s) => s.pop());
  await refuses('sample-count', undefined, 62);
  await refuses('sample-projection', ([s]) => delete s.storeBytes);
  await refuses('sample-projection', ([s]) => delete s.atMs);
  await refuses(
    'sample-projection',
    ([s]) => (s.containers[0].memoryBytes = 1.5 * MIB + 0.1),
  );
  await refuses('sample-future', ([s]) => (s.atMs = NOW + 1));
  await refuses('sample-stale', ([s]) => (s.atMs = NOW - 60_001));
  await refuses('sample-timestamps', (s) => (s[5].atMs = s[4].atMs), 61);
  await refuses('member-stopped', ([s]) => (s.containers[1].running = false));
  await refuses(
    'sample-member-id',
    (s) => (s[60].containers[0].id = 'f'.repeat(64)),
    61,
  );
  await refuses(
    'memory-reserve',
    ([s]) => (s.availableMemoryBytes.engine = 1535 * MIB),
  );
  await refuses(
    'disk-floor',
    ([s]) => (s.freeDiskBytes.dockerData = 2047 * MIB),
  );
  await refuses('sample-window', undefined, 60);
  await refuses('sample-window', (s) => (s[0].atMs += 1), 61);
  await refuses('sample-cadence', (s) => (s[0].atMs -= 5001), 61);
});

test('an outage sample admits exactly the named exited member and binds IDs', async (t) => {
  const outage = async (mutate = () => {}) => {
    const f = await enrolled(t);
    const members = group('running');
    const index = serviceIndex('loki');
    members[index].status = 'exited';
    f.state.structure[f.roots.a].members = members;
    const current = snapshot();
    const stopped = current.containers.find((c) => c.service === 'loki');
    Object.assign(stopped, { running: false, memoryBytes: 0 });
    mutate({ f, members, index, current });
    evidence(f, 'samples.json', { samples: [{ atMs: NOW, ...current }] });
    const argv = [...f.argv('a', 'sample'), '--expected-stopped', 'loki'];
    const result = await run(argv, f.deps);
    return result.err.trim() || 'ok';
  };
  assert.equal(await outage(), 'ok');
  const other = (index) => (index + 1) % SERVICE_SPECS.length;
  for (const status of ['running', 'paused', 'restarting', 'created']) {
    const seen = await outage(({ members, index }) => {
      members[index].status = status;
    });
    assert.equal(seen, 'refuse group-state', status);
  }
  for (const status of ['exited', 'paused', 'restarting']) {
    const seen = await outage(({ members, index }) => {
      members[other(index)].status = status;
    });
    assert.equal(seen, 'refuse group-state', status);
  }
  assert.equal(
    await outage(({ members, index }) => {
      Object.assign(members[other(index)], { id: null, status: 'absent' });
    }),
    'refuse group-state',
  );
  assert.equal(
    await outage(({ current }) => (current.containers[0].id = 'f'.repeat(64))),
    'refuse sample-member-id',
  );
  // A member replaced between admission and the post-read admission.
  const changed = await outage(({ f, members }) => {
    const { structure } = f.deps.observations;
    let reads = 0;
    f.deps.observations.structure = (root) => {
      if (root === f.roots.a && ++reads > 1) members[0].id = 'f'.repeat(64);
      return structure(root);
    };
    f.state.structure[f.roots.a].members = members;
  });
  assert.equal(changed, 'refuse members-changed');
});

// G1-W offline fixtures: synthetic hashes, paths and exporter lines only.
const ROOTS = { a: '/trial/a', b: '/trial/b' };
const WIRE_PORT = 4300;
const WIRE_CANARY = 'synthetic-secret';
const WIRE_REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const INSTANCE = '22222222-2222-4222-8222-222222222222';
const hash = (c) => c.repeat(64);
const EXPECTED = {
  identities: {
    a: { serverCert: hash('1'), ca: hash('2'), clientCert: hash('3') },
    b: { serverCert: hash('4'), ca: hash('5'), clientCert: hash('6') },
  },
  image: `sha256:${hash('7')}`,
  source: SOURCE,
  wirePort: WIRE_PORT,
  canaries: [WIRE_CANARY],
};

const attributes = (map) =>
  Object.entries(map).map(([key, value]) => ({
    key,
    value: { stringValue: value },
  }));
/** The API's request duration for one GET, with or without a route. */
const requestDuration = (route) => ({
  name: 'http.server.request.duration',
  unit: 's',
  histogram: {
    aggregationTemporality: 2,
    dataPoints: [
      {
        count: '1',
        attributes: [
          ...attributes({
            'http.request.method': 'GET',
            'offscreen.http.outcome': 'completed',
            ...(route && { 'http.route': route }),
          }),
          { key: 'http.response.status_code', value: { intValue: '200' } },
        ],
      },
    ],
  },
});

const resource = (extra = {}) => ({
  attributes: attributes({
    'service.name': 'game-api',
    'service.instance.id': INSTANCE,
    'deployment.environment.name': 'development',
    ...extra,
  }),
});
const line = (value) => Buffer.from(`${JSON.stringify(value)}\n`);
const PINO_SCOPE = {
  name: '@opentelemetry/instrumentation-pino',
  version: '0.69.0',
};
const RUNTIME_SCOPE = {
  name: '@opentelemetry/instrumentation-runtime-node',
  version: '0.36.0',
};
const logRecord = (requestId = WIRE_REQUEST_ID) => ({
  severityNumber: 9,
  severityText: 'info',
  body: { stringValue: 'request completed' },
  attributes: [
    ...attributes({ service: 'game-api', requestId, method: 'GET' }),
    { key: 'status', value: { intValue: '404' } },
    { key: 'responseTime', value: { intValue: '1' } },
  ],
  traceId: '',
  spanId: '',
});
const logLine = ({
  requestId,
  extra,
  record = logRecord(requestId),
  scope = PINO_SCOPE,
} = {}) =>
  line({
    resourceLogs: [
      {
        resource: resource(extra),
        scopeLogs: [{ scope, logRecords: [record] }],
      },
    ],
  });
const SAMPLE_VALUES = {
  'nodejs.eventloop.state': 'active',
  'v8js.gc.type': 'minor',
  'v8js.heap.space.name': 'new_space',
  'v8js.resource.type': 'Timeout',
};
const metric = (name) => {
  const { unit, kind, dimension, monotonic } = METRIC_FAMILIES[name];
  const point = {
    ...(dimension
      ? {
          attributes: attributes({
            [dimension[0]]: SAMPLE_VALUES[dimension[0]],
          }),
        }
      : {}),
    ...(kind === 'histogram'
      ? {
          count: '1',
          sum: 0.001,
          bucketCounts: ['1', '0'],
          explicitBounds: [0.01],
        }
      : { asDouble: 0.5 }),
  };
  return {
    name,
    unit,
    [kind]: {
      dataPoints: [point],
      ...(kind === 'gauge' ? {} : { aggregationTemporality: 2 }),
      ...(monotonic ? { isMonotonic: true } : {}),
    },
  };
};
const allMetrics = () => Object.keys(METRIC_FAMILIES).map(metric);
const metricLine = ({
  extra,
  metrics = allMetrics(),
  scope = RUNTIME_SCOPE,
} = {}) =>
  line({
    resourceMetrics: [
      { resource: resource(extra), scopeMetrics: [{ scope, metrics }] },
    ],
  });

function attemptFor(row, index) {
  const ids = EXPECTED.identities;
  return {
    case: row.id,
    attemptId: `attempt-${index}`,
    source: SOURCE,
    image: EXPECTED.image,
    endpoint: `https://127.0.0.1:${WIRE_PORT}`,
    configSha256: createHash('sha256')
      .update(receiverConfigText())
      .digest('hex'),
    mounted: { serverCert: ids[row.server].serverCert, clientCa: ids.a.ca },
    handshake: {
      ok: true,
      trustCa: ids[row.server].ca,
      clientCert: ids.a.clientCert,
    },
    app: {
      clientCert: row.client && ids[row.client].clientCert,
      trustCa: ids[row.trust].ca,
      ambientCa: row.ambient && ids[row.ambient].ca,
    },
    process: { pid: 100 + index, startTicks: String(1000 + index) },
    healthy: true,
    completedRequestId: WIRE_REQUEST_ID,
    observedMs: 16_000,
    appSettled: true,
    receiverSettled: true,
    logs: row.exports ? logLine() : Buffer.alloc(0),
    metrics: row.exports ? metricLine() : Buffer.alloc(0),
  };
}
const attempts = () => WIRE_CASES.map(attemptFor);
const verdictsFor = (list) =>
  Object.fromEntries(
    evaluateWireMatrix(list, EXPECTED).cases.map((c) => [
      c.case,
      `${c.verdict}:${c.code}`,
    ]),
  );

test('wire matrix is exactly the seven PROOF tuples', () => {
  assert.deepEqual(
    WIRE_CASES.map((c) => [
      c.id,
      c.server,
      c.clientCa,
      c.client,
      c.trust,
      c.ambient,
      c.exports,
    ]),
    [
      ['W-A+', 'a', 'a', 'a', 'a', null, true],
      ['W-B+', 'b', 'a', 'a', 'b', null, true],
      ['W-A-root-', 'a', 'a', 'a', 'b', null, false],
      ['W-B-root-', 'b', 'a', 'a', 'a', null, false],
      ['W-B-ambient-', 'b', 'a', 'a', 'a', 'b', false],
      ['W-client-missing-', 'a', 'a', null, 'a', null, false],
      ['W-client-foreign-', 'a', 'a', 'b', 'a', null, false],
    ],
  );
  assert.ok(Object.isFrozen(WIRE_CASES) && WIRE_CASES.every(Object.isFrozen));
});

const argvFor = (caseId, overrides = {}) =>
  receiverArgv({
    caseId,
    roots: ROOTS,
    context: 'default',
    trial: TRIAL,
    name: 'wire-receiver-1',
    network: 'wire-net-1',
    image: EXPECTED.image,
    uid: 1000,
    gid: 1000,
    wirePort: WIRE_PORT,
    configPath: '/trial/wire/collector.json',
    recordsDir: '/trial/wire/records',
    ...overrides,
  });

test('every receiver bind source is named the way the engine resolves it', () => {
  const mounts = (overrides) =>
    argvFor('W-A+', overrides).filter((a) => a.startsWith('type=bind'));
  const translated = mounts({ hostPath: (path) => `host:${path}` });
  assert.equal(translated.length, 5);
  assert.deepEqual(
    translated,
    mounts().map((m) => m.replace('source=', 'source=host:')),
  );
});

test('server identity mounts vary independently of the always-A client CA', () => {
  const tls = receiverConfig().receivers.otlp.protocols.grpc.tls;
  assert.equal(tls.client_ca_file, '/etc/offscreen/tls/ca.crt');
  assert.deepEqual(Object.keys(receiverConfig().service.pipelines), [
    'logs',
    'metrics',
  ]);
  for (const row of WIRE_CASES) {
    const mounts = argvFor(row.id).filter((a) => a.startsWith('type=bind'));
    const dir = '.offscreen-dev-runtime/observability';
    assert.deepEqual(mounts.slice(0, 3), [
      `type=bind,source=/trial/${row.server}/${dir}/server.crt,target=/etc/offscreen/tls/server.crt,readonly`,
      `type=bind,source=/trial/${row.server}/${dir}/server.key,target=/etc/offscreen/tls/server.key,readonly`,
      `type=bind,source=/trial/a/${dir}/ca.crt,target=/etc/offscreen/tls/ca.crt,readonly`,
    ]);
    assert.equal(mounts.length, 5);
    assert.deepEqual(
      mounts.filter((m) => !m.endsWith(',readonly')),
      ['type=bind,source=/trial/wire/records,target=/records'],
    );
  }
  const argv = argvFor('W-A+').join(' ');
  for (const flag of [
    '--pull never',
    '--read-only',
    '--memory 512m',
    '--user 1000:1000',
    `--publish 127.0.0.1:${WIRE_PORT}:4317`,
    `--label offscreen.grafana.qualification=${TRIAL}`,
    `--ulimit fsize=${WIRE_FILE_LIMIT}:${WIRE_FILE_LIMIT}`,
  ]) {
    assert.ok(argv.includes(flag), flag);
  }
  assert.equal(argv.match(/--publish/g).length, 1);
  assert.ok(!argv.includes('docker.sock'));
  for (const bad of [
    { uid: 0 },
    { image: 'collector:latest' },
    { recordsDir: '/elsewhere' },
    { configPath: '/trial/wire/records/collector.json' },
    { roots: { a: '/trial/a', b: '/other/b' } },
  ]) {
    assert.throws(() => argvFor('W-A+', bad), { code: 'wire-input' });
  }
});

test('child env is the six-key projection with only the case difference', () => {
  const roleEnv = { PATH: '/usr/bin', API_PORT: '4101' };
  const base = positiveProjection(ROOTS, WIRE_PORT);
  assert.equal(Object.keys(base).length, 6);
  const env = (id) =>
    wireChildEnv(id, { roleEnv, roots: ROOTS, wirePort: WIRE_PORT });
  assert.deepEqual(env('W-A+'), { ...roleEnv, ...base });
  const changed = (id) => {
    const got = env(id);
    return Object.keys({ ...env('W-A+'), ...got }).filter(
      (k) => got[k] !== env('W-A+')[k],
    );
  };
  const trust = ['OTEL_EXPORTER_OTLP_CERTIFICATE'];
  const client = [
    'OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE',
    'OTEL_EXPORTER_OTLP_CLIENT_KEY',
  ];
  assert.deepEqual(changed('W-B+'), trust);
  assert.deepEqual(changed('W-A-root-'), trust);
  assert.deepEqual(changed('W-B-root-'), []);
  assert.deepEqual(changed('W-B-ambient-'), ['NODE_EXTRA_CA_CERTS']);
  assert.deepEqual(changed('W-client-missing-'), client);
  assert.deepEqual(changed('W-client-foreign-'), client);
  assert.ok(!client.some((k) => k in env('W-client-missing-')));
  assert.deepEqual(
    WIRE_CASES.filter((c) => 'NODE_EXTRA_CA_CERTS' in env(c.id)).map(
      (c) => c.id,
    ),
    ['W-B-ambient-'],
  );
  for (const key of ['NODE_EXTRA_CA_CERTS', 'https_proxy', 'OTEL_X']) {
    assert.throws(
      () =>
        wireChildEnv('W-A+', {
          roleEnv: { [key]: 'x' },
          roots: ROOTS,
          wirePort: WIRE_PORT,
        }),
      { code: 'wire-ambient' },
    );
  }
});

test('wire export parsing is bounded and rejects canaries and private keys', () => {
  const parse = (bytes) => parseWireExport(bytes, 'logs', [WIRE_CANARY]);
  assert.equal(parse(logLine())[0].instance, INSTANCE);
  assert.deepEqual(parse(Buffer.alloc(0)), []);
  for (const [bytes, code] of [
    [Buffer.alloc(WIRE_FILE_LIMIT, 'x'), 'wire-oversize'],
    [logLine().subarray(0, -1), 'wire-incomplete'],
    [Buffer.from('debug output\n'), 'wire-invalid'],
    [metricLine(), 'wire-invalid'],
    [logLine({ requestId: WIRE_CANARY }), 'canary-leak'],
    [
      Buffer.from(
        logLine({ requestId: WIRE_CANARY })
          .toString()
          .replace('synthetic', '\\u0073ynthetic'),
      ),
      'canary-leak',
    ],
    [logLine({ extra: { 'host.name': 'laptop' } }), 'wire-resource-key'],
    [logLine({ extra: { 'service.name': 'other' } }), 'wire-resource'],
  ]) {
    assert.throws(() => parse(bytes), { code });
  }
});

test('all seven pass only with healthy matching positives', () => {
  assert.equal(evaluateWireMatrix(attempts(), EXPECTED).pass, true);
  assert.throws(
    () =>
      evaluateWireMatrix(attempts(), {
        ...EXPECTED,
        identities: {
          a: EXPECTED.identities.a,
          b: { ...EXPECTED.identities.b, ca: EXPECTED.identities.a.ca },
        },
      }),
    { code: 'wire-identity' },
  );
  assert.throws(
    () => evaluateWireMatrix([attempts()[0], attempts()[0]], EXPECTED),
    { code: 'wire-case' },
  );

  const dependents = {
    'W-A+': ['W-A-root-', 'W-client-missing-', 'W-client-foreign-'],
    'W-B+': ['W-B-root-', 'W-B-ambient-'],
  };
  const ids = EXPECTED.identities;
  const breakages = [
    [{ healthy: false }, 'wire-unhealthy'],
    [{ completedRequestId: null }, 'wire-no-completion'],
    [{ appSettled: false }, 'wire-unsettled'],
    [{ receiverSettled: false }, 'wire-unsettled'],
    [{ observedMs: 14_000 }, 'wire-short'],
    [{ logs: Buffer.alloc(0) }, 'wire-log-absent'],
    [{ logs: logLine({ requestId: INSTANCE }) }, 'wire-log-absent'],
    [{ metrics: Buffer.alloc(0) }, 'wire-metric-absent'],
    [
      {
        metrics: metricLine({
          metrics: [
            {
              ...metric('nodejs.eventloop.utilization'),
              gauge: { dataPoints: [] },
            },
          ],
        }),
      },
      'wire-metric-absent',
    ],
    ...[{}, { count: '0' }].map((point) => [
      {
        metrics: metricLine({
          metrics: [
            {
              ...metric('v8js.gc.duration'),
              histogram: { dataPoints: [point], aggregationTemporality: 2 },
            },
          ],
        }),
      },
      'wire-metric-absent',
    ]),
    [{ source: 'd'.repeat(40) }, 'wire-mismatch'],
    [{ image: `sha256:${hash('8')}` }, 'wire-mismatch'],
    [{ configSha256: hash('8') }, 'wire-mismatch'],
    [{ endpoint: 'https://127.0.0.1:4301' }, 'wire-mismatch'],
  ];
  for (const [control, negatives] of Object.entries(dependents)) {
    for (const [patch, code] of breakages) {
      const list = attempts().map((a) =>
        a.case === control ? { ...a, ...patch } : a,
      );
      const verdicts = verdictsFor(list);
      assert.equal(verdicts[control], `FAIL:${code}`);
      for (const id of negatives) {
        assert.equal(verdicts[id], 'BLOCKED:wire-control');
      }
    }
    // Absent, or run only after its negative.
    const without = attempts().filter((a) => a.case !== control);
    const late = [...without, attempts().find((a) => a.case === control)];
    for (const list of [without, late]) {
      for (const id of negatives) {
        assert.equal(verdictsFor(list)[id], 'BLOCKED:wire-control');
      }
    }
  }

  const negative = (id, patch) =>
    verdictsFor(
      attempts().map((a) => (a.case === id ? { ...a, ...patch(a) } : a)),
    )[id];
  for (const [id, patch, code] of [
    [
      'W-B-root-',
      (a) => ({ mounted: { ...a.mounted, serverCert: ids.a.serverCert } }),
      'wire-mismatch',
    ],
    [
      'W-B-root-',
      (a) => ({ mounted: { ...a.mounted, clientCa: ids.b.ca } }),
      'wire-mismatch',
    ],
    [
      'W-B-root-',
      (a) => ({ app: { ...a.app, clientCert: ids.b.clientCert } }),
      'wire-mismatch',
    ],
    [
      'W-B-ambient-',
      (a) => ({ app: { ...a.app, ambientCa: null } }),
      'wire-ambient',
    ],
    [
      'W-A-root-',
      (a) => ({ app: { ...a.app, ambientCa: ids.b.ca } }),
      'wire-ambient',
    ],
    [
      'W-client-missing-',
      (a) => ({ app: { ...a.app, trustCa: ids.b.ca } }),
      'wire-mismatch',
    ],
    [
      'W-A-root-',
      (a) => ({ handshake: { ...a.handshake, ok: false } }),
      'wire-unobservable',
    ],
    ['W-A-root-', () => ({ healthy: false }), 'wire-unhealthy'],
    ['W-A-root-', () => ({ logs: logLine() }), 'wire-unexpected-export'],
    [
      'W-client-foreign-',
      () => ({ metrics: metricLine() }),
      'wire-unexpected-export',
    ],
    ['W-A-root-', () => ({ process: attempts()[0].process }), 'wire-reused'],
    ['W-A-root-', () => ({ extra: true }), 'wire-evidence'],
  ]) {
    assert.equal(negative(id, patch), `FAIL:${code}`, `${id} ${code}`);
  }
});

const shutdownEvents = (names = SHUTDOWN_SEQUENCE) =>
  names.map((event, index) => ({ seq: index + 1, event, at: index * 10 }));
const shutdownEvidence = (patch = {}) => ({
  events: shutdownEvents(),
  parent: {
    signalAt: 1000,
    admissionSeenAt: 1020,
    releaseAt: 1240,
    exitedAt: 2000,
  },
  exit: { code: null, signal: 'SIGTERM' },
  ...patch,
});

test('G1-S ordering and timing oracle accepts only the exact held shutdown', () => {
  assert.deepEqual(evaluateShutdown(shutdownEvidence()), {
    signalToReleaseMs: 240,
    signalToExitMs: 1000,
  });

  const refuses = (patch, code) =>
    assert.throws(
      () => evaluateShutdown(shutdownEvidence(patch)),
      (error) => error.code === code,
      code,
    );
  const without = (name) => SHUTDOWN_SEQUENCE.filter((e) => e !== name);
  const moved = (name, ahead) => {
    const names = without(name);
    names.splice(names.indexOf(ahead), 0, name);
    return { events: shutdownEvents(names) };
  };

  refuses(moved('db.close.begin', 'probe.end'), 'shutdown-db-early');
  refuses(moved('telemetry.begin', 'db.close.end'), 'shutdown-telemetry-early');
  refuses(moved('probe.end', 'release.received'), 'shutdown-probe-early');
  refuses(moved('probe.begin', 'borrowers.held'), 'shutdown-order');
  for (const name of SHUTDOWN_SEQUENCE) {
    refuses(
      { events: shutdownEvents(without(name)) },
      name.startsWith('probe.') ? 'shutdown-probe' : 'shutdown-missing',
    );
    refuses(
      { events: shutdownEvents([...SHUTDOWN_SEQUENCE, name]) },
      'shutdown-duplicate',
    );
  }
  for (const [name, code] of [
    ['watchdog.fired', 'shutdown-watchdog'],
    ['fixture.failed', 'shutdown-fixture'],
    ['unknown', 'shutdown-evidence'],
  ]) {
    refuses({ events: shutdownEvents([...SHUTDOWN_SEQUENCE, name]) }, code);
  }
  refuses({ events: shutdownEvents().slice(1) }, 'shutdown-evidence');

  const at = (patch) => ({
    parent: { ...shutdownEvidence().parent, ...patch },
  });
  refuses(at({ admissionSeenAt: 1501, releaseAt: 1800 }), 'shutdown-admission');
  refuses(at({ releaseAt: 1219 }), 'shutdown-quiet');
  refuses(at({ releaseAt: 2501, exitedAt: 3000 }), 'shutdown-release-late');
  refuses(at({ exitedAt: 16_001 }), 'shutdown-timeout');
  refuses(at({ exitedAt: 1100 }), 'shutdown-evidence');
  refuses({ exit: null }, 'shutdown-unsettled');
  refuses({ exit: { code: 0, signal: null } }, 'shutdown-exit');
  refuses({ exit: { code: null, signal: 'SIGKILL' } }, 'shutdown-exit');
});

test('the shutdown child emits every event the oracle requires', () => {
  const child = readFileSync(
    new URL(
      '../../../../apps/api/test/fixtures/d1-native-shutdown.mjs',
      import.meta.url,
    ),
    'utf8',
  );
  for (const name of SHUTDOWN_SEQUENCE) {
    assert.ok(child.includes(`'${name}'`), name);
  }
});

const IMAGE_ID = `sha256:${'7'.repeat(64)}`;
const SECRET = 'fixture-database-password';

/** Enrolled trial with identity files and a fake driver; no process, daemon or socket is real. */
const capacity = (patch = {}) => ({
  capturedAt: NOW,
  availableMemoryBytes: { wsl: 4096 * MIB, engine: 4096 * MIB },
  freeDiskBytes: { dockerData: 6144 * MIB, scratch: 6144 * MIB },
  additionalDemandBytes: 1024 * MIB,
  ...patch,
});

async function wireFixture(t, faults = {}) {
  const f = await enrolled(t);
  const { roots } = f;
  for (const root of Object.values(roots))
    f.state.structure[root].members = group('exited');
  for (const [member, root] of Object.entries(roots)) {
    const directory = join(root, '.offscreen-dev-runtime', 'observability');
    mkdirSync(directory, { recursive: true });
    for (const name of ['server.crt', 'server.key', 'ca.crt', 'client.crt']) {
      writeFileSync(join(directory, name), `${member} ${name}`);
    }
  }
  mkdirSync(join(roots.a, 'apps/api/dist/src'), { recursive: true });
  writeFileSync(join(roots.a, 'apps/api/dist/src/main.js'), '');

  const events = [];
  const containers = new Map();
  const networks = new Map();
  const listening = new Set();
  let clock = 0;
  let serial = 0;
  const newId = () => String(++serial).padStart(64, '0');
  const flag = (argv, name) =>
    argv.flatMap((value, i) => (value === name ? [argv[i + 1]] : []));
  const dockerFake = (argv) => {
    const [, , group, verb] = argv;
    const id = argv.at(-1);
    const done = (stdout = '') => ({ code: 0, stdout: `${stdout}\n` });
    const fault = faults.docker?.(argv);
    if (fault) return fault === true ? { code: null, stdout: '' } : fault;
    if (group === 'image') return done(IMAGE_ID);
    if (group === 'network' && verb === 'create') {
      const created = newId();
      networks.set(created, flag(argv, '--label')[0].split('=')[1]);
      return done(created);
    }
    if (group === 'run') {
      const mounts = flag(argv, '--mount').map((spec) => {
        const parts = Object.fromEntries(
          spec.split(',').map((p) => p.split('=')),
        );
        return {
          Type: 'bind',
          Source: parts.source,
          Destination: parts.target,
          RW: !spec.endsWith(',readonly'),
        };
      });
      const created = newId();
      containers.set(created, {
        id: created,
        image: IMAGE_ID,
        user: flag(argv, '--user')[0],
        label: flag(argv, '--label')[0].split('=')[1],
        running: true,
        readonly: true,
        memory: 512 * MIB,
        ulimits: [{ Name: 'fsize', Soft: 4 * MIB, Hard: 4 * MIB }],
        ports: { '4317/tcp': [{ HostIp: '127.0.0.1', HostPort: '4300' }] },
        mounts,
        networks: { [flag(argv, '--network')[0]]: {} },
      });
      return done(created);
    }
    if (verb === 'inspect') {
      const value =
        group === 'network'
          ? { id, label: networks.get(id) }
          : { ...containers.get(id), ...faults.inspect };
      return done(JSON.stringify(value));
    }
    if (verb === 'stop') containers.get(id).running = false;
    if (verb === 'rm') (group === 'network' ? networks : containers).delete(id);
    return done();
  };

  const exportsFor = (env) => {
    const [container] = [...containers.values()].filter((c) => c.running);
    const source = (target) =>
      container.mounts.find((m) => m.Destination === target).Source;
    const server = source('/etc/offscreen/tls/server.crt').includes('/b/')
      ? roots.b
      : roots.a;
    const trusted =
      env.OTEL_EXPORTER_OTLP_CERTIFICATE.startsWith(`${server}/`) &&
      env.OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE?.startsWith(`${roots.a}/`);
    return trusted || faults.leakExport ? source('/records') : null;
  };
  const signals = new EventEmitter();
  const sent = [];
  // The forked child's side of G1-S, scripted; `faults.shutdown` selects one deviation.
  const forkFake = ({ file, env, cwd }) => {
    events.push('fork');
    assert.equal(cwd, roots.a);
    assert.ok(file.endsWith('/apps/api/test/fixtures/d1-native-shutdown.mjs'));
    assert.equal(env.HTTPS_PROXY, undefined);
    const records = exportsFor(env);
    const written = faults.preHold ?? {
      logs: logLine(),
      metrics: metricLine(),
    };
    for (const [signal, bytes] of Object.entries(written)) {
      writeFileSync(join(records, `${signal}.json`), bytes);
    }
    const messages = [];
    const push = (...names) => {
      for (const event of names) {
        messages.push({ seq: messages.length + 1, event, at: clock });
      }
    };
    let exit = null;
    push('listening');
    child = {
      pid: 4242,
      startTicks: '1',
      push,
      output: () => '',
      exited: () => exit,
      alive: () => exit === null,
      verified: () => faults.shutdown !== 'identity',
      messages: () => [...messages],
      send: (command) => {
        sent.push(command);
        if (command === 'hold') push('borrowers.held');
        else if (faults.shutdown !== 'hang') {
          push('release.received', 'probe.ok', 'probe.end');
          if (messages.some((m) => m.event === 'admission.closed')) {
            push('db.close.begin', 'db.close.end');
            push('telemetry.begin', 'telemetry.end');
            exit = { code: null, signal: 'SIGTERM' };
          }
        }
      },
      signal: (name) => {
        sent.push(name);
        if (name === 'SIGKILL' || sent.filter((s) => s === name).length > 1) {
          exit = { code: null, signal: name };
          return;
        }
        if (faults.shutdown === 'interrupt') signals.emit('SIGINT');
        else if (sent.includes('hold')) push('admission.closed');
        if (faults.shutdown === 'early') push('probe.end');
        if (!sent.includes('hold')) exit = { code: null, signal: name };
      },
    };
    return child;
  };
  let child;
  const driver = {
    signals,
    fork: forkFake,
    open: () => {
      child.push('probe.begin');
      return {
        responded: () => false,
        abort: async () => {
          events.push('abort');
          return true;
        },
      };
    },
    env: { PATH: '/usr/bin', HTTPS_PROXY: 'http://ambient.invalid' },
    now: () => clock,
    headroom: () => ({
      availableMemoryBytes: 4096 * MIB,
      freeDiskBytes: 6144 * MIB,
      ...faults.headroom?.({ clock, events }),
    }),
    sleep: async (ms) => {
      clock += ms;
      if (faults.signalOnSleep) signals.emit(faults.signalOnSleep);
    },
    docker: async (argv) => {
      events.push(`docker ${argv.slice(2, 4).join(' ')}`);
      return dockerFake(argv);
    },
    emit: (root, role) => {
      events.push(`emit ${role}`);
      const values =
        role === 'api'
          ? {
              API_PORT: '4101',
              DATABASE_URL: SECRET,
              DEV_API_TLS_CERT_FILE: '/fixture/cert',
              GITHUB_CLIENT_ID: 'graf-d1-fixture-client',
              GITHUB_CLIENT_SECRET: 'graf-d1-fixture-secret',
              ...faults.apiRole,
            }
          : {
              PORT: '4100',
              NODE_OPTIONS: '--use-openssl-ca',
              SSL_CERT_FILE: '/fixture/cert',
              SSL_CERT_DIR: '/fixture/trust',
            };
      const text = `${Object.entries(values)
        .map(([k, v]) => `${k}=${v}\0`)
        .join('')}OFFSCREEN_CONFIG_OK\0`;
      return faults.frame ? `${faults.frame}\0${text}` : text;
    },
    identity: (root) => {
      if (faults.identity === root.at(-1)) throw new Error('bad identity');
    },
    io: { wslpath: uncOf },
    listening: async (port) => listening.has(port),
    handshake: async () => faults.handshake !== false,
    request: async ({ path }) => ({
      status:
        faults.status?.({ path, clock }) ??
        (path.startsWith('/api/nonexistent')
          ? 404
          : path === '/api/anything'
            ? 403
            : 200),
    }),
    spawn: ({ file, env, cwd }) => {
      const kind = cwd.endsWith('web') ? 'web' : 'api';
      events.push(`spawn ${kind} ${file}`);
      clock += faults.startupMs ?? 0;
      assert.equal(env.HTTPS_PROXY, undefined);
      const records = exportsFor(env);
      if (records) {
        const instance =
          kind === 'api' ? INSTANCE : '33333333-3333-4333-8333-333333333333';
        const rename = (bytes) =>
          bytes
            .toString()
            .replace('game-api', `game-${kind}`)
            .replace(INSTANCE, instance);
        const options = { flag: 'a' };
        if (kind === 'api') {
          writeFileSync(join(records, 'logs.json'), logLine(), options);
        }
        writeFileSync(
          join(records, 'metrics.json'),
          rename(metricLine()),
          options,
        );
      }
      let exit = null;
      serial += 1;
      return {
        pid: 1000 + serial,
        startTicks: String(serial),
        output: () =>
          `${JSON.stringify({ msg: 'request completed', status: 404, method: 'GET', responseTime: 1, requestId: WIRE_REQUEST_ID })}\n`,
        exited: () => exit,
        alive: () => exit === null,
        signal: (name) => {
          if (!faults.immortal) exit = { code: null, signal: name };
        },
      };
    },
  };
  f.deps.wire = { driver, image: 'registry.invalid/collector:pinned' };
  evidence(f, 'capacity.json', capacity());
  return {
    ...f,
    events,
    containers,
    networks,
    sent,
    signals,
    wire: () => run(f.argv('a', 'wire'), f.deps),
    shutdown: () => run(f.argv('a', 'shutdown'), f.deps),
  };
}

test('wire runs capture and seven cases, ordered and fully removed', async (t) => {
  const f = await wireFixture(t);
  const result = await f.wire();
  assert.equal(result.code, 0, result.err);
  assert.equal(result.out.match(/^verdict \S+ PASS/gm).length, 7);
  assert.ok(!result.out.includes(SECRET));
  assert.equal(f.containers.size + f.networks.size, 0);
  assert.equal(f.events[0], 'docker image inspect');
  assert.deepEqual(f.events.slice(1, 3), ['emit api', 'emit web']);
  assert.equal(f.events.filter((e) => e.startsWith('spawn api')).length, 8);
  assert.equal(f.events.filter((e) => e.startsWith('spawn web')).length, 1);
});

test('wire reads no role when admission or the pin refuses', async (t) => {
  const pin = await wireFixture(t, { docker: (argv) => argv[2] === 'image' });
  assert.equal((await pin.wire()).err, 'refuse wire-pin\n');
  assert.deepEqual(pin.events, ['docker image inspect']);
  const admission = await wireFixture(t);
  admission.deps.observations.engine = () => {
    throw new Error('down');
  };
  assert.equal((await admission.wire()).err, 'refuse observation-failed\n');
  assert.deepEqual(admission.events, []);
});

test('a failed control blocks its negatives; cleanup still runs', async (t) => {
  const f = await wireFixture(t, { handshake: false });
  const { code, err } = await f.wire();
  assert.equal(code, 1);
  assert.match(err, /verdict W-A\+ FAIL wire-unobservable/);
  assert.match(err, /verdict W-A-root- BLOCKED wire-absent/);
  assert.ok(!f.events.some((e) => e.startsWith('spawn')));
  assert.equal(f.containers.size + f.networks.size, 0);
});

test('a negative that exports fails', async (t) => {
  const f = await wireFixture(t, { leakExport: true });
  assert.match(
    (await f.wire()).err,
    /verdict W-A-root- FAIL wire-unexpected-export/,
  );
});

test('a run without an acknowledged ID retains everything and stops', async (t) => {
  for (const outcome of [
    true,
    { code: 0, stdout: '' },
    { code: 0, stdout: 'abc123\n' },
  ]) {
    for (const phase of ['wire', 'shutdown']) {
      const f = await wireFixture(t, {
        docker: (argv) => argv[2] === 'run' && outcome,
      });
      const { code, err } = await f[phase]();
      assert.equal(code, 1);
      assert.match(err, /primary=wire-run .*cleanup=wire-receiver-unknown/);
      assert.match(err, new RegExp(`refuse ${phase} retained=yes`));
      assert.equal(err.match(/primary=/g).length, 1);
      assert.equal(f.networks.size, 1);
      assert.ok(
        !f.events.some((e) =>
          /^docker (ps|container (stop|rm)|network rm)/.test(e),
        ),
      );
      assert.ok(
        readdirSync(dirname(f.roots.a)).some((n) =>
          n.startsWith('offscreen-wire-'),
        ),
      );
    }
  }
});

test('a refusal before the run removes only the acknowledged network', async (t) => {
  const f = await wireFixture(t, {
    headroom: ({ events }) =>
      events.some((e) => e.startsWith('docker network create'))
        ? { availableMemoryBytes: 0 }
        : {},
  });
  f.networks.set('e'.repeat(64), 'foreign');
  const { err } = await f.wire();
  assert.match(err, /cleanup=ok/);
  assert.match(err, /refuse wire retained=no/);
  assert.ok(!f.events.some((e) => e.startsWith('docker run')));
  assert.deepEqual([...f.networks.keys()], ['e'.repeat(64)]);
});

test('an ID mismatch refuses removal and stops the matrix', async (t) => {
  const f = await wireFixture(t, { inspect: { id: 'f'.repeat(64) } });
  const { err } = await f.wire();
  assert.match(err, /cleanup=wire-id-mismatch/);
  assert.match(err, /refuse wire retained=yes/);
  assert.ok(!f.events.some((e) => /container (rm|stop)|network rm/.test(e)));
  assert.equal(f.containers.size, 1);
});

test('unknown settlement of a receiver or child retains state', async (t) => {
  for (const faults of [
    { docker: (argv) => argv[3] === 'stop' },
    { immortal: true },
  ]) {
    const f = await wireFixture(t, faults);
    const { err } = await f.wire();
    assert.match(err, /refuse wire retained=yes/);
    assert.equal(err.match(/primary=/g).length, 1);
    assert.ok(!err.includes(SECRET));
  }
});

const settled = (f) => {
  assert.equal(f.containers.size + f.networks.size, 0);
  assert.equal(f.signals.listenerCount('SIGINT'), 0);
  assert.equal(f.signals.listenerCount('SIGTERM'), 0);
};

test('shutdown holds, aborts, signals, releases and removes everything', async (t) => {
  const f = await wireFixture(t);
  const result = await f.shutdown();
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /primary=ok signals=ok cleanup=ok/);
  assert.match(result.out, /signal-to-release-ms=200 /);
  assert.deepEqual(f.sent, ['hold', 'SIGTERM', 'release']);
  assert.ok(f.events.includes('abort'));
  settled(f);
});

test('shutdown failures release the gate first and still clean up', async (t) => {
  for (const [shutdown, code, sent] of [
    ['early', 'shutdown-not-held', ['hold', 'SIGTERM', 'release']],
    ['hang', 'shutdown-timeout', ['hold', 'SIGTERM', 'release', 'SIGTERM']],
    ['identity', 'shutdown-identity', ['hold', 'release']],
    ['interrupt', 'interrupted', ['hold', 'SIGTERM', 'release', 'SIGTERM']],
  ]) {
    const f = await wireFixture(t, { shutdown });
    const { code: status, err } = await f.shutdown();
    assert.equal(status, 1, shutdown);
    assert.match(err, new RegExp(`primary=${code} `), shutdown);
    assert.deepEqual(f.sent.slice(0, sent.length), sent, shutdown);
    settled(f);
  }
});

test('a parent signal ends wire after owned cleanup', async (t) => {
  for (const signalOnSleep of ['SIGINT', 'SIGTERM']) {
    const f = await wireFixture(t, { signalOnSleep });
    const { code, err } = await f.wire();
    assert.equal(code, 1);
    assert.match(err, /capture primary=interrupted cleanup=ok/);
    assert.equal(err.match(/primary=/g).length, 1);
    settled(f);
  }
});

test('wire and shutdown require fresh lead capacity before any native launch', async (t) => {
  const f = await wireFixture(t);
  const low = { wsl: 4096 * MIB, engine: 3071 * MIB };
  for (const [code, patch, options] of [
    ['capacity-memory', { availableMemoryBytes: low }],
    [
      'capacity-disk',
      { freeDiskBytes: { dockerData: 5119 * MIB, scratch: 6144 * MIB } },
    ],
    ['capacity-stale', { capturedAt: NOW - 120_001 }],
    ['capacity-stale', { capturedAt: NOW + 1 }],
    ['capacity-projection', { additionalDemandBytes: null }],
    ['capacity-identity', { trialId: 'c'.repeat(32) }],
    ['capacity-file', {}, { mode: 0o640 }],
    ['capacity-file', {}, { text: ' '.repeat(8 * 1024 + 1) }],
  ]) {
    evidence(f, 'capacity.json', capacity(patch), options);
    for (const phase of [f.wire, f.shutdown]) {
      assert.equal((await phase()).err, `refuse ${code}\n`);
    }
  }
  rmSync(f.file('a', 'capacity.json'));
  assert.equal((await f.wire()).err, 'refuse capacity-unavailable\n');
  assert.deepEqual(f.events, []);
});

test('live headroom stops before a case or between polls and still cleans up', async (t) => {
  const low = { availableMemoryBytes: 1535 * MIB };
  const before = await wireFixture(t, { headroom: () => low });
  assert.match((await before.wire()).err, /capture primary=memory-reserve/);
  assert.ok(!before.events.some((e) => e.startsWith('spawn')));
  settled(before);
  for (const [seen, code] of [
    [low, 'memory-reserve'],
    [{ freeDiskBytes: 2047 * MIB }, 'disk-floor'],
    [{ availableMemoryBytes: null }, 'headroom-unknown'],
  ]) {
    const f = await wireFixture(t, {
      headroom: ({ clock }) => (clock > 3000 ? seen : {}),
    });
    const { err } = await f.wire();
    assert.match(err, new RegExp(`capture primary=${code} cleanup=ok`));
    assert.equal(err.match(/primary=/g).length, 1);
    settled(f);
  }
  const held = await wireFixture(t, {
    headroom: ({ events }) => (events.includes('abort') ? low : {}),
  });
  assert.match((await held.shutdown()).err, /primary=memory-reserve /);
  assert.deepEqual(held.sent.slice(0, 2), ['hold', 'release']);
  settled(held);
});

test('the real headroom read returns finite procfs and statfs bytes', () => {
  const seen = wireDriver().headroom(tmpdir());
  assert.ok(Number.isSafeInteger(seen.availableMemoryBytes));
  assert.ok(Number.isSafeInteger(seen.freeDiskBytes));
});

// Real observers over a stubbed command runner; no Git, Docker or `ss` process is started.
const uncOf = (path) => `\\\\wsl.localhost\\Test${path.replaceAll('/', '\\')}`;
const stubIo = { wslpath: uncOf };

function postgresWorld(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'graf-d1-pg-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const project = projectName(root);
  const image = `sha256:${'d'.repeat(64)}`;
  const world = {
    composeIds: [DB_ID],
    namedIds: [DB_ID],
    labeled: [DB_ID],
    volumes: [`${project}_pgdata`],
    networks: [`${project}_default`],
    volumeHolders: [DB_ID],
    networkHolders: [DB_ID],
    image,
    listeners: ['LISTEN 0 4096 127.0.0.1:4102 0.0.0.0:*'],
    volume: {
      name: `${project}_pgdata`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.volume': 'pgdata',
      },
    },
    network: {
      name: `${project}_default`,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.network': 'default',
      },
      containers: { [DB_ID]: {} },
    },
    container: {
      id: DB_ID,
      labels: {
        'com.docker.compose.project': project,
        'com.docker.compose.service': 'postgres',
        'com.docker.compose.project.working_dir': root,
        'com.docker.compose.project.config_files': `${root}/compose.yaml`,
        'com.docker.compose.container-number': '1',
        'com.docker.compose.oneoff': 'False',
      },
      reference: 'postgres:18.7-trixie',
      image,
      ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '4102' }] },
      mounts: [
        {
          Type: 'volume',
          Name: `${project}_pgdata`,
          Destination: '/var/lib/postgresql',
          RW: true,
        },
        {
          Type: 'bind',
          Source: `${root}/infra/development/postgres-init.sh`,
          Destination: '/docker-entrypoint-initdb.d/10-offscreen-roles.sh',
          RW: false,
        },
      ],
      networks: { [`${project}_default`]: {} },
      status: 'running',
      health: 'healthy',
    },
  };
  const calls = [];
  const lines = (values) => values.map((value) => `${value}\n`).join('');
  const runner = async (argv) => {
    calls.push(argv);
    if (calls.length - 1 === world.failAt) throw new Error('boom');
    if (argv[0] === 'ss') return lines(world.listeners);
    assert.deepEqual(argv.slice(0, 3), ['docker', '--context', 'ctx']);
    const [kind, verb] = argv.slice(3);
    const all = argv.join(' ');
    if (kind === 'ps') {
      if (all.includes('service=postgres')) return lines(world.composeIds);
      if (all.includes('volume=')) return lines(world.volumeHolders);
      if (all.includes('network=')) return lines(world.networkHolders);
      return lines(world.labeled);
    }
    if (kind === 'image') return `${world.image}\n`;
    if (verb === 'inspect') return JSON.stringify(world[kind]);
    if (kind === 'container') return lines(world.namedIds);
    return lines(world[`${kind}s`]);
  };
  const read = () =>
    realObservers({ runner, io: stubIo }).postgres(root, {
      context: 'ctx',
      ports: { web: 4100, api: 4101, postgres: 4102 },
    });
  return { root, project, world, calls, read };
}

test('postgres observer reports a fully verified database', async (t) => {
  const { read, calls } = postgresWorld(t);
  assert.deepEqual(await read(), {
    db: presentDb(),
    labeledResources: 3,
    unknownHolder: false,
    appListeners: false,
  });
  assert.ok(!calls.flat().some((arg) => arg.includes('.Config.Env')));
});

test('postgres observer accepts UNC path labels and bind source', async (t) => {
  const { root, world, read } = postgresWorld(t);
  const { labels, mounts } = world.container;
  labels['com.docker.compose.project.working_dir'] = uncOf(root);
  mounts[1].Source = uncOf(`${root}/infra/development/postgres-init.sh`);
  assert.equal((await read()).db.healthy, true);
});

test('postgres observer reports absence only from successful census', async (t) => {
  const { world, read } = postgresWorld(t);
  for (const key of [
    'composeIds',
    'namedIds',
    'labeled',
    'volumes',
    'networks',
    'listeners',
  ]) {
    world[key] = [];
  }
  assert.deepEqual(await read(), {
    db: absentDb(),
    labeledResources: 0,
    unknownHolder: false,
    appListeners: false,
  });
});

test('every postgres identity predicate failing refuses', async (t) => {
  const other = 'e'.repeat(64);
  const cases = [
    ['db-selection', (w) => (w.namedIds = [])],
    ['db-selection', (w) => (w.composeIds = [other])],
    ['db-selection', (w) => (w.composeIds = [DB_ID, other])],
    ['db-selection', (w) => (w.container.id = other)],
    ['command-output', (w) => (w.namedIds = ['short'])],
    ['db-resources', (w) => (w.volumes = [])],
    ['db-resources', (w) => (w.networks = [])],
    ['db-volume-labels', (w) => (w.volume.labels = {})],
    ['db-network-labels', (w) => (w.network.labels = null)],
    ...[
      'project',
      'service',
      'project.working_dir',
      'project.config_files',
      'container-number',
      'oneoff',
    ].map((label) => [
      'db-labels',
      (w) => (w.container.labels[`com.docker.compose.${label}`] = 'x'),
    ]),
    ['db-image', (w) => (w.container.reference = 'postgres:18')],
    ['db-image', (w) => (w.container.image = `sha256:${'f'.repeat(64)}`)],
    ['db-port', (w) => (w.container.ports['5432/tcp'][0].HostIp = '0.0.0.0')],
    ['db-port', (w) => (w.container.ports['5432/tcp'][0].HostPort = '5432')],
    ['db-port', (w) => (w.container.ports['80/tcp'] = [])],
    ['db-mounts', (w) => w.container.mounts.pop()],
    ['db-mounts', (w) => (w.container.mounts[0].Name = 'other')],
    ['db-mounts', (w) => (w.container.mounts[0].RW = false)],
    ['db-mounts', (w) => (w.container.mounts[1].RW = true)],
    ['db-mounts', (w) => (w.container.mounts[1].Source = '/elsewhere')],
    ['db-networks', (w) => (w.container.networks.bridge = {})],
    ['command-output', (w) => (w.listeners = ['garbage'])],
  ];
  for (const [code, mutate] of cases) {
    const { world, read } = postgresWorld(t);
    mutate(world);
    await assert.rejects(read(), { code }, `${code} ${mutate}`);
  }
});

test('postgres health, foreign holders and app listeners are reported', async (t) => {
  const other = 'e'.repeat(64);
  for (const mutate of [
    (w) => (w.container.status = 'exited'),
    (w) => (w.container.health = 'starting'),
    (w) => (w.container.health = null),
  ]) {
    const { world, read } = postgresWorld(t);
    mutate(world);
    assert.equal((await read()).db.healthy, false);
  }
  for (const mutate of [
    (w) => w.volumeHolders.push(other),
    (w) => w.networkHolders.push(other),
    (w) => (w.network.containers[other] = {}),
  ]) {
    const { world, read } = postgresWorld(t);
    mutate(world);
    const result = await read();
    assert.equal(result.unknownHolder, true);
    assert.equal(result.db.healthy, false);
  }
  for (const address of ['127.0.0.1:4100', '[::]:4101', '*:4100']) {
    const { world, read } = postgresWorld(t);
    world.listeners.push(`LISTEN 0 511 ${address} *:*`);
    assert.equal((await read()).appListeners, true);
  }
});

test('a failed command at any postgres step refuses', async (t) => {
  const probe = postgresWorld(t);
  await probe.read();
  for (let failing = 0; failing < probe.calls.length; failing += 1) {
    const world = postgresWorld(t);
    world.world.failAt = failing;
    await assert.rejects(world.read(), { message: 'boom' }, `step ${failing}`);
  }
});

function gitRunner(overrides = {}) {
  const out = {
    '--verify HEAD': `${SOURCE}\n`,
    '--abbrev-ref HEAD': 'HEAD\n',
    '--show-toplevel': '/trial/a\n',
    '--git-common-dir': '/repo/.git\n',
    '--untracked-files=all': '',
    '--porcelain -z': `worktree /repo\0HEAD x\0\0worktree /trial/a\0detached\0\0`,
    ...overrides,
  };
  return async (argv) => {
    assert.deepEqual(argv.slice(0, 4), [
      'git',
      '--no-optional-locks',
      '-C',
      '/trial/a',
    ]);
    const key = Object.keys(out).find((k) => argv.join(' ').endsWith(k));
    return out[key];
  };
}

test('git observer projects detachment, cleanliness and registration', async () => {
  const read = (overrides) =>
    realObservers({ runner: gitRunner(overrides), io: stubIo }).git('/trial/a');
  const good = {
    head: SOURCE,
    detached: true,
    clean: true,
    registered: true,
    commonDir: '/repo/.git',
  };
  assert.deepEqual(await read(), good);
  for (const [overrides, expected] of [
    [{ '--abbrev-ref HEAD': 'main\n' }, { detached: false }],
    [{ '--untracked-files=all': '?? x\n' }, { clean: false }],
    [{ '--show-toplevel': '/repo\n' }, { registered: false }],
    [{ '--porcelain -z': 'worktree /repo\0\0' }, { registered: false }],
    [
      { '--porcelain -z': 'worktree /trial/a\0prunable gone\0\0' },
      { registered: false },
    ],
  ]) {
    assert.deepEqual(await read(overrides), { ...good, ...expected });
  }
  await assert.rejects(read({ '--verify HEAD': '' }), {
    code: 'command-output',
  });
});

test('engine observer contacts only a verified local endpoint', async () => {
  const read = async (endpoint) => {
    const calls = [];
    const observers = realObservers({
      io: stubIo,
      runner: async (argv) => {
        calls.push(argv);
        if (argv[1] === 'context') return `${endpoint}\n`;
        return argv.at(-1) === '{{.ID}}' ? 'engine-1\n' : 'n|linux|os\n';
      },
    });
    return { result: await observers.engine('ctx'), calls };
  };
  const { result, calls } = await read('unix:///var/run/docker.sock|false');
  assert.deepEqual(result, {
    daemonId: 'engine-1',
    host: 'unix:///var/run/docker.sock',
    skipTlsVerify: false,
    probe: 'n|linux|os',
  });
  assert.ok(calls.slice(1).every((argv) => argv[2] === 'ctx'));
  for (const [endpoint, code] of [
    ['tcp://10.0.0.1:2375|false', 'engine-refused'],
    ['unix:///var/run/docker.sock|true', 'engine-tls'],
    ['', 'command-output'],
  ]) {
    await assert.rejects(read(endpoint), { code });
  }
});

test('command runner refuses failure and oversized output', async () => {
  const node = (script) => commandRunner([process.execPath, '-e', script]);
  assert.equal(await node('process.stdout.write("ok")'), 'ok');
  for (const script of [
    'process.exit(1)',
    `process.stdout.write("x".repeat(${COMMAND_OUTPUT_LIMIT + 1}))`,
  ]) {
    await assert.rejects(node(script), { code: 'command-failed' });
  }
});

test('the observation window opens after readiness and ends responsive', async (t) => {
  const slow = await wireFixture(t, { startupMs: 40_000 });
  const result = await slow.wire();
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /capture primary=ok cleanup=ok observed-ms=35000/);
  assert.match(result.out, /capture-field-contract=verified/);
  const dead = await wireFixture(t, {
    status: ({ path, clock }) =>
      path === '/healthz/ready' && clock >= 35_000 ? 503 : undefined,
  });
  const { err } = await dead.wire();
  assert.match(err, /capture primary=wire-unresponsive cleanup=ok/);
  assert.match(err, /capture-field-contract=failed/);
});

test('the capture contract rejects any record outside the source schema', () => {
  const WEB = '33333333-3333-4333-8333-333333333333';
  const web = { 'service.name': 'game-web', 'service.instance.id': WEB };
  const check = ({ log = {}, api = {}, other = { extra: web }, http } = {}) =>
    checkCaptureContract(
      parseWireExport(logLine(log), 'logs', [WIRE_CANARY]),
      parseWireExport(
        Buffer.concat([
          metricLine(api),
          metricLine(other),
          ...(http
            ? [metricLine({ scope: { name: 'offscreen.http' }, metrics: http })]
            : []),
        ]),
        'metrics',
        [WIRE_CANARY],
      ),
    );
  check();
  const delay = {
    name: 'nodejs.eventloop.delay.p99',
    unit: 's',
    gauge: { dataPoints: [{ asDouble: 0 }] },
  };
  check({ api: { metrics: [...allMetrics(), delay] } });

  const record = (patch) => ({ log: { record: { ...logRecord(), ...patch } } });
  const field = (key, value) =>
    record({ attributes: [...logRecord().attributes, { key, value }] });
  const changed = (name, patch) => ({
    api: {
      metrics: allMetrics().map((m) =>
        m.name === name ? { ...m, ...patch } : m,
      ),
    },
  });
  const ELU = 'nodejs.eventloop.utilization';
  const without = allMetrics().filter((m) => m.name !== 'v8js.gc.duration');
  for (const [input, code] of [
    [{ log: { scope: { ...PINO_SCOPE, version: '0.68.0' } } }, 'capture-scope'],
    [{ log: { extra: web } }, 'capture-log-service'],
    [record({ body: { stringValue: 'raw GET /x' } }), 'capture-log-body'],
    [record({ severityText: 'warn' }), 'capture-log-severity'],
    [record({ traceId: 'ab' }), 'capture-log-record'],
    [record({ traceId: 'a'.repeat(32) }), 'capture-log-record'],
    [record({ spanId: 'b'.repeat(16) }), 'capture-log-record'],
    [record({ flags: 1 }), 'capture-log-record'],
    [field('context', { stringValue: 'x' }), 'capture-log-field'],
    [field('err.name', { stringValue: 'x' }), 'capture-log-field'],
    [field('route', { stringValue: '/api/me' }), 'capture-log-field'],
    [{ http: [requestDuration('/healthz/x')] }, 'capture-metric-attributes'],
    [
      record({
        attributes: logRecord().attributes.map((a) =>
          a.key === 'status' ? { ...a, value: { stringValue: '404' } } : a,
        ),
      }),
      'capture-log-field',
    ],
    [
      { api: { metrics: [...allMetrics(), { ...delay, name: 'other' }] } },
      'capture-metric-family',
    ],
    [changed(ELU, { unit: 's' }), 'capture-metric-type'],
    [
      changed('v8js.memory.heap.space.size', {
        sum: { dataPoints: [], aggregationTemporality: 1 },
      }),
      'capture-metric-type',
    ],
    [
      changed(ELU, {
        gauge: {
          dataPoints: [{ asDouble: 1, attributes: attributes({ pid: '1' }) }],
        },
      }),
      'capture-metric-attributes',
    ],
    [
      changed('v8js.resource.active', {
        gauge: {
          dataPoints: [
            { attributes: attributes({ 'v8js.resource.type': 'Private' }) },
          ],
        },
      }),
      'capture-metric-attributes',
    ],
    ...[
      {},
      { asDouble: 1, asInt: '1' },
      { asDouble: 'NaN' },
      { asDouble: null },
      { asInt: '01' },
      { asInt: 1.5 },
      { asInt: '9223372036854775808' },
    ].map((point) => [
      changed(ELU, { gauge: { dataPoints: [point] } }),
      'capture-metric-value',
    ]),
    [{ other: {} }, 'capture-runtime-absent'],
    [
      { api: { metrics: without }, other: { extra: web, metrics: without } },
      'capture-family-absent',
    ],
    [{ other: { extra: { 'service.name': 'game-web' } } }, 'capture-instance'],
  ]) {
    assert.throws(() => check(input), { code }, code);
  }

  check(field('route', { stringValue: '/healthz/live' }));
  check(record({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), flags: 1 }));
  for (const route of [undefined, '/healthz/ready']) {
    check({ http: [requestDuration(route)] });
  }

  for (const point of [{ asDouble: 0 }, { asInt: 0 }, { asInt: '-1' }]) {
    check(changed(ELU, { gauge: { dataPoints: [point] } }));
  }
  const gc = (point) =>
    allMetrics().map((m) =>
      m.name === 'v8js.gc.duration'
        ? {
            ...m,
            histogram: {
              ...m.histogram,
              dataPoints: [
                {
                  attributes: m.histogram.dataPoints[0].attributes,
                  ...point,
                },
              ],
            },
          }
        : m,
    );
  for (const point of [{}, { count: '0' }, { count: 0 }]) {
    assert.throws(
      () =>
        check({
          api: { metrics: gc(point) },
          other: { extra: web, metrics: gc(point) },
        }),
      { code: 'capture-family-absent' },
    );
    // A zero-count snapshot beside a real observation is legitimate.
    check({ api: { metrics: gc(point) } });
  }
});

test('shutdown never holds before both API signals are exported', async (t) => {
  const otherInstance = metricLine({
    extra: { 'service.instance.id': '33333333-3333-4333-8333-333333333333' },
  });
  for (const preHold of [
    {},
    { logs: logLine() },
    { metrics: metricLine() },
    { logs: logLine(), metrics: otherInstance },
    {
      logs: logLine(),
      metrics: metricLine({
        metrics: [
          {
            ...metric('nodejs.eventloop.utilization'),
            gauge: { dataPoints: [{}] },
          },
        ],
      }),
    },
    { logs: logLine().subarray(0, -1), metrics: metricLine() },
  ]) {
    const f = await wireFixture(t, { preHold });
    const { err } = await f.shutdown();
    assert.match(err, /primary=shutdown-signals-absent /);
    assert.ok(!f.sent.includes('hold'));
    settled(f);
  }
});

test('failed database close or telemetry shutdown is never reported as ended', async () => {
  const source = readFileSync(
    new URL(
      '../../../../apps/api/test/fixtures/d1-native-shutdown.mjs',
      import.meta.url,
    ),
    'utf8',
  );
  const declaration = (name) =>
    source.match(new RegExp(`^function ${name}\\(.*?^}$`, 'ms'))[0];
  const events = [];
  const wrappers = runInNewContext(
    `${declaration('observeDatabase')}
${declaration('observeTelemetry')}
({ observeDatabase, observeTelemetry })`,
    { emit: (event) => events.push(event) },
  );
  const failure = new Error('close failed');
  const reject = async () => {
    throw failure;
  };
  const database = { checkConnection: reject, close: reject };
  wrappers.observeDatabase(database);
  for (const [operation, expected] of [
    [database.close, ['db.close.begin', 'fixture.failed']],
    [wrappers.observeTelemetry(reject), ['telemetry.begin', 'fixture.failed']],
    [database.checkConnection, ['probe.begin', 'probe.end']],
  ]) {
    events.length = 0;
    await assert.rejects(operation(), (error) => error === failure);
    assert.deepEqual(events, expected);
  }
});

test('ambient Docker and Git variables reach neither reads nor writes', async (t) => {
  const dirty = {
    DOCKER_HOST: 'tcp://x:1',
    DOCKER_CONFIG: '/x',
    GIT_DIR: '/x',
  };
  const env = { PATH: '/usr/bin', ...dirty };
  scrubEnvironment(env);
  assert.deepEqual(env, { PATH: '/usr/bin' });
  const before = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(dirty)) delete process.env[key];
    Object.assign(process.env, before);
  });
  Object.assign(process.env, dirty);
  const seen = await commandRunner([
    process.execPath,
    '-e',
    'process.stdout.write(String(Object.keys(process.env).filter((k) => /^(DOCKER|GIT)_/.test(k))))',
  ]);
  assert.equal(seen, '');
});

test('an engine changed after admission refuses every mutation', async (t) => {
  for (const [verb, allowed] of [
    ['create', 0],
    ['stop', 2],
  ]) {
    const f = await wireFixture(t);
    const { driver } = f.deps.wire;
    const docker = driver.docker;
    driver.docker = async (argv) => {
      const result = await docker(argv);
      const trigger =
        verb === 'create' ? argv[2] === 'image' : argv[2] === 'run';
      if (trigger) f.state.engine.daemonId = 'DAEMON:TWO';
      return result;
    };
    const { code, err } = await f.wire();
    assert.equal(code, 1);
    assert.match(err, /record-engine/);
    const mutations = f.events.filter((e) =>
      /docker (run|network (create|rm)|container (stop|rm))/.test(e),
    );
    assert.equal(mutations.length, allowed, String(mutations));
  }
});

test('identity, role frame and synthetic OAuth refuse before any launch', async (t) => {
  for (const [faults, code] of [
    [{ identity: 'a' }, 'wire-identity'],
    [{ identity: 'b' }, 'wire-identity'],
    [{ frame: 'API_PORT=4101' }, 'wire-role'],
    [{ frame: 'bad key=1' }, 'wire-role'],
    [{ apiRole: { GITHUB_CLIENT_ID: 'real-client' } }, 'wire-oauth'],
    [{ apiRole: { GITHUB_CLIENT_SECRET: '' } }, 'wire-oauth'],
  ]) {
    const f = await wireFixture(t, faults);
    assert.equal((await f.wire()).err, `refuse ${code}\n`);
    assert.ok(!f.events.some((e) => /^(spawn|fork)|network create/.test(e)));
    if (faults.identity) assert.ok(!f.events.some((e) => /^emit/.test(e)));
  }
  assert.throws(() => wireDriver().identity(tmpdir()));
});

test('receiver mounts accept canonical or UNC spellings only', async (t) => {
  const withMounts = async (edit) => {
    const f = await wireFixture(t);
    const { driver } = f.deps.wire;
    const docker = driver.docker;
    driver.docker = async (argv) => {
      const result = await docker(argv);
      if (argv[2] !== 'container' || argv[3] !== 'inspect') return result;
      const seen = JSON.parse(result.stdout);
      seen.mounts = seen.mounts.map((m) => ({ ...m, Source: edit(m) }));
      return { code: 0, stdout: JSON.stringify(seen) };
    };
    return f.wire();
  };
  // The fake receiver reads sources back from its own record, so UNC changes only the inspection.
  assert.equal((await withMounts((m) => uncOf(m.Source))).code, 0);
  const opaque = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/Test/';
  for (const edit of [
    (m) => (m.RW ? `${opaque}${'a'.repeat(64)}` : m.Source),
    (m) => (m.RW ? `${m.Source}/..` : m.Source),
    (m) => (m.RW ? m.Source : `${m.Source}.foreign`),
  ]) {
    assert.match((await withMounts(edit)).err, /primary=wire-inspect /);
  }
});

test('a group is signalled only under its live, matching leader', () => {
  const sent = [];
  const make = () => {
    const child = new EventEmitter();
    child.pid = 4242;
    for (const name of ['stdout', 'stderr']) {
      child[name] = new EventEmitter();
      child[name].setEncoding = () => child[name];
    }
    let ticks = '7';
    let residual = true;
    const handle = owned(child, {
      ticksOf: () => ticks,
      kill: (pid, name) => {
        if (!residual) {
          throw Object.assign(new Error('gone'), { code: 'ESRCH' });
        }
        if (name !== 0) sent.push([pid, name]);
      },
    });
    return {
      child,
      handle,
      reuse: (value) => (ticks = value),
      reap: () => (residual = false),
    };
  };
  const live = make();
  live.handle.signal('SIGTERM');
  assert.deepEqual(sent.splice(0), [[-4242, 'SIGTERM']]);
  for (const value of ['8', null]) {
    live.reuse(value);
    live.handle.signal('SIGKILL');
  }
  // The leader exited but its pipes are open: not settled, never signalled, output still arriving.
  const draining = make();
  draining.child.emit('exit', 0, null);
  assert.equal(draining.handle.exited(), null);
  assert.equal(draining.handle.leaderExited(), true);
  draining.handle.signal('SIGKILL');
  assert.deepEqual(sent, []);
  draining.child.stdout.emit('data', 'late-canary');
  draining.reap();
  draining.child.emit('close', 0, null);
  assert.deepEqual(draining.handle.exited(), { code: 0, signal: null });
  assert.equal(draining.handle.alive(), false);
  assert.equal(draining.handle.failed(), false);
  assert.equal(draining.handle.output(), 'late-canary');

  const late = make();
  late.child.emit('exit', 0, null);
  late.child.stderr.emit('data', 'x'.repeat(4 * MIB + 1));
  late.child.emit('close', 0, null);
  assert.throws(() => late.handle.output(), { code: 'wire-oversize' });

  // A group outliving its closed leader stays unknown.
  const residue = make();
  residue.child.emit('exit', 0, null);
  residue.child.emit('close', 0, null);
  assert.equal(residue.handle.alive(), true);
  residue.handle.signal('SIGKILL');
  assert.deepEqual(sent, []);

  const unlaunched = make();
  unlaunched.child.emit('error', new Error('ENOENT'));
  assert.equal(unlaunched.handle.exited(), null);
  assert.equal(unlaunched.handle.failed(), true);

  const noisy = make();
  noisy.child.stdout.emit('data', 'x'.repeat(4 * MIB));
  assert.equal(noisy.handle.output().length, 4 * MIB);
  noisy.child.stderr.emit('data', 'x');
  assert.throws(() => noisy.handle.output(), { code: 'wire-oversize' });
});
