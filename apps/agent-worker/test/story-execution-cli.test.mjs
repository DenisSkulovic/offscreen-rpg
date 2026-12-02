// D06 E1 D6-AC-H01 offline checks of the qualification CLI: strict arguments, import inertness, direct-execution
// refusal, fixed suite dispatch, admission ordering, scenario execution through injected adapters and failure /
// cleanup propagation. Every effectful seam is a fake; no PostgreSQL, Temporal, Kubernetes or network. NOT SQL or
// native qualification evidence and not an A1-A8 gate result.
import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clearImmediate, setImmediate } from 'node:timers';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';
import { createCredentialSnapshot } from './story-execution-fixture/cli-custody.mjs';
import { wrapDatabase } from './story-execution-fixture/composition.mjs';
import {
  CliRefusal,
  SQL_SCENARIO_PLAN,
  SUITE_MODULES,
  isDirectExecution,
  parseCliArgs,
  readProtectedManifest,
  runCli,
  startDirect,
} from './story-execution-qualification.mjs';
import { RUNTIME_RELATIONS } from './story-execution-fixture/database.mjs';
import {
  FIXTURE_RELATIONS,
  readFixtureSchemaSql,
} from './story-execution-fixture/schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LAUNCHER = path.join(HERE, 'story-execution-qualification.mjs');
const RUN = '22222222-2222-4222-8222-222222222222';
const SHA = 'b'.repeat(40);
const UID = process.getuid();
const PM_START = '1790000000.123456';
const GOOD_SOURCE = Object.freeze({
  head: SHA,
  clean: true,
  installFrozen: true,
  node: '24.19.0',
  pg: '8.23.0',
  artifacts: Object.freeze({
    closureSha256: 'c'.repeat(64),
    lockSha256: 'd'.repeat(64),
    workspacePackages: 3,
    externalPackages: 9,
  }),
});
const RUNTIME_IDENTITY = Object.freeze({
  database: 'offscreen_db_test',
  user: 'run_role',
  databaseOid: 16401,
  runtimeRoleOid: 16403,
  host: '127.0.0.1',
  port: 55432,
  serverVersion: 180007,
  postmasterStart: PM_START,
});
/** Fake suite module in the maintained shape: four fixed scenarios whose run(ctx) is `runFn(ctx, id)`. */
const fakeSuite = (runFn) => ({
  SQL_SCENARIOS: SQL_SCENARIO_PLAN.map((plan) => ({
    SCENARIO_ID: plan.id,
    scenarioMetadata: {
      id: plan.id,
      suite: 'sql',
      assertions: [...plan.assertions],
    },
    run: (ctx) => runFn(ctx, plan.id),
  })),
  run: () => {
    throw new Error(
      'the runner must drive SQL_SCENARIOS, not the shared-ctx run',
    );
  },
});
const MIG_URL = 'postgresql://mig_role:migpw@127.0.0.1:55432/offscreen_db_test';
const RUN_URL = 'postgresql://run_role:runpw@127.0.0.1:55432/offscreen_db_test';
// every timer fires on the next macrotask: anything that has not settled by then counts as unsettled
const fireAll = {
  setTimer: (fn) => setImmediate(fn),
  clearTimer: (h) => clearImmediate(h),
};
const MIG = { name: 'mig_role', oid: 16402 };
const RUNR = { name: 'run_role', oid: 16403 };
const SUITE_HREF = new URL(
  './story-execution-fixture/sql-suite.mjs',
  new URL('./story-execution-qualification.mjs', import.meta.url),
).href;

// ---------- parse ----------

const goodArgs = (over = {}) => {
  const a = {
    suite: 'sql',
    sha: SHA,
    run: RUN,
    manifest: '/abs/manifest.json',
    ...over,
  };
  return [
    '--suite',
    a.suite,
    '--authorize-disposable',
    '--source-sha',
    a.sha,
    '--run-id',
    a.run,
    '--manifest',
    a.manifest,
  ];
};

test('parse: exact documented arguments in any order are accepted', () => {
  const p = parseCliArgs(goodArgs());
  assert.deepEqual(
    { ...p },
    {
      suite: 'sql',
      sourceSha: SHA,
      runId: RUN,
      manifest: '/abs/manifest.json',
      authorizeDisposable: true,
    },
  );
  const shuffled = [
    '--manifest',
    '/abs/m.json',
    '--run-id',
    RUN,
    '--authorize-disposable',
    '--suite',
    'joint',
    '--source-sha',
    SHA,
  ];
  assert.equal(parseCliArgs(shuffled).suite, 'joint'); // parse accepts the closed suite set; runCli refuses native
});

test('parse: missing, duplicate, unknown and malformed arguments refuse', () => {
  const base = goodArgs();
  const cases = {
    empty: [],
    'no authorize': base.filter((a) => a !== '--authorize-disposable'),
    'dup authorize': [...base, '--authorize-disposable'],
    'dup suite': [...base, '--suite', 'sql'],
    'dup manifest': [...base, '--manifest', '/abs/other.json'],
    unknown: [...base, '--module', './evil.mjs'],
    positional: [...base, 'extra'],
    'equals form': [
      '--suite=sql',
      '--authorize-disposable',
      '--source-sha',
      SHA,
      '--run-id',
      RUN,
      '--manifest',
      '/abs/m.json',
    ],
    'value is flag': [
      '--suite',
      '--authorize-disposable',
      '--source-sha',
      SHA,
      '--run-id',
      RUN,
      '--manifest',
      '/abs/m.json',
    ],
    'trailing flag': [...base.slice(0, -1)],
    'empty value': goodArgs({ manifest: '' }),
    'bad suite': goodArgs({ suite: 'native' }),
    'proto suite': goodArgs({ suite: '__proto__' }),
    'upper sha': goodArgs({ sha: 'B'.repeat(40) }),
    'short sha': goodArgs({ sha: 'b'.repeat(39) }),
    'v1 uuid': goodArgs({ run: '22222222-2222-1222-8222-222222222222' }),
    'relative manifest': goodArgs({ manifest: 'manifest.json' }),
    'dotdot manifest': goodArgs({ manifest: '/abs/../etc/m.json' }),
    'non string': [1, 2],
  };
  for (const [name, argv] of Object.entries(cases))
    assert.throws(
      () => parseCliArgs(argv),
      (e) => e instanceof CliRefusal,
      name,
    );
});

test('parse: isDirectExecution is only true for this very file as the entry script', () => {
  const metaUrl = new URL(
    './story-execution-qualification.mjs',
    import.meta.url,
  ).href;
  const real = (p) => p;
  assert.equal(
    isDirectExecution({ metaUrl, argv1: LAUNCHER, realpath: real }),
    true,
  );
  assert.equal(
    isDirectExecution({
      metaUrl,
      argv1: path.join(HERE, 'other.mjs'),
      realpath: real,
    }),
    false,
  );
  assert.equal(
    isDirectExecution({ metaUrl, argv1: undefined, realpath: real }),
    false,
  );
  assert.equal(
    isDirectExecution({
      metaUrl,
      argv1: LAUNCHER,
      realpath: () => {
        throw new Error('x');
      },
    }),
    false,
  );
  assert.equal(isDirectExecution(), false); // the test runner is the entry script
});

// ---------- direct execution (real child processes; no adapter-reaching effect is possible) ----------

function direct(args, home) {
  return spawnSync(process.execPath, [LAUNCHER, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: home },
    timeout: 30_000,
  });
}
const tmp = (p) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p)));

test('import is inert: no output, no files, no exit code change', () => {
  const home = tmp('se-cli-import-');
  const r = spawnSync(
    process.execPath,
    [
      '-e',
      `import(${JSON.stringify(new URL('./story-execution-qualification.mjs', import.meta.url).href)}).then(() => console.log('imported'))`,
    ],
    {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: home },
      timeout: 30_000,
    },
  );
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'imported');
  assert.equal(r.stderr, '');
  assert.deepEqual(fs.readdirSync(home), []);
});

test('direct run refuses bad command lines nonzero with no success output and no effect', () => {
  const home = tmp('se-cli-direct-');
  const missing = path.join(home, 'missing.json');
  const cases = [
    [],
    ['--suite', 'sql'],
    [...goodArgs({ manifest: missing }), '--suite', 'sql'],
    goodArgs({ manifest: missing }).slice(0, -2),
    goodArgs({ suite: 'bogus', manifest: missing }),
  ];
  for (const argv of cases) {
    const r = direct(argv, home);
    assert.equal(r.status, 1, JSON.stringify(argv));
    assert.equal(r.stdout, '');
    assert.match(
      r.stderr,
      /story-execution-qualification FAILED: CliRefusal:args-/,
    );
  }
  assert.deepEqual(fs.readdirSync(home), []);
});

test('direct run: every suite reads the protected manifest first; a missing manifest fails nonzero with no effect', () => {
  const home = tmp('se-cli-native-');
  const missing = path.join(home, 'missing.json');
  for (const suite of ['transport', 'recovery', 'joint']) {
    const r = direct(goodArgs({ suite, manifest: missing }), home);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /CliRefusal:manifest-unreadable/);
  }
  const s = direct(goodArgs({ manifest: missing }), home);
  assert.equal(s.status, 1);
  assert.equal(s.stdout, '');
  assert.match(s.stderr, /CliRefusal:manifest-unreadable/);
  assert.deepEqual(fs.readdirSync(home), []);
});

// ---------- runCli through injected adapters ----------

function catalog() {
  const c = {
    relations: [],
    grants: new Set(),
    connect: false,
    usage: false,
    otherSchemaCount: 0, // real projection: count(*)::int
    ended: 0,
    queries: [],
  };
  const identity = {
    database: 'offscreen_db_test',
    user: MIG.name,
    database_oid: 16401,
    role_oid: MIG.oid,
    system_identifier: '7123456789012345678',
    server_version: 180007,
    host: '127.0.0.1',
    port: 55432,
    encoding: 'UTF8',
    database_owner_oid: MIG.oid,
  };
  const fixtureSql = readFixtureSchemaSql();
  c.client = {
    async end() {
      c.ended += 1;
    },
    async query(text) {
      c.queries.push(text.slice(0, 40));
      const rows = (r) => ({ rows: r });
      if (text.startsWith('SELECT (SELECT system_identifier'))
        return rows([
          {
            systemIdentifier: '7123456789012345678',
            serverVersion: 180007,
            host: '127.0.0.1',
            port: 55432,
            database: 'offscreen_db_test',
            databaseOid: 16401,
            migrationRoleOid: MIG.oid,
            runtimeRoleOid: RUNR.oid,
            postmasterStart: PM_START,
            otherSessions: 0,
          },
        ]);
      if (text.startsWith('SELECT current_database() AS database'))
        return rows([identity]);
      if (text.includes('FROM pg_roles WHERE rolname = ANY')) {
        const flags = {
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolbypassrls: false,
          rolreplication: false,
        };
        return rows([
          { name: MIG.name, oid: MIG.oid, ...flags },
          { name: RUNR.name, oid: RUNR.oid, ...flags },
        ]);
      }
      if (text.includes('FROM pg_auth_members')) return rows([{ n: 0 }]);
      if (text.startsWith('SELECT pg_has_role'))
        return rows([{ member: false }]);
      if (text.includes('relowner = $1')) return rows([{ n: 0 }]);
      if (text.includes('AS extra_schemas'))
        return rows([{ relations: c.relations.length, extra_schemas: 0 }]);
      if (text.includes('FROM pg_stat_activity')) return rows([{ n: 0 }]);
      if (text.includes('AS db_temp'))
        return rows([
          {
            connect: c.connect,
            db_create: false,
            db_temp: false,
            public_usage: c.usage,
            public_create: false,
            other_schema_count: c.otherSchemaCount,
          },
        ]);
      if (text.includes('AS grant_option'))
        return rows(
          c.relations.map((r) => {
            const has = (p) => c.grants.has(`${r}:${p}`);
            return {
              schema: 'public',
              name: r,
              owner_oid: MIG.oid,
              select: has('SELECT'),
              insert: has('INSERT'),
              update: has('UPDATE'),
              delete: false,
              truncate: false,
              references: false,
              trigger: false,
              maintain: false,
              grant_option: false,
            };
          }),
        );
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text)) return rows([]);
      if (text === fixtureSql) {
        c.relations.push(...FIXTURE_RELATIONS);
        return rows([]);
      }
      if (text.startsWith('GRANT CONNECT')) {
        c.connect = true;
        return rows([]);
      }
      if (text.startsWith('GRANT USAGE')) {
        c.usage = true;
        return rows([]);
      }
      const m = /^GRANT ([A-Z, ]+) ON TABLE public\."([a-z_]+)" TO/.exec(text);
      if (m) {
        for (const p of m[1].split(', ')) c.grants.add(`${m[2]}:${p}`);
        return rows([]);
      }
      throw new Error(`unexpected sql: ${text.slice(0, 60)}`);
    },
  };
  return c;
}

function world(manifestOver = {}) {
  const root = tmp('se-cli-run-');
  const home = path.join(root, 'home');
  const checkout = path.join(root, 'checkout');
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(checkout);
  const pg = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: MIG.name,
    migrationRoleOid: MIG.oid,
    runtimeRole: RUNR.name,
    runtimeRoleOid: RUNR.oid,
    migrationUrlFile: path.join(root, 'mig.url'),
    runtimeUrlFile: path.join(root, 'run.url'),
  };
  fs.writeFileSync(
    pg.migrationUrlFile,
    'postgresql://mig_role:migpw@127.0.0.1:55432/offscreen_db_test\n',
    { mode: 0o600 },
  );
  fs.writeFileSync(
    pg.runtimeUrlFile,
    'postgresql://run_role:runpw@127.0.0.1:55432/offscreen_db_test\n',
    { mode: 0o600 },
  );
  const leasePath = path.join(
    home,
    '.offscreen',
    'qualification',
    'db-claims',
    `${pg.systemIdentifier}-${pg.databaseOid}`,
  );
  const manifest = {
    schema: 'story-execution-qualification.v1',
    sourceSha: SHA,
    runId: RUN,
    suite: 'sql',
    postgres: pg,
    temporal: null,
    authorization: {
      exclusiveDb: true,
      installSchemaAndGrants: true,
      nativeNamespaceAndOwnedRuns: false,
    },
    leasePath,
    journalPath: path.join(
      checkout,
      '.offscreen',
      'qualification',
      RUN,
      'journal.jsonl',
    ),
    ...manifestOver,
  };
  const manifestFile = path.join(root, 'manifest.json');
  fs.writeFileSync(manifestFile, JSON.stringify(manifest), { mode: 0o600 });
  return { root, home, checkout, manifest, manifestFile, leasePath };
}

function harness(w, over = {}) {
  const calls = [];
  const cat = catalog();
  const leaseExists = () => fs.existsSync(w.leasePath);
  const state = {
    suiteCtx: null,
    dbClosed: 0,
    compClosed: 0,
    aborted: 0,
    clientUrls: [],
    dbConfigs: [],
    scenarioIds: [],
    deadlines: [],
    armCalls: [],
    txStarted: 0,
  };
  state.rawDb = {
    transaction: async (policy, run) => {
      state.txStarted += 1;
      return run({});
    },
  };
  const controller = {
    assertConsumed: () => calls.push('consumed?'),
    abort: () => {
      state.aborted += 1;
    },
    drain: async () => {
      calls.push('drain');
    },
  };
  const adapters = {
    fs,
    home: w.home,
    checkout: w.checkout,
    env: { PATH: '/usr/bin' },
    now: Date.now,
    setTimer: () => 0,
    clearTimer: () => undefined,
    migrationsFolder: '/fixed/migrations',
    importModule: async (href) => {
      calls.push(`import:${href}`);
      return fakeSuite(async (ctx, id) => {
        calls.push(`suite-run:${id} lease=${leaseExists()}`);
        state.suiteCtx = ctx;
        ctx.check(`${id} ran`, true);
      });
    },
    verifySource: async () => {
      calls.push(`source lease=${leaseExists()}`);
      return { ...GOOD_SOURCE };
    },
    makeClient: async (role, opts) => {
      calls.push(`client:${role} lease=${leaseExists()}`);
      state.clientUrls.push(opts?.connectionString);
      if (state.onFirstClient && state.clientUrls.length === 1)
        state.onFirstClient();
      return cat.client;
    },
    preloadModules: async () => {
      calls.push('preload');
    },
    readRuntimeIdentity: async () => {
      calls.push('runtime-identity');
      return { ...RUNTIME_IDENTITY };
    },
    applyMigrations: async (config, folder) => {
      calls.push(`migrate:${folder}`);
      assert.equal(config.max, 1);
      for (const r of RUNTIME_RELATIONS)
        if (!FIXTURE_RELATIONS.includes(r)) cat.relations.push(r);
    },
    createDatabase: async (config, onError) => {
      calls.push('db');
      state.dbConfigs.push(config.connectionString);
      assert.equal(config.max, 4);
      assert.equal(config.managed.queueLimit, 8);
      state.onError = onError;
      return {
        close: async () => {
          state.dbClosed += 1;
          calls.push('db-close');
        },
      };
    },
    createFaultController: async (o) => {
      calls.push(`controller:${o.scenarioId}`);
      assert.equal(o.suite, 'sql');
      state.scenarioIds.push(o.scenarioId);
      state.deadlines.push(o.deadlineMs);
      // late-bound to the shared template so tests can override one method for every scenario
      return {
        assertConsumed: () => controller.assertConsumed(),
        abort: () => controller.abort(),
        drain: () => controller.drain(),
        arm: () => {
          state.armCalls.push(o.scenarioId);
          return { arrived: Promise.resolve(), release() {} };
        },
        currentScope: () => null,
        nextOrdinal: () => null,
        withScenarioOperation: (scope, fn) => fn(),
        beforeTx: async () => undefined,
        afterCommit: () => undefined,
        afterSceneInsert: () => undefined,
      };
    },
    composeFixture: async (i) => {
      calls.push('compose');
      assert.equal(i.namespaceAdmission, null);
      assert.equal(i.bundleReceipt, null);
      assert.equal(i.admission.manifest.suite, 'sql');
      calls.push(`compose-scenarioId:${i.scenarioId}`);
      return {
        controller: i.controller,
        journal: i.journal,
        database: wrapDatabase(state.rawDb, i.controller),
        relayOnce: null,
        close: async () => {
          state.compClosed += 1;
          calls.push('comp-close');
        },
      };
    },
    createScenarioContext: async (i) => {
      calls.push('ctx');
      return Object.freeze({
        ...i.composition,
        suite: i.suite,
        scenarioId: i.scenarioId,
        deadlineMs: i.deadlineMs,
        signal: i.signal,
        check: () => undefined,
        withOperation: (opId, method, fn) =>
          i.composition.controller.withScenarioOperation(
            { scenarioId: i.scenarioId, operationId: opId, method },
            fn,
          ),
      });
    },
    ...over,
  };
  return { adapters, calls, cat, state, controller };
}

const argvFor = (w) => goodArgs({ manifest: w.manifestFile });
const leasePhase = (w) =>
  JSON.parse(fs.readFileSync(path.join(w.leasePath, 'owner.json'), 'utf8'))
    .phase;

test('sql run: fixed dispatch, admission ordering, scenario execution, quiescent lease and receipt', async () => {
  const w = world();
  const h = harness(w);
  const receipt = await runCli(argvFor(w), h.adapters);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.suite, 'sql');
  assert.match(receipt.claims, /no native, no A-gate/);
  const perScenario = (id) => [
    `controller:${id}`,
    'ctx',
    `suite-run:${id} lease=true`,
    'consumed?', // cell.retire(): arms consumed before the next scenario may start
  ];
  // drains are incidental (every cell close and both bounded drains); the ordering of effects is the contract
  assert.deepEqual(
    h.calls.filter((c) => c !== 'drain'),
    [
      'source lease=false',
      `import:${SUITE_HREF}`,
      'preload',
      'client:migration lease=false', // read-only identity session, before the lease claim
      'client:migration lease=true', // installDatabase session after the lease
      'migrate:/fixed/migrations',
      'db',
      'runtime-identity',
      'compose',
      `compose-scenarioId:sql-${RUN}`,
      ...SQL_SCENARIO_PLAN.flatMap((p) => perScenario(p.id)),
      'comp-close',
      'db-close',
    ],
  );
  assert.ok(h.calls.filter((c) => c === 'drain').length >= 4);
  assert.deepEqual(
    h.state.scenarioIds,
    SQL_SCENARIO_PLAN.map((p) => p.id),
  );
  assert.equal(
    new Set(h.state.scenarioIds).size,
    4,
    'four distinct scenario scopes',
  );
  assert.equal(receipt.scenarios.length, 4);
  assert.deepEqual(
    receipt.scenarios.map((e) => [
      e.id,
      e.assertions[0],
      e.checks,
      e.completed,
    ]),
    [
      ['sql-schema-outbox', 'D6-A2', 1, true],
      ['sql-dispatch', 'D6-A3', 1, true],
      ['sql-custody', 'D6-A4', 1, true],
      ['sql-publication', 'D6-A5', 1, true],
    ],
  );
  assert.equal(receipt.checksExecuted, 4);
  assert.match(receipt.claims, /A1-A8 NOT RUN/);
  assert.equal(h.state.suiteCtx.relayOnce, null);
  assert.equal(h.cat.ended, 2);
  assert.equal(leasePhase(w), 'quiescent');
  assert.ok(fs.existsSync(w.manifest.journalPath));
  const journal = fs.readFileSync(w.manifest.journalPath, 'utf8');
  for (const kind of ['source-identity', 'db-migrate', 'db-grants', 'shutdown'])
    assert.match(journal, new RegExp(kind));
  assert.doesNotMatch(journal, /migpw|runpw|postgresql:/);
});

test('fixed dispatch: only the fixed table module is imported; the manifest path never selects code', async () => {
  const w = world();
  const h = harness(w);
  const evil = path.join(w.root, 'evil.mjs');
  fs.renameSync(w.manifestFile, evil + '.json');
  await runCli(goodArgs({ manifest: evil + '.json' }), h.adapters);
  const imports = h.calls.filter((c) => c.startsWith('import:'));
  assert.deepEqual(imports, [`import:${SUITE_HREF}`]);
  assert.equal(SUITE_MODULES.sql, './story-execution-fixture/sql-suite.mjs');
});

async function refusedBeforeEffects(w, h, argv, matcher) {
  await assert.rejects(() => runCli(argv, h.adapters), matcher);
  assert.equal(fs.existsSync(w.leasePath), false, 'no lease claimed');
  assert.equal(
    fs.existsSync(path.dirname(w.manifest.journalPath)),
    false,
    'no journal',
  );
  assert.ok(
    !h.calls.some((c) => c.startsWith('client:')),
    'no database client',
  );
  assert.ok(
    !h.calls.some(
      (c) => c === 'db' || c === 'compose' || c.startsWith('suite-run'),
    ),
  );
}

test('refusals before any effect: native suite against a SQL manifest, mismatches, protection, env and source identity', async () => {
  for (const suite of ['transport', 'recovery', 'joint']) {
    const w = world();
    const h = harness(w);
    await refusedBeforeEffects(
      w,
      h,
      goodArgs({ suite, manifest: w.manifestFile }),
      /manifest-suite-mismatch/,
    );
    assert.deepEqual(h.calls, [], 'not even the suite module is imported');
  }
  {
    const w = world();
    await refusedBeforeEffects(
      w,
      harness(w),
      goodArgs({
        run: '33333333-3333-4333-8333-333333333333',
        manifest: w.manifestFile,
      }),
      /manifest-run-id-mismatch/,
    );
  }
  {
    const w = world();
    await refusedBeforeEffects(
      w,
      harness(w),
      goodArgs({ sha: 'c'.repeat(40), manifest: w.manifestFile }),
      /manifest-source-sha-mismatch/,
    );
  }
  {
    const w = world({ suite: 'transport' });
    await refusedBeforeEffects(
      w,
      harness(w),
      argvFor(w),
      /manifest-suite-mismatch/,
    );
  }
  {
    const w = world();
    fs.chmodSync(w.manifestFile, 0o644);
    await refusedBeforeEffects(w, harness(w), argvFor(w), /manifest-mode/);
  }
  {
    const w = world();
    const link = path.join(w.root, 'link.json');
    fs.symlinkSync(w.manifestFile, link);
    await refusedBeforeEffects(
      w,
      harness(w),
      goodArgs({ manifest: link }),
      /manifest-not-regular/,
    );
  }
  {
    const w = world();
    fs.writeFileSync(w.manifestFile, '{not json', { mode: 0o600 });
    await refusedBeforeEffects(w, harness(w), argvFor(w), /manifest-malformed/);
  }
  {
    const w = world({
      authorization: {
        exclusiveDb: true,
        installSchemaAndGrants: true,
        nativeNamespaceAndOwnedRuns: true,
      },
    });
    await refusedBeforeEffects(
      w,
      harness(w),
      argvFor(w),
      /authorization-native/,
    );
  }
  {
    const w = world();
    await refusedBeforeEffects(
      w,
      harness(w, { env: { PATH: '/x', ANTHROPIC_API_KEY: 'k' } }),
      argvFor(w),
      /env-forbidden/,
    );
    await refusedBeforeEffects(
      w,
      harness(w, { env: { DATABASE_URL: 'x' } }),
      argvFor(w),
      /env-forbidden/,
    );
  }
  {
    const w = world();
    const h = harness(w, {
      verifySource: async () => ({
        head: 'd'.repeat(40),
        clean: true,
        installFrozen: true,
        node: 'n',
        pg: 'p',
      }),
    });
    await refusedBeforeEffects(w, h, argvFor(w), /source-identity/);
  }
  {
    const w = world();
    // a no-op adapter that proves nothing must not satisfy the source gate
    const h = harness(w, { verifySource: async () => ({}) });
    await refusedBeforeEffects(w, h, argvFor(w), /source-identity/);
  }
  {
    const w = world();
    const h = harness(w, { importModule: async () => ({}) });
    await refusedBeforeEffects(w, h, argvFor(w), /suite-run-missing/);
  }
});

test('database identity mismatch refuses before the lease and before any mutation', async () => {
  const w = world();
  const h = harness(w);
  const bad = h.adapters.makeClient;
  h.adapters.makeClient = async (role) => {
    const c = await bad(role);
    return {
      end: c.end,
      query: async (t, p) => {
        const r = await c.query(t, p);
        if (t.startsWith('SELECT (SELECT system_identifier'))
          return { rows: [{ ...r.rows[0], systemIdentifier: '1' }] };
        return r;
      },
    };
  };
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /db-identity-mismatch/,
  );
  assert.equal(fs.existsSync(w.leasePath), false);
  assert.ok(!h.calls.includes('db'));
  assert.ok(!h.calls.some((c) => c.startsWith('migrate')));
});

test('scenario failure propagates after full cleanup; lease reflects actual settlement', async () => {
  const w = world();
  const h = harness(w);
  h.adapters.importModule = async () =>
    fakeSuite(async () => {
      throw new Error('scenario check failed: boom');
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario check failed: boom/,
  );
  assert.equal(h.state.compClosed, 1);
  assert.equal(h.state.dbClosed, 1);
  assert.equal(h.state.aborted > 0, true);
  assert.equal(
    leasePhase(w),
    'quiescent',
    'local resources settled even though the run failed',
  );
});

test('unconsumed arms fail the run (assertConsumed) and still clean up', async () => {
  const w = world();
  const h = harness(w);
  h.controller.assertConsumed = () => {
    throw new Error('armed fault never consumed');
  };
  await assert.rejects(() => runCli(argvFor(w), h.adapters), /never consumed/);
  assert.equal(h.state.dbClosed, 1);
});

test('failed local close is unresolved: lease tombstone and nonzero outcome', async () => {
  const w = world();
  const h = harness(w);
  const create = h.adapters.createDatabase;
  h.adapters.createDatabase = async (...a) => {
    const db = await create(...a);
    return {
      close: async () => {
        await db.close();
        throw new Error('pool end failed');
      },
    };
  };
  await assert.rejects(() => runCli(argvFor(w), h.adapters), /unresolved/);
  assert.equal(leasePhase(w), 'unresolved');
});

test('setup failure after the lease: borrowers closed, tombstone written, no scenario', async () => {
  const w = world();
  const h = harness(w, {
    applyMigrations: async () => {
      throw new Error('migration exploded');
    },
  });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /migration exploded/,
  );
  assert.equal(leasePhase(w), 'unresolved');
  assert.ok(!h.calls.some((c) => c.startsWith('suite-run') || c === 'db'));
  // a fresh run can never reuse this physical identity
  await assert.rejects(
    () => runCli(argvFor(w), harness(w).adapters),
    /lease-exists/,
  );
});

const journalRecords = (w) =>
  fs
    .readFileSync(w.manifest.journalPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));

test('D6-PGFIX preflight refusal is durable: no migration, DDL, grants, pool or scenario; unresolved tombstone kept', async () => {
  for (const [value, code] of [
    ['{}', 'db-privilege-unreadable'], // the former name[] string observed live
    [null, 'db-privilege-unreadable'],
    [2, 'db-runtime-excess-privilege'],
  ]) {
    const w = world();
    const h = harness(w);
    h.cat.otherSchemaCount = value;
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      new RegExp(code),
    );
    const records = journalRecords(w);
    const kinds = records.map((r) => r.kind);
    assert.ok(kinds.includes('intent.db-preflight'));
    const outcome = records.find((r) => r.kind === 'outcome.db-preflight');
    assert.deepEqual(outcome.fields, {
      intent: records.find((r) => r.kind === 'intent.db-preflight').seq,
      ok: false,
      reason: code,
    });
    for (const never of [
      'db-migrate',
      'db-fixture-ddl',
      'db-grants',
      'db-verify',
      'runtime-identity',
      'scenario',
    ])
      assert.ok(!kinds.some((k) => k.includes(never)), never);
    const down = shutdownRecord(w);
    assert.equal(down.fields.quiescent, false);
    assert.ok(down.fields.unresolved >= 1);
    assert.equal(leasePhase(w), 'unresolved');
    assert.ok(
      !h.calls.some(
        (c) =>
          c.startsWith('migrate') ||
          c === 'db' ||
          c.startsWith('suite-run') ||
          c === 'compose',
      ),
    );
    assert.equal(h.cat.grants.size, 0);
    assert.equal(h.cat.relations.length, 0);
    assert.equal(h.cat.ended, 2, 'migration sessions closed');
    await assert.rejects(
      () => runCli(argvFor(w), harness(w).adapters),
      /lease-exists/,
    );
  }
});

test('D6-PGFIX an unwritable journal at setup failure still settles owned resources and marks the lease unresolved', async () => {
  const w = world();
  const h = harness(w);
  h.cat.otherSchemaCount = '{}';
  // The journal fd is closed underneath the runner when the preflight reads the catalog: every later append
  // (preflight outcome, shutdown) fails and latches, as a full disk would.
  const query = h.cat.client.query;
  let broken = false;
  h.cat.client.query = async (text, ...rest) => {
    if (!broken && text.includes('AS extra_schemas')) {
      broken = true;
      for (const name of fs.readdirSync('/proc/self/fd')) {
        try {
          if (
            fs.readlinkSync(`/proc/self/fd/${name}`) === w.manifest.journalPath
          )
            fs.closeSync(Number(name));
        } catch {
          /* fd already gone */
        }
      }
    }
    return query(text, ...rest);
  };
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    // a real unwritable journal never makes close() throw; with the fd closed underneath, close() reports EBADF
    /db-privilege-unreadable|EBADF/,
  );
  assert.ok(broken);
  assert.equal(leasePhase(w), 'unresolved');
  assert.equal(h.cat.ended, 2);
  const kinds = journalRecords(w).map((r) => r.kind);
  assert.ok(!kinds.includes('outcome.db-preflight'));
  assert.ok(!kinds.includes('outcome.shutdown'));
});

test('background database error after the run fails it', async () => {
  const w = world();
  const h = harness(w);
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx) => {
      ctx.check('ran', true);
      h.state.onError(new Error('idle client error'));
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /background database error/,
  );
});

test('runCli without adapters or with a no-op adapter set never reports success', async () => {
  await assert.rejects(() => runCli(goodArgs(), undefined), TypeError);
  await assert.rejects(() => runCli(goodArgs(), {}), Error);
});

test('readProtectedManifest wrong owner is refused', () => {
  const w = world();
  assert.throws(
    () => readProtectedManifest({ fs, file: w.manifestFile, uid: UID + 1 }),
    /manifest-owner/,
  );
});

// ---------- H02: actual scenario settlement ----------

const shutdownRecord = (w) =>
  fs
    .readFileSync(w.manifest.journalPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
    .find((r) => r.kind === 'outcome.shutdown');

test('H02 nonsettling scenario: timeout latches, signals, is never reported as settlement', async () => {
  const w = world();
  const h = harness(w, fireAll);
  h.adapters.importModule = async () =>
    fakeSuite((ctx) => {
      h.state.suiteCtx = ctx;
      return new Promise(() => undefined); // ignores cancellation, never settles
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario deadline/,
  );
  assert.equal(h.state.suiteCtx.signal.aborted, true, 'cancellation signalled');
  assert.ok(h.state.aborted > 0, 'fault barriers released / admission latched');
  // N04 T00: a scenario that never ACTUALLY settled is still a borrower: nothing is closed underneath it.
  assert.equal(h.state.compClosed, 0, 'not closed under an unsettled scenario');
  assert.equal(h.state.dbClosed, 0);
  assert.equal(shutdownRecord(w).fields.quiescent, false);
  assert.ok(shutdownRecord(w).fields.unresolved >= 1);
  assert.equal(leasePhase(w), 'unresolved');
});

test('H02 cooperative abort: actual settlement within the bound is quiescent; run still fails nonzero', async () => {
  const w = world();
  const h = harness(w, fireAll);
  h.adapters.importModule = async () =>
    fakeSuite(
      (ctx) =>
        new Promise((_, reject) =>
          ctx.signal.addEventListener('abort', () =>
            reject(new Error('cancelled cooperatively')),
          ),
        ),
    );
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario deadline/,
  );
  assert.equal(shutdownRecord(w).fields.quiescent, true);
  assert.equal(leasePhase(w), 'quiescent');
  assert.equal(h.state.dbClosed, 1);
});

test('H02 each cleanup action is attempted independently; scenario failure outranks cleanup failure', async () => {
  const w = world();
  const h = harness(w);
  h.controller.drain = async () => {
    throw new Error('drain broke');
  };
  const compose = h.adapters.composeFixture;
  h.adapters.composeFixture = async (i) => ({
    ...(await compose(i)),
    close: async () => {
      throw new Error('composition close broke');
    },
  });
  h.adapters.importModule = async () =>
    fakeSuite(async () => {
      throw new Error('scenario check failed: original');
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario check failed: original/,
  );
  // The failed drain is not settlement: close is deferred, then performed exactly once when the actual drain ended.
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.state.dbClosed, 1, 'late exactly-once database close');
  assert.equal(shutdownRecord(w).fields.quiescent, false);
  assert.equal(leasePhase(w), 'unresolved');
});

test('H02 a hung borrower drain or pool close is unresolved even after a passing scenario', async () => {
  for (const hang of ['drain', 'db']) {
    const w = world();
    const h = harness(w, fireAll);
    if (hang === 'drain')
      h.controller.drain = () => new Promise(() => undefined);
    else {
      const create = h.adapters.createDatabase;
      h.adapters.createDatabase = async (...a) => {
        await create(...a);
        return { close: () => new Promise(() => undefined) };
      };
    }
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /unresolved|did not close/,
    );
    assert.equal(leasePhase(w), 'unresolved', hang);
    assert.equal(shutdownRecord(w).fields.quiescent, false, hang);
    if (hang === 'drain') {
      assert.equal(h.state.compClosed, 0, 'never closed under a hung borrower');
      assert.equal(h.state.dbClosed, 0);
    }
  }
});

// ---------- H03: credential identity custody ----------

test('H03 credential files are read once: later path changes never reach identity, migration, setup or the pool', async () => {
  const w = world();
  const h = harness(w);
  h.state.onFirstClient = () => {
    // after capture and admission validation, the paths are rewritten and one is replaced by a symlink
    fs.writeFileSync(
      w.manifest.postgres.runtimeUrlFile,
      'postgresql://run_role:CHANGED@127.0.0.1:55432/offscreen_db_test\n',
    );
    fs.rmSync(w.manifest.postgres.migrationUrlFile);
    fs.symlinkSync(
      w.manifest.postgres.runtimeUrlFile,
      w.manifest.postgres.migrationUrlFile,
    );
  };
  await runCli(argvFor(w), h.adapters);
  assert.deepEqual(h.state.clientUrls, [MIG_URL, MIG_URL]);
  assert.deepEqual(h.state.dbConfigs, [RUN_URL]);
  const journal = fs.readFileSync(w.manifest.journalPath, 'utf8');
  assert.doesNotMatch(journal, /migpw|runpw|CHANGED|postgresql:/);
});

test('H03 unsafe or wrong credential files refuse before any effect', async () => {
  {
    const w = world();
    fs.chmodSync(w.manifest.postgres.runtimeUrlFile, 0o644);
    await refusedBeforeEffects(w, harness(w), argvFor(w), /url-file-mode/);
  }
  {
    const w = world();
    const real = w.manifest.postgres.migrationUrlFile;
    fs.renameSync(real, `${real}.orig`);
    fs.symlinkSync(`${real}.orig`, real);
    await refusedBeforeEffects(
      w,
      harness(w),
      argvFor(w),
      /url-file-not-regular/,
    );
  }
  {
    const w = world();
    fs.writeFileSync(
      w.manifest.postgres.runtimeUrlFile,
      'postgresql://mig_role:x@127.0.0.1:55432/offscreen_db_test\n',
    );
    await refusedBeforeEffects(w, harness(w), argvFor(w), /url-role/);
  }
});

test('H03 snapshot fs serves captured bytes and refuses every other way to reopen a credential path', () => {
  const w = world();
  const snap = createCredentialSnapshot({
    fs,
    postgres: w.manifest.postgres,
    uid: UID,
  });
  const file = w.manifest.postgres.runtimeUrlFile;
  fs.writeFileSync(
    file,
    'postgresql://run_role:other@127.0.0.1:55432/offscreen_db_test\n',
  );
  assert.equal(snap.connectionString('runtime'), RUN_URL);
  assert.equal(snap.fs.readFileSync(file, 'utf8').trim(), RUN_URL);
  assert.equal(snap.fs.lstatSync(file).isFile(), true);
  assert.equal(snap.fs.lstatSync(file).mode & 0o777, 0o600);
  assert.throws(() => snap.fs.openSync(file, 'r'), /credential-path-reopened/);
  assert.throws(() => snap.connectionString('other'), /credential-role/);
  // unrelated paths are untouched
  assert.equal(snap.fs.readFileSync(w.manifestFile, 'utf8').length > 0, true);
});

test('H03 runtime identity: crossed role/database/instance or unavailable identity stops before any scenario work', async () => {
  const crossed = {
    'wrong role': { user: 'mig_role', runtimeRoleOid: 16402 },
    'wrong database oid': { databaseOid: 99999 },
    'wrong database': { database: 'postgres' },
    'wrong port': { port: 5433 },
    'wrong host': { host: '10.0.0.5' },
    'wrong server version': { serverVersion: 170000 },
    'different instance': { postmasterStart: '1.5' },
  };
  for (const [name, over] of Object.entries(crossed)) {
    const w = world();
    const h = harness(w, {
      readRuntimeIdentity: async () => ({ ...RUNTIME_IDENTITY, ...over }),
    });
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /runtime-identity-mismatch/,
      name,
    );
    assert.equal(h.state.dbClosed, 1, name);
    assert.equal(leasePhase(w), 'unresolved', name);
    assert.ok(
      !h.calls.some((c) => c.startsWith('suite-run') || c === 'compose'),
      name,
    );
  }
  for (const probe of [
    async () => {
      throw new Error(
        'permission denied for function pg_postmaster_start_time',
      );
    },
    async () => undefined,
    async () => null,
  ]) {
    const w = world();
    const h = harness(w, { readRuntimeIdentity: probe });
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /runtime-identity-unavailable/,
    );
    assert.equal(h.state.dbClosed, 1);
    assert.equal(leasePhase(w), 'unresolved');
    assert.ok(!h.calls.includes('compose'));
  }
});

// ---------- H05 / residual adjustments ----------

test('preload runs after the source gate and fixed import, before any effect; its failure leaves no trace', async () => {
  const w = world();
  const h = harness(w, {
    preloadModules: async () => {
      throw new Error('module graph exploded');
    },
  });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /module graph exploded/,
  );
  assert.equal(fs.existsSync(w.leasePath), false);
  assert.ok(!h.calls.some((c) => c.startsWith('client:')));
});

test('H02 one cleanup window: the first bounded drain opens it and shutdown only consumes what is left', async () => {
  const w = world();
  let clock = 1_000_000;
  const waits = [];
  const h = harness(w, {
    now: () => clock,
    setTimer: (fn, ms) => {
      waits.push(ms);
      return 0;
    },
    clearTimer: () => undefined,
  });
  h.controller.drain = async () => {
    clock += 50_000; // the drain run by runAuthorized on the ordinary path consumes 50s of the window
  };
  await runCli(argvFor(w), h.adapters);
  const cleanup = waits.filter((ms) => ms <= 60_000);
  assert.ok(
    cleanup.length >= 4,
    'drain, drain, composition, database were all bounded',
  );
  assert.equal(cleanup[0], 60_000, 'window opened by the first drain');
  assert.ok(
    cleanup.slice(1).every((ms) => ms <= 10_000),
    `no second 60s window: ${cleanup.join(',')}`,
  );
});

test('H02 the same single window applies when the scenario fails', async () => {
  const w = world();
  let clock = 5_000_000;
  const waits = [];
  const h = harness(w, {
    now: () => clock,
    setTimer: (fn, ms) => {
      waits.push(ms);
      return 0;
    },
    clearTimer: () => undefined,
  });
  h.controller.drain = async () => {
    clock += 59_000;
  };
  h.adapters.importModule = async () =>
    fakeSuite(async () => {
      throw new Error('scenario check failed: x');
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario check failed: x/,
  );
  const cleanup = waits.filter((ms) => ms <= 60_000);
  assert.ok(
    cleanup.slice(1).every((ms) => ms <= 1_000),
    cleanup.join(','),
  );
});

function fakeIo({ failWrite = false } = {}) {
  const io = { out: '', err: '', exitCode: undefined };
  io.stdout = {
    write: (t) => {
      io.out += t;
    },
  };
  io.stderr = {
    write: (t) => {
      if (failWrite) throw new Error('stderr gone');
      io.err += t;
    },
  };
  return io;
}

test('startDirect: completion, failure and bootstrap failure each set an explicit exit status and a forced exit', async () => {
  const run = async (adapterFactory, argv, io = fakeIo()) => {
    const exits = [];
    const timers = [];
    const code = await startDirect({
      argv,
      adapterFactory,
      io,
      exit: (c) => exits.push(c),
      setTimer: (fn, ms) => {
        timers.push(ms);
        fn();
        return { unref: () => undefined };
      },
    });
    return { code, io, exits, timers };
  };
  // refusal before adapters: nonzero, adapters never built
  let built = 0;
  const bad = await run(async () => {
    built += 1;
    return {};
  }, []);
  assert.equal(bad.code, 1);
  assert.equal(bad.io.exitCode, 1);
  assert.equal(built, 0);
  assert.deepEqual(bad.exits, [1]);
  assert.equal(bad.timers[0], 5000);
  assert.match(bad.io.err, /FAILED/);
  assert.equal(bad.io.out, '');
  // adapter factory throws: nonzero, redacted
  const boom = await run(async () => {
    throw new Error('postgresql://u:secret@h/db broke');
  }, goodArgs());
  assert.equal(boom.code, 1);
  assert.doesNotMatch(boom.io.err, /secret/);
  // even a dead stderr cannot turn a failure into success
  const dead = await run(
    async () => {
      throw new Error('x');
    },
    goodArgs(),
    fakeIo({ failWrite: true }),
  );
  assert.equal(dead.code, 1);
  assert.equal(dead.io.exitCode, 1);
  assert.deepEqual(dead.exits, [1]);
});

// ---------- M01/M02: bounded scenario lifecycle and discriminating evidence ----------

const MIN = 60_000;
const POLICY = { name: 'test-policy' };
const manualTimers = () => {
  const live = new Map();
  let next = 1;
  return {
    live,
    setTimer: (fn, ms) => {
      live.set(next, { fn, ms });
      return next++;
    },
    clearTimer: (h) => live.delete(h),
    fireWhere: (pred) => {
      for (const [h, t] of [...live])
        if (pred(t.ms)) {
          live.delete(h);
          t.fn();
        }
    },
  };
};
const journalRows = (w) =>
  fs
    .readFileSync(w.manifest.journalPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));

test('M01 four scenarios: distinct scopes, ONE composition and ONE pool, each with its own controller and deadline', async () => {
  const w = world();
  const h = harness(w);
  const seen = [];
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx, id) => {
      seen.push({
        id,
        scenarioId: ctx.scenarioId,
        database: ctx.database,
        signal: ctx.signal,
        deadline: ctx.deadlineMs,
      });
      ctx.check('ran', true);
    });
  await runCli(argvFor(w), h.adapters);
  assert.deepEqual(
    seen.map((x) => x.scenarioId),
    SQL_SCENARIO_PLAN.map((p) => p.id),
  );
  assert.equal(
    new Set(seen.map((x) => x.signal)).size,
    4,
    'own AbortController each',
  );
  assert.equal(
    new Set(seen.map((x) => x.database)).size,
    1,
    'one wrapped database/pool',
  );
  assert.equal(h.calls.filter((c) => c === 'compose').length, 1);
  assert.equal(h.calls.filter((c) => c === 'db').length, 1);
  assert.equal(h.state.scenarioIds.length, 4);
  assert.equal(new Set(h.state.deadlines).size >= 1, true);
});

test('M01 the suite budget is never renewed: scenario deadlines are clipped to what is left, and an exhausted budget admits nothing', async () => {
  // 11 + 11 + 5 minutes used (each strictly inside its deadline): the fourth is clipped to the 3 minutes left
  {
    const w = world();
    let clock = 10_000_000;
    const h = harness(w, { now: () => clock });
    const starts = [];
    h.adapters.importModule = async () =>
      fakeSuite(async (ctx, id) => {
        starts.push([id, clock, ctx.deadlineMs]);
        ctx.check('ran', true);
        clock +=
          {
            'sql-schema-outbox': 11,
            'sql-dispatch': 11,
            'sql-custody': 5,
            'sql-publication': 0,
          }[id] * MIN;
      });
    await runCli(argvFor(w), h.adapters);
    assert.deepEqual(
      starts.map(([, t, d]) => (d - t) / MIN),
      [12, 12, 8, 3],
      'min(12 min, remaining suite budget)',
    );
  }
  // 11 + 11 + 5 minutes used, then the asynchronous admission of scenario four itself eats the last 3 minutes:
  // it is refused at admission and never runs (a scenario that ends exactly at its clipped deadline has failed)
  {
    const w = world();
    let clock = 20_000_000;
    const h = harness(w, { now: () => clock });
    const mk = h.adapters.createFaultController;
    h.adapters.createFaultController = async (o) => {
      if (o.scenarioId === 'sql-publication') clock += 190_000;
      return mk(o);
    };
    h.adapters.importModule = async () =>
      fakeSuite(async (ctx, id) => {
        ctx.check('ran', true);
        clock +=
          {
            'sql-schema-outbox': 11,
            'sql-dispatch': 11,
            'sql-custody': 5,
            'sql-publication': 0,
          }[id] * MIN;
      });
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /scenario deadline/,
    );
    assert.ok(
      !h.calls.some((c) => c === 'suite-run:sql-publication lease=true'),
      'scenario four never ran',
    );
    assert.equal(
      leasePhase(w),
      'quiescent',
      'three scenarios settled; the run still failed',
    );
  }
  // a scenario that consumes exactly its whole clipped budget has failed, not completed
  {
    const w = world();
    let clock = 25_000_000;
    const h = harness(w, { now: () => clock });
    h.adapters.importModule = async () =>
      fakeSuite(async (ctx, id) => {
        ctx.check('ran', true);
        clock +=
          { 'sql-schema-outbox': 11, 'sql-dispatch': 11, 'sql-custody': 8 }[
            id
          ] * MIN;
      });
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /scenario deadline/,
    );
    assert.deepEqual(h.state.scenarioIds, [
      'sql-schema-outbox',
      'sql-dispatch',
      'sql-custody',
    ]);
  }
});

test('M01 a first scenario that overruns 12 minutes can only fail; nothing later starts and the budget is not renewed', async () => {
  const w = world();
  let clock = 30_000_000;
  const t = manualTimers();
  const h = harness(w, {
    now: () => clock,
    setTimer: t.setTimer,
    clearTimer: t.clearTimer,
  });
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx) => {
      ctx.check('started', true);
      await new Promise(() => undefined); // overruns
    });
  const done = runCli(argvFor(w), h.adapters);
  done.catch(() => undefined);
  for (let i = 0; i < 200 && !t.live.size; i += 1)
    await new Promise((r) => setImmediate(r));
  clock += 12 * MIN;
  t.fireWhere((ms) => ms === 12 * MIN); // the scenario deadline, exactly the 12 minute ceiling
  await new Promise((r) => setImmediate(r));
  t.fireWhere(() => true); // cleanup bounds: the scenario never settles
  await assert.rejects(done, /scenario deadline/);
  assert.deepEqual(
    h.state.scenarioIds,
    ['sql-schema-outbox'],
    'no later scenario started',
  );
  assert.equal(leasePhase(w), 'unresolved');
  const first = journalRows(w).find((r) => r.kind === 'outcome.scenario');
  assert.equal(first.fields.completed, false);
  assert.equal(first.fields.reason, 'deadline');
});

test('M01 a stale continuation of a finished scenario cannot borrow the next controller or start a transaction', async () => {
  const w = world();
  const h = harness(w);
  const state = { gate: null, stale: null, tx0: 0 };
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx, id) => {
      if (id === 'sql-schema-outbox') {
        const gate = new Promise((resolve) => {
          state.gate = resolve;
        });
        state.stale = (async () => {
          await gate;
          const outcomes = [];
          for (const attempt of [
            () => ctx.database.transaction(POLICY, async () => 'ran'),
            () => ctx.controller.arm({ edge: 'before-tx' }),
            () => ctx.withOperation('op', 'm', async () => 'ran'),
          ])
            try {
              await attempt();
              outcomes.push('ran');
            } catch (e) {
              outcomes.push(e.code ?? e.message);
            }
          return outcomes;
        })();
      }
      if (id === 'sql-dispatch') {
        state.tx0 = h.state.txStarted;
        state.gate();
        state.outcomes = await state.stale;
        ctx.check(
          'stale transaction refused',
          /cell-closed/.test(state.outcomes[0]),
        );
        ctx.check(
          'stale controller use refused',
          /cell-closed/.test(state.outcomes[1]),
        );
        ctx.check(
          'stale operation refused',
          /cell-closed/.test(state.outcomes[2]),
        );
        ctx.check('no transaction began', h.state.txStarted === state.tx0);
        ctx.check(
          'next controller untouched',
          !h.state.armCalls.includes('sql-dispatch'),
        );
      }
      ctx.check('ran', true);
    });
  await runCli(argvFor(w), h.adapters);
  assert.deepEqual(
    state.outcomes.map((o) => o.split(':').pop()),
    ['cell-closed', 'cell-closed', 'cell-closed'],
  );
  assert.deepEqual(h.state.armCalls, []);
});

test('M01 a rejected parallel operation with a pending sibling can never produce quiescence', async () => {
  const w = world();
  const h = harness(w, fireAll);
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx) => {
      ctx.check('ran', true);
      await Promise.all([
        ctx.database.transaction(POLICY, async () => {
          throw new Error('scenario check failed: sibling one rejected');
        }),
        ctx.database.transaction(POLICY, () => new Promise(() => undefined)),
      ]);
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /sibling one rejected/,
  );
  assert.equal(shutdownRecord(w).fields.quiescent, false);
  assert.equal(leasePhase(w), 'unresolved');
  assert.deepEqual(h.state.scenarioIds, ['sql-schema-outbox']);
});

test('M01 a failed scenario stops the suite: no later scenario starts or is journaled', async () => {
  const w = world();
  const h = harness(w);
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx, id) => {
      ctx.check('ran', true);
      if (id === 'sql-dispatch') ctx.check('dispatch invariant', false);
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /scenario check failed: dispatch invariant/,
  );
  assert.deepEqual(h.state.scenarioIds, ['sql-schema-outbox', 'sql-dispatch']);
  const rows = journalRows(w);
  assert.ok(!rows.some((r) => r.fields?.scenarioId === 'sql-custody'));
  const failed = rows.find(
    (r) =>
      r.kind === 'outcome.scenario' && r.fields.scenarioId === 'sql-dispatch',
  );
  assert.deepEqual(
    [failed.fields.completed, failed.fields.checks, failed.fields.failed],
    [false, 2, 1],
  );
});

test('M02 the receipt and journal carry ACTUAL executed checks, never expected counts', async () => {
  const w = world();
  const h = harness(w);
  const counts = {
    'sql-schema-outbox': 3,
    'sql-dispatch': 5,
    'sql-custody': 2,
    'sql-publication': 7,
  };
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx, id) => {
      for (let i = 0; i < counts[id]; i += 1)
        ctx.check(`${id} case #${i} {raw: "v"}`, true);
    });
  const receipt = await runCli(argvFor(w), h.adapters);
  assert.deepEqual(
    receipt.scenarios.map((e) => e.checks),
    [3, 5, 2, 7],
  );
  assert.equal(receipt.checksExecuted, 17);
  assert.deepEqual(
    receipt.scenarios.map((e) => e.assertions[0]),
    ['D6-A2', 'D6-A3', 'D6-A4', 'D6-A5'],
  );
  assert.ok(
    receipt.scenarios.every(
      (e) => e.completed && e.failed === 0 && Number.isFinite(e.elapsedMs),
    ),
  );
  assert.match(receipt.claims, /no A-gate is complete/);
  const rows = journalRows(w);
  assert.equal(
    rows.filter((r) => r.kind === 'outcome.check' && r.fields.ok === true)
      .length,
    17,
  );
  assert.deepEqual(
    rows
      .filter((r) => r.kind === 'intent.scenario')
      .map((r) => [r.fields.scenarioId, r.fields.ordinal, r.fields.gates[0]]),
    [
      ['sql-schema-outbox', 1, 'D6-A2'],
      ['sql-dispatch', 2, 'D6-A3'],
      ['sql-custody', 3, 'D6-A4'],
      ['sql-publication', 4, 'D6-A5'],
    ],
  );
  assert.deepEqual(
    rows
      .filter((r) => r.kind === 'outcome.scenario')
      .map((r) => [r.fields.scenarioId, r.fields.completed, r.fields.checks]),
    [
      ['sql-schema-outbox', true, 3],
      ['sql-dispatch', true, 5],
      ['sql-custody', true, 2],
      ['sql-publication', true, 7],
    ],
  );
  const labels = rows
    .filter((r) => r.kind === 'outcome.check')
    .map((r) => r.fields.label);
  assert.ok(
    labels.some((l) => l.includes('?raw: ?v??') || l.includes('?raw')),
    'unsafe characters are replaced',
  );
  assert.ok(
    labels.every((l) => /^[A-Za-z0-9 .:_/()=<>+?-]{0,120}$/.test(l)),
    'bounded sanitized labels',
  );
  assert.doesNotMatch(JSON.stringify(rows), /migpw|runpw|postgresql:/);
});

test('M02 a no-op scenario, a missing scenario or a reordered plan can never succeed', async () => {
  {
    const w = world();
    const h = harness(w);
    h.adapters.importModule = async () => fakeSuite(async () => undefined); // executes zero assertions
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /executed no passing assertions/,
    );
    assert.deepEqual(h.state.scenarioIds, ['sql-schema-outbox']);
  }
  const mutate = (edit) => async () => {
    const m = fakeSuite(async (ctx) => ctx.check('ran', true));
    edit(m.SQL_SCENARIOS);
    return m;
  };
  for (const edit of Object.values({
    omitted: (a) => a.pop(),
    reordered: (a) => a.reverse(),
    'wrong gate': (a) => {
      a[1].scenarioMetadata = {
        ...a[1].scenarioMetadata,
        assertions: ['D6-A9'],
      };
    },
    'wrong id': (a) => {
      a[2].SCENARIO_ID = 'sql-other';
    },
    'not a function': (a) => {
      a[3].run = null;
    },
  })) {
    const w = world();
    const h = harness(w, { importModule: mutate(edit) });
    await refusedBeforeEffects(w, h, argvFor(w), /suite-plan-mismatch/);
  }
});

test('M02 a journal write failure fails the run and no later scenario starts', async () => {
  const w = world();
  const h = harness(w);
  h.adapters.importModule = async () =>
    fakeSuite(async (ctx, id) => {
      ctx.check('ran', true);
      if (id === 'sql-dispatch') {
        try {
          ctx.journal.intent('kind-ok', { x: 'y'.repeat(600) }); // unsafe value latches the journal
        } catch {
          /* the scenario swallowing it must not matter */
        }
      }
    });
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /journal latched|journal/,
  );
  assert.ok(!h.state.scenarioIds.includes('sql-custody'));
  assert.equal(
    leasePhase(w),
    'unresolved',
    'a latched journal cannot attest quiescence',
  );
});

test('M01 setup past the suite budget authorizes no later setup mutation', async () => {
  // clock jump: the budget is gone after the migration, so neither fixture DDL nor grants ever run
  {
    const w = world();
    let clock = 40_000_000;
    const h = harness(w, { now: () => clock });
    h.adapters.applyMigrations = async () => {
      for (const r of RUNTIME_RELATIONS)
        if (!FIXTURE_RELATIONS.includes(r)) h.cat.relations.push(r);
      clock += 31 * MIN;
    };
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /suite-budget-exhausted/,
    );
    assert.ok(!h.cat.queries.some((q) => q.startsWith('GRANT')), 'no grants');
    assert.equal(
      h.cat.relations.filter((r) => r.startsWith('fixture_')).length,
      0,
      'no fixture DDL',
    );
    assert.equal(leasePhase(w), 'unresolved');
    assert.ok(!h.calls.includes('db'));
  }
  // a migration that outlives the budget: refused immediately, tracked as outstanding, and its late finish starts nothing
  {
    const w = world();
    const t = manualTimers();
    let release;
    const h = harness(w, { setTimer: t.setTimer, clearTimer: t.clearTimer });
    h.adapters.applyMigrations = () =>
      new Promise((resolve) => {
        release = () => {
          for (const r of RUNTIME_RELATIONS)
            if (!FIXTURE_RELATIONS.includes(r)) h.cat.relations.push(r);
          resolve();
        };
      });
    const done = runCli(argvFor(w), h.adapters);
    done.catch(() => undefined);
    for (let i = 0; i < 200 && !release; i += 1)
      await new Promise((r) => setImmediate(r));
    t.fireWhere((ms) => ms > 20 * MIN); // the setup budget expires while the migration is still running
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
    t.fireWhere(() => true); // cleanup bound: the setup never settled
    await assert.rejects(done, /suite-budget-exhausted/);
    assert.equal(
      leasePhase(w),
      'unresolved',
      'late setup work is outstanding, never "nothing"',
    );
    release(); // the abandoned migration finally returns
    for (let i = 0; i < 30; i += 1) await new Promise((r) => setImmediate(r));
    assert.ok(
      !h.cat.queries.some((q) => q.startsWith('GRANT')),
      'late finish started no later stage',
    );
    assert.equal(
      h.cat.relations.filter((r) => r.startsWith('fixture_')).length,
      0,
    );
  }
});

test('M01 direct bootstrap starts failed and promotes to zero only after a fully settled success', async () => {
  const w = world();
  const h = harness(w);
  const io = fakeIo();
  const exits = [];
  const seen = [];
  const code = await startDirect({
    argv: argvFor(w),
    adapterFactory: async () => {
      seen.push(io.exitCode);
      return h.adapters;
    },
    io,
    exit: (c) => exits.push(c),
    setTimer: (fn) => {
      fn();
      return { unref() {} };
    },
  });
  assert.deepEqual(
    seen,
    [1],
    'failure status is in place before any asynchronous work',
  );
  assert.equal(code, 0);
  assert.equal(io.exitCode, 0);
  assert.deepEqual(exits, [0]);
  assert.match(io.out, /"ok":true/);
  // a failing run never reaches zero
  const w2 = world();
  const h2 = harness(w2);
  h2.adapters.importModule = async () =>
    fakeSuite(async () => {
      throw new Error('scenario check failed: x');
    });
  const io2 = fakeIo();
  const code2 = await startDirect({
    argv: argvFor(w2),
    adapterFactory: async () => h2.adapters,
    io: io2,
    exit: () => undefined,
    setTimer: () => ({ unref() {} }),
  });
  assert.equal(code2, 1);
  assert.equal(io2.exitCode, 1);
  assert.equal(io2.out, '');
});

// ---------- review revision: absolute deadline and whole-setup tracking ----------

const tick = async (n = 40) => {
  for (let i = 0; i < n; i += 1) await new Promise((r) => setImmediate(r));
};

test('H02 absolute deadline: time spent beyond it fails the scenario even when no timer callback ever fires', async () => {
  const where = {
    'after the run returns': (h, clock) => async (ctx) => {
      ctx.check('ran', true);
      clock.t += 13 * MIN;
    },
    'after borrower settlement': (h, clock) => async (ctx) => {
      ctx.check('ran', true);
      // a tracked transaction the scenario does not await: it finishes late, after the run itself returned
      void ctx.database.transaction(POLICY, async () => {
        await new Promise((r) => setImmediate(r));
        clock.t += 13 * MIN;
      });
    },
  };
  for (const [name, make] of Object.entries(where)) {
    const w = world();
    const clock = { t: 50_000_000 };
    const t = manualTimers(); // no callback is ever fired
    const h = harness(w, {
      now: () => clock.t,
      setTimer: t.setTimer,
      clearTimer: t.clearTimer,
    });
    h.adapters.importModule = async () => fakeSuite(make(h, clock));
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /scenario deadline/,
      name,
    );
    assert.deepEqual(h.state.scenarioIds, ['sql-schema-outbox'], name);
    const done = journalRows(w).find((r) => r.kind === 'outcome.scenario');
    assert.equal(done.fields.completed, false, name);
    assert.equal(done.fields.reason, 'deadline', name);
  }
  // after cell closure: closing the cell (its drain) is what runs past the deadline
  {
    const w = world();
    const clock = { t: 51_000_000 };
    const t = manualTimers();
    const h = harness(w, {
      now: () => clock.t,
      setTimer: t.setTimer,
      clearTimer: t.clearTimer,
    });
    let drains = 0;
    h.controller.drain = async () => {
      drains += 1;
      if (drains === 1) clock.t += 13 * MIN; // the first drain is the cell close
    };
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /scenario deadline/,
    );
    assert.deepEqual(h.state.scenarioIds, ['sql-schema-outbox']);
    const done = journalRows(w).find((r) => r.kind === 'outcome.scenario');
    assert.deepEqual(
      [done.fields.completed, done.fields.reason],
      [false, 'deadline'],
    );
  }
});

test('H02 the scenario timer uses the ACTUAL time left after asynchronous admission, and a spent deadline never admits the scenario', async () => {
  {
    const w = world();
    const clock = { t: 60_000_000 };
    const t = manualTimers();
    const h = harness(w, {
      now: () => clock.t,
      setTimer: t.setTimer,
      clearTimer: t.clearTimer,
    });
    const mk = h.adapters.createScenarioContext;
    let first = true;
    h.adapters.createScenarioContext = async (i) => {
      if (first) {
        first = false;
        clock.t += 5 * MIN; // admission work after the deadline was computed
      }
      return mk(i);
    };
    const seen = [];
    const set = t.setTimer;
    h.adapters.setTimer = (fn, ms) => {
      seen.push(ms);
      return set(fn, ms);
    };
    await runCli(argvFor(w), h.adapters);
    const scenarioTimers = seen.filter((ms) => ms > MIN && ms <= 12 * MIN);
    assert.equal(
      scenarioTimers[0],
      7 * MIN,
      `first scenario: the real remainder, not 12 min (${seen.join(',')})`,
    );
  }
  {
    const w = world();
    const clock = { t: 61_000_000 };
    const h = harness(w, { now: () => clock.t });
    const mk = h.adapters.createScenarioContext;
    h.adapters.createScenarioContext = async (i) => {
      clock.t += 13 * MIN; // admission alone outlives the scenario deadline
      return mk(i);
    };
    await assert.rejects(
      () => runCli(argvFor(w), h.adapters),
      /scenario deadline/,
    );
    assert.ok(
      !h.calls.some((c) => c.startsWith('suite-run:')),
      'the scenario was never started',
    );
  }
});

test('H02 setup tracking covers pool creation, runtime identity and composition: late resources are closed and start nothing', async () => {
  const stages = {
    'pool creation': {
      hang: (h, release) => {
        h.adapters.createDatabase = () =>
          new Promise((resolve) => {
            release.fn = () =>
              resolve({
                close: async () => {
                  h.state.dbClosed += 1;
                },
              });
          });
      },
      neverCalled: ['runtime-identity', 'compose'],
    },
    'runtime identity': {
      hang: (h, release) => {
        h.adapters.readRuntimeIdentity = () =>
          new Promise((resolve) => {
            release.fn = () => resolve({ ...RUNTIME_IDENTITY });
          });
      },
      neverCalled: ['compose'],
    },
    composition: {
      hang: (h, release) => {
        h.adapters.composeFixture = () =>
          new Promise((resolve) => {
            release.fn = () =>
              resolve({
                controller: null,
                close: async () => {
                  h.state.compClosed += 1;
                },
              });
          });
      },
      neverCalled: ['ctx'],
    },
  };
  for (const [name, stage] of Object.entries(stages)) {
    const w = world();
    const t = manualTimers();
    const h = harness(w, { setTimer: t.setTimer, clearTimer: t.clearTimer });
    const release = { fn: null };
    stage.hang(h, release);
    const done = runCli(argvFor(w), h.adapters);
    done.catch(() => undefined);
    for (let i = 0; i < 200 && release.fn === null; i += 1) await tick(1);
    assert.ok(release.fn, `${name}: reached the hung stage`);
    t.fireWhere((ms) => ms > 20 * MIN); // the suite budget expires while that stage is still running
    await tick();
    t.fireWhere(() => true); // cleanup bound: the sequence never settled
    await assert.rejects(done, /suite-budget-exhausted/, name);
    assert.equal(leasePhase(w), 'unresolved', name);
    const before = h.calls.length;
    release.fn(); // the abandoned stage finally produces its resource
    await tick();
    for (const c of stage.neverCalled)
      assert.ok(
        !h.calls.slice(before).includes(c) && !h.calls.includes(c),
        `${name}: ${c} must not run`,
      );
    assert.equal(
      h.state.dbClosed,
      1,
      `${name}: the late/live pool is closed exactly once`,
    );
    if (name === 'composition') assert.equal(h.state.compClosed, 1);
    assert.ok(!h.calls.some((c) => c.startsWith('suite-run:')), name);
  }
});

test('H02 a spent suite budget between setup stages refuses the next stage and closes what exists', async () => {
  const w = world();
  const clock = { t: 70_000_000 };
  const h = harness(w, { now: () => clock.t });
  const create = h.adapters.createDatabase;
  h.adapters.createDatabase = async (...a) => {
    const db = await create(...a);
    clock.t += 31 * MIN;
    return db;
  };
  await assert.rejects(
    () => runCli(argvFor(w), h.adapters),
    /suite-budget-exhausted/,
  );
  assert.ok(!h.calls.includes('runtime-identity'));
  assert.ok(!h.calls.includes('compose'));
  assert.equal(h.state.dbClosed, 1);
  assert.equal(leasePhase(w), 'unresolved');
});
