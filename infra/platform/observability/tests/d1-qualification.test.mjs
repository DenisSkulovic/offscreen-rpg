// Offline proof of the P0 identity and admission predicates: temporary directories and stubbed
// Git/engine/role/structure observations only. No daemon, app or native claim.
/* global structuredClone */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';

import { projectName } from '../../../development/config.mjs';
import {
  checkAuthRefused,
  checkLogMarker,
  classifySeries,
  evaluateSample,
  loopbackRequest,
  parseArgs,
  parseVector,
  RECORD_DIR,
  RESPONSE_LIMIT,
  run,
  SERVICE_LIMIT_MIB,
  summarizeSamples,
  TTL_MS,
} from './d1-qualification.mjs';

const SOURCE = 'a'.repeat(40);
const TRIAL = 'b'.repeat(32);
const DB_ID = 'c'.repeat(64);
const NOW = 1_800_000_000_000;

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
      group: 'absent',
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
  f.state.structure[f.roots.a].group = 'running';
  f.state.structure[f.roots.b].group = 'running';
  return f;
}

// An admitted phase ends here until its executor exists; it never reports success.
const ADMITTED = 'refuse phase-not-implemented';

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
  assert.equal(parseArgs([...base, '--phase', 'observe']).phase, 'observe');
  for (const argv of [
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

test('real execution is closed until the predecessor is bound', () => {
  const script = fileURLToPath(
    new URL('./d1-qualification.mjs', import.meta.url),
  );
  const argv = [
    '--root',
    '/nonexistent/a',
    '--source',
    SOURCE,
    '--context',
    'default',
  ];
  for (const phase of ['observe', 'wire']) {
    const r = spawnSync(
      process.execPath,
      [script, ...argv, '--trial', TRIAL, '--phase', phase],
      { encoding: 'utf8' },
    );
    assert.deepEqual(
      [r.status, r.stdout, r.stderr],
      [1, '', 'refuse predecessor-not-bound\n'],
    );
  }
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
    for (const phase of ['observe', 'sample'])
      assert.equal(await f.call(member, phase), ADMITTED);
  }
  f.state.structure[f.roots.a].group = 'stopped';
  assert.equal(await f.call('a', 'wire'), ADMITTED);
  assert.equal(await f.call('a', 'shutdown'), ADMITTED);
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
      (f.state.structure[f.roots.a].group = 'stopped'),
  };
  for (const [expected, mutate] of Object.entries(cases)) {
    const f = await enrolled(t);
    mutate(f);
    assert.equal(await f.call('a', 'observe'), expected);
  }
  const f = await enrolled(t);
  assert.equal(await f.call('a', 'wire'), 'refuse group-state');
  const structure = f.state.structure[f.roots.a];
  structure.group = 'stopped';
  structure.appListeners = true;
  assert.equal(await f.call('a', 'shutdown'), 'refuse app-listeners');
  structure.db.healthy = false;
  assert.equal(await f.call('a', 'wire'), 'refuse db-unhealthy');
  structure.db.namedIds = [];
  assert.equal(await f.call('a', 'wire'), 'refuse db-selection');
});

test('B is group-only: any database or db-id refuses', async (t) => {
  const f = await enrolled(t);
  assert.equal(await f.call('b', 'observe'), ADMITTED);
  f.state.structure[f.roots.b].db = presentDb();
  assert.equal(await f.call('b', 'observe'), 'refuse db-unexpected');
  f.state.structure[f.roots.b].db = absentDb();
  writeFileSync(f.file('b', 'db-id'), `${DB_ID}\n`, { mode: 0o600 });
  assert.equal(await f.call('b', 'sample'), 'refuse db-id-presence');
});

const REQUEST_ID = '11111111-2222-4333-8444-555555555555';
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
const streams = (
  stream = { requestId: REQUEST_ID, service_name: 'game-api' },
  line = 'request completed',
) => ok({ resultType: 'streams', result: [{ stream, values: [['1', line]] }] });
const marker = { requestId: REQUEST_ID, canaries: [CANARY] };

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

async function observeWith(t, member, override, query = {}) {
  const f = await enrolled(t);
  const stub = grafana(override);
  let clock = NOW;
  f.deps.now = () => clock;
  f.deps.query = {
    auth: () => ({ user: 'admin', password: PASSWORD }),
    marker: () => marker,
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

  const b = await observeWith(t, 'b', undefined, { marker: undefined });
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
    'log-body': when(logs, streams(undefined, 'request failed')),
    'log-field': when(logs, streams({ requestId: REQUEST_ID, url_path: '/' })),
    'canary-leak': when(
      logs,
      streams({ requestId: REQUEST_ID, extra: CANARY }),
    ),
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
  const unmarked = await observeWith(t, 'a', undefined, {
    marker: () => ({ requestId: REQUEST_ID, canaries: [] }),
  });
  assert.equal(unmarked.result.err, 'refuse marker-unavailable\n');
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
    () => checkLogMarker(streams(), { ...marker, requestId: '"} | x' }),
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
    id: DB_ID,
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

test('sample phase prints a finite receipt and fails closed on a stopped member', async (t) => {
  const f = await enrolled(t);
  const current = snapshot();
  f.deps.sample = { collect: () => current };
  const argv = [
    ...['--root', f.roots.a, '--source', SOURCE],
    ...['--context', 'default', '--trial', TRIAL, '--phase', 'sample'],
  ];
  assert.equal(
    (await run(argv, f.deps)).out,
    'ok sample a total-mib=1000 under-steady-target=met disk-free-mib=6144 store-mib=prometheus:1,loki:1,tempo:0,grafana:1\n',
  );
  Object.assign(current.containers[1], { running: false, memoryBytes: 0 });
  assert.equal((await run(argv, f.deps)).err, 'refuse member-stopped\n');
});
