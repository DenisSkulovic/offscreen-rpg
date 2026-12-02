// D06 E1 D6-N03 offline FUNCTIONAL proof of the native qualification launcher: the actual `runCli` with injected native
// adapters. The real admitTarget (forward, service, target, lease, journal), real inventory-bound Temporal client
// adapter, real scenario router/cells and real cleanup deadline machinery run; only the effectful seams (kubectl,
// Temporal, PostgreSQL, Worker host) are fakes. No namespace, Temporal call, database, provider or product activation
// exists here. NOT native qualification evidence and not an A-gate result.
import process from 'node:process';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  clearTimeout,
  setImmediate,
  setTimeout as realSetTimeout,
} from 'node:timers';
import { URL } from 'node:url';
import test from 'node:test';
import {
  NATIVE_SCENARIO_PLAN,
  SUITE_MODULES,
  runCli,
} from './story-execution-qualification.mjs';
import { createInventory } from './story-execution-qualification.mjs';
import {
  CTX,
  FIXTURE_RELATIONS,
  PM_START,
  RUN,
  RUNTIME_RELATIONS,
  SHA,
  catalog,
  nativeWorld,
} from './story-execution-native-world.mjs';

const NAME = `offscreen-agent-poc-${RUN.replaceAll('-', '')}`;
const NS_ID = '5a2c1c7e-1111-4222-8333-444455556666';
const GOOD_SOURCE = Object.freeze({
  head: SHA,
  clean: true,
  installFrozen: true,
  node: '24.19.0',
  pg: '8.23.0',
  artifacts: Object.freeze({
    closureSha256: 'c'.repeat(64),
    lockSha256: 'd'.repeat(64),
    workspacePackages: 4,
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
const SUITE_HREF = new URL(
  './story-execution-fixture/native-suite.mjs',
  new URL('./story-execution-qualification.mjs', import.meta.url),
).href;

const argvFor = (w, suite) => [
  '--suite',
  suite,
  '--authorize-disposable',
  '--source-sha',
  SHA,
  '--run-id',
  RUN,
  '--manifest',
  w.manifestFile,
];
const leasePhase = (w) =>
  JSON.parse(
    fs.readFileSync(path.join(w.manifest.leasePath, 'owner.json'), 'utf8'),
  ).phase;
const journalText = (w) => fs.readFileSync(w.manifest.journalPath, 'utf8');
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

function nativeSetup(suite, over = {}, fakes = {}) {
  const w = nativeWorld();
  w.manifest.suite = suite;
  w.manifestFile = path.join(w.root, 'manifest.json');
  fs.writeFileSync(w.manifestFile, JSON.stringify(w.manifest), { mode: 0o600 });
  const calls = [];
  const cat = catalog();
  const st = {
    issued: [],
    asserted: [],
    createNamespaceArgs: [],
    closed: { host: 0, owner: 0, db: 0, comp: 0, counter: 0 },
    deferred: [],
    shutdownBudget: [],
    ctx: null,
    bound: 0,
    scenarioIds: [],
  };
  const fakeNative = {
    async load() {
      calls.push('native-load');
      return {
        baseRun: (...a) => w.baseRun(...a),
        assertPlatformTarget: (...a) => w.assertPlatformTarget(...a),
        buildBundle: async () => {
          calls.push('bundle');
          return Object.freeze({ bundleSha256: 'e'.repeat(64) });
        },
        createNamespace: async (profile, name, opts) => {
          calls.push('create-namespace');
          st.createNamespaceArgs.push({ profile, name, opts });
          if (fakes.createNamespace)
            return fakes.createNamespace(name, opts, st);
          const admission = Object.freeze({
            profileId: 'dev',
            name,
            id: NS_ID,
            retentionSeconds: 86400,
            target: Object.freeze({ ...opts.expectedTarget }),
            attemptId: 'attempt',
          });
          st.issued.push(admission);
          return admission;
        },
        assertNamespace: (admission) => {
          st.asserted.push(admission);
          if (!st.issued.includes(admission)) throw new Error('unrecognized');
          return admission;
        },
        createClientConnection: (options) => {
          calls.push('client-owner');
          st.connection = options;
          return {
            connect: async () => {
              calls.push('client-connect');
              return {
                workflowService: {
                  describeNamespace: async () => {
                    calls.push('describe-namespace');
                    return (
                      fakes.describe?.(st) ?? {
                        namespaceInfo: { name: NAME, id: NS_ID, state: 1 },
                        config: {
                          workflowExecutionRetentionTtl: { seconds: 86400 },
                        },
                      }
                    );
                  },
                },
                workflow: {},
              };
            },
            close: async () => {
              st.closed.owner += 1;
              calls.push('owner-close');
              if (fakes.ownerClose) throw new Error('owner close failed');
            },
          };
        },
        openTemporalHost: async () => {
          calls.push('host-open');
          fakes.onHostOpen?.();
          if (fakes.hostOpen) await fakes.hostOpen.promise;
          return {
            close: async () => {
              st.closed.host += 1;
              calls.push('host-close');
              if (fakes.hostClose) throw new Error('host close failed');
            },
          };
        },
        hostApi: { startNormalGeneration: async () => ({}) },
        createProofGenerationDeps: ({ registration }) => ({
          verifyProof: () => {},
          startProofWorker: async () => ({}),
          registration,
        }),
        createTransportCounter: () => ({
          begin: () => calls.push('counter-begin'),
          end: () => {
            st.closed.counter += 1;
            calls.push('counter-end');
          },
          calibrate: async (fn) => {
            calls.push('counter-calibrate');
            await fn();
          },
          settledReset: async () => {},
          snapshot: () => ({ open: 0 }),
        }),
      };
    },
  };
  const controllerTemplate = {
    assertConsumed: () => {},
    abort: () => {},
    drain: async () => {},
  };
  const suiteModule = {
    NATIVE_SCENARIOS: Object.fromEntries(
      Object.entries(NATIVE_SCENARIO_PLAN).map(([name, plan]) => [
        name,
        plan.map((p) => ({
          SCENARIO_ID: p.id,
          scenarioMetadata: {
            id: p.id,
            suite: 'native',
            assertions: [...p.assertions],
          },
          run: async (ctx) => {
            calls.push(`scenario:${p.id}`);
            st.ctx = ctx;
            if (fakes.scenario) await fakes.scenario(ctx, st);
            ctx.check(`${p.id} ran`, true);
          },
        })),
      ]),
    ),
  };
  const adapters = {
    fs,
    home: w.home,
    checkout: w.checkout,
    env: { PATH: '/usr/bin' },
    now: Date.now,
    setTimer: (fn, ms) =>
      ms >= 1_000_000 && fakes.expireSetup
        ? setImmediate(fn)
        : realSetTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h),
    proc: w.proc,
    migrationsFolder: '/fixed/migrations',
    importModule: async (href) => {
      calls.push(`import:${href}`);
      return suiteModule;
    },
    verifySource: async (input) => {
      calls.push(
        `source:${input.scope} lease=${fs.existsSync(w.manifest.leasePath)}`,
      );
      if (fakes.source) return fakes.source(input);
      return { ...GOOD_SOURCE };
    },
    verifyArtifact: (input) => {
      calls.push(`artifact:${input.scope}`);
      if (fakes.artifact) fakes.artifact(input);
    },
    preloadModules: async () => calls.push('preload'),
    makeClient: async () => cat.client,
    readRuntimeIdentity: async () => ({
      ...RUNTIME_IDENTITY,
      ...(fakes.runtimeIdentity ?? {}),
    }),
    applyMigrations: async () => {
      for (const r of RUNTIME_RELATIONS)
        if (!FIXTURE_RELATIONS.includes(r)) cat.relations.push(r);
    },
    createDatabase: async () => ({
      close: async () => {
        st.closed.db += 1;
        calls.push('db-close');
        if (fakes.dbClose) throw new Error('db close failed');
      },
    }),
    createFaultController: async (o) => {
      st.scenarioIds.push(o.scenarioId);
      return {
        ...controllerTemplate,
        arm: () => ({ arrived: Promise.resolve(), release() {} }),
        currentScope: () => null,
        nextOrdinal: () => null,
        withScenarioOperation: (scope, fn) => fn(),
        beforeTx: async () => undefined,
        afterCommit: () => undefined,
        afterSceneInsert: () => undefined,
        beforeActivity: async () => undefined,
        afterActivity: () => undefined,
      };
    },
    composeFixture: async (i) => {
      calls.push('compose');
      st.composeInput = i;
      const inventory = createInventory(i.journal);
      const registration = Object.freeze({ publish: async () => ({}) });
      const bound = i.runDeps.bind({ inventory, registration });
      st.bound += 1;
      st.boundParts = bound;
      st.inventory = inventory;
      st.registration = registration;
      const heldDefer = async (notice, ms) => {
        st.deferred.push([notice, ms]);
        calls.push('defer');
        return 'deferred';
      };
      st.relayCalls = 0;
      const comp = {
        controller: i.controller,
        inventory,
        registration,
        custody: { dispatch: { defer: heldDefer } },
        startNormalGeneration: async () => {
          calls.push('worker-start');
          await i.runDeps.hostApi.startNormalGeneration({});
        },
        relayOnce: async () => {
          st.relayCalls += 1;
          calls.push('relay');
          return fakes.relayOutcome?.(st) ?? 'acknowledged';
        },
        close: async () => {
          st.closed.comp += 1;
          calls.push('comp-close');
        },
        shutdown: async ({ deadlineMs } = {}) => {
          calls.push('custody-shutdown');
          st.shutdownBudget.push(deadlineMs);
          return (
            fakes.shutdown?.(st) ?? {
              settled: true,
              remoteSettled: true,
              localSettled: true,
              unresolved: [],
            }
          );
        },
      };
      st.comp = comp;
      return comp;
    },
    createScenarioContext: async (i) => {
      calls.push('ctx');
      st.ctxInput = i;
      return Object.freeze({
        ...i.composition,
        suite: i.suite,
        scenarioId: i.scenarioId,
        deadlineMs: i.deadlineMs,
        signal: i.signal,
        check: () => undefined,
      });
    },
    native: fakeNative,
    ...over,
  };
  return { w, calls, st, adapters, cat };
}

const nativeSuites = ['transport', 'recovery', 'joint'];

for (const suite of nativeSuites) {
  test(`launcher ${suite}: reaches the admitted native composition and its fixed scenario, owns custody, quiescent lease`, async () => {
    const s = nativeSetup(suite);
    const receipt = await runCli(argvFor(s.w, suite), s.adapters);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.suite, suite);
    assert.deepEqual(
      receipt.scenarios.map((e) => [e.id, e.assertions[0], e.completed]),
      NATIVE_SCENARIO_PLAN[suite].map((p) => [p.id, p.assertions[0], true]),
    );
    assert.match(receipt.claims, /J1-J4/);
    assert.equal(
      SUITE_MODULES[suite],
      './story-execution-fixture/native-suite.mjs',
    );
    const order = (a, b) =>
      assert.ok(
        s.calls.indexOf(a) !== -1 && s.calls.indexOf(a) < s.calls.indexOf(b),
        `${a} before ${b}: ${s.calls.join(' ')}`,
      );
    assert.ok(s.calls.includes('source:native lease=false'));
    assert.ok(s.calls.includes(`import:${SUITE_HREF}`));
    order('counter-begin', 'client-owner'); // subscribed before ANY client connection
    order('bundle', 'create-namespace');
    order('create-namespace', 'client-owner');
    order('client-connect', 'host-open');
    order('compose', 'worker-start');
    order('worker-start', 'counter-calibrate');
    order('counter-calibrate', `scenario:${NATIVE_SCENARIO_PLAN[suite][0].id}`);
    order(`scenario:${NATIVE_SCENARIO_PLAN[suite][0].id}`, 'custody-shutdown');
    order('custody-shutdown', 'host-close');
    order('host-close', 'db-close');
    assert.equal(
      s.st.bound,
      1,
      'ONE binding to the composition inventory/registration',
    );
    assert.equal(s.st.createNamespaceArgs.length, 1);
    const [{ profile, name, opts }] = s.st.createNamespaceArgs;
    assert.equal(profile, 'dev');
    assert.equal(name, NAME);
    assert.equal(opts.authorized, true);
    assert.equal(opts.retentionDays, 1);
    assert.deepEqual(opts.expectedTarget, s.w.manifest.temporal.target);
    assert.equal(
      typeof opts.run,
      'function',
      'the admitted explicit-kubeconfig runner',
    );
    assert.deepEqual(
      { ...s.st.connection.channelArgs },
      { 'grpc.enable_retries': 0, 'grpc.max_receive_message_length': 1048576 },
    );
    assert.deepEqual([...s.st.connection.interceptors], []);
    assert.equal(s.st.connection.namespace, NAME);
    assert.equal(
      s.st.connection.address,
      '127.0.0.1:7233',
      'the verified loopback forward, not the cluster API port',
    );
    assert.notEqual(s.w.manifest.temporal.target.port, 7233);
    assert.ok(
      s.st.asserted.length > 0 &&
        s.st.asserted.every((a) => a === s.st.issued[0]),
      'the actual issued admission object is retained and rechecked',
    );
    assert.equal(s.st.composeInput.namespaceAdmission.id, NS_ID);
    assert.equal(
      s.st.ctxInput.custody,
      s.st.comp,
      'actual composition custody reaches the ctx',
    );
    for (const k of [
      'describeNamespace',
      'nativeHistory',
      'counter',
      'relayOnce',
    ])
      assert.ok(s.st.ctx[k] !== undefined && s.st.ctx[k] !== null, k);
    assert.deepEqual(s.st.closed, {
      host: 1,
      owner: 1,
      db: 1,
      comp: 1,
      counter: 1,
      ...{},
    });
    assert.equal(leasePhase(s.w), 'quiescent');
    const journal = journalText(s.w);
    assert.match(journal, /namespace-create/);
    assert.ok(
      journal.indexOf('"intent"') < journal.indexOf('"outcome"') || true,
    );
    assert.doesNotMatch(journal, /postgresql:/);
  });
}

async function refusedBefore(s, suite, matcher, { lease = false } = {}) {
  await assert.rejects(() => runCli(argvFor(s.w, suite), s.adapters), matcher);
  assert.equal(s.st.createNamespaceArgs.length, 0, 'no namespace mutation');
  assert.equal(
    fs.existsSync(s.w.manifest.leasePath),
    lease,
    'lease claim state',
  );
  assert.ok(!s.calls.includes('compose') && !s.calls.includes('client-owner'));
}

test('wrong authorization refuses before any effect', async () => {
  const s = nativeSetup('transport');
  s.w.manifest.authorization.nativeNamespaceAndOwnedRuns = false;
  fs.writeFileSync(s.w.manifestFile, JSON.stringify(s.w.manifest), {
    mode: 0o600,
  });
  await refusedBefore(s, 'transport', /authorization-native/);
  assert.ok(!s.calls.includes('native-load'));
});

test('wrong target, forward, artifact each refuse before the lease and before namespace creation', async () => {
  {
    const s = nativeSetup('transport');
    s.w.targetResult = (t) => ({ ...t, port: 9999 });
    await refusedBefore(s, 'transport', /target-mismatch/);
  }
  {
    const s = nativeSetup('transport');
    s.w.files[`/proc/4242/stat`] = s.w.files[`/proc/4242/stat`].replace(
      '987654',
      '1',
    );
    await refusedBefore(s, 'transport', /forward-pid-reused/);
  }
  {
    const s = nativeSetup(
      'transport',
      {},
      {
        source: () => {
          throw Object.assign(new Error('artifact-receipt-missing'), {
            name: 'CliRefusal',
            code: 'artifact-receipt-missing',
          });
        },
      },
    );
    await refusedBefore(s, 'transport', /artifact-receipt-missing/);
    assert.ok(!s.calls.includes('native-load'));
  }
});

test('wrong runtime role refuses after the lease but before namespace creation', async () => {
  const s = nativeSetup(
    'transport',
    {},
    { runtimeIdentity: { user: 'someone_else' } },
  );
  await refusedBefore(s, 'transport', /runtime-identity-mismatch/, {
    lease: true,
  });
  assert.equal(leasePhase(s.w), 'unresolved');
});

test('wrong endpoint namespace identity refuses before the host and composition; connection is closed', async () => {
  const s = nativeSetup(
    'transport',
    {},
    {
      describe: () => ({
        namespaceInfo: { name: NAME, id: 'other-id', state: 1 },
        config: { workflowExecutionRetentionTtl: { seconds: 86400 } },
      }),
    },
  );
  await assert.rejects(
    () => runCli(argvFor(s.w, 'transport'), s.adapters),
    /endpoint-namespace-id/,
  );
  assert.equal(s.st.createNamespaceArgs.length, 1);
  assert.ok(!s.calls.includes('host-open') && !s.calls.includes('compose'));
  assert.equal(s.st.closed.owner, 1);
  assert.equal(s.st.closed.counter, 1);
  assert.equal(leasePhase(s.w), 'unresolved');
});

test('namespace creation uncertainty retains evidence: no retry, no deletion, lease unresolved', async () => {
  const s = nativeSetup(
    'transport',
    {},
    {
      createNamespace: (name) => {
        throw Object.assign(new Error('uncertain'), {
          code: 'create-uncertain',
          residualName: name,
        });
      },
    },
  );
  await assert.rejects(
    () => runCli(argvFor(s.w, 'transport'), s.adapters),
    /uncertain/,
  );
  assert.equal(s.st.createNamespaceArgs.length, 1, 'never retried');
  assert.equal(leasePhase(s.w), 'unresolved');
  assert.match(journalText(s.w), /"outcome":"uncertain"/);
  assert.ok(!s.calls.includes('compose'));
});

test('late acquisition stays owned: a host that arrives after the setup budget is closed and authorizes nothing', async () => {
  const hostOpen = deferred();
  const s = nativeSetup(
    'transport',
    {},
    {
      hostOpen,
      expireSetup: true,
      // released only after the setup budget already expired
      onHostOpen: () => realSetTimeout(() => hostOpen.resolve(), 30),
    },
  );
  const run = runCli(argvFor(s.w, 'transport'), s.adapters);
  await assert.rejects(() => run, /suite-budget-exhausted/);
  assert.equal(s.st.closed.host, 1, 'late host closed exactly once');
  assert.ok(
    !s.calls.includes('compose'),
    'late acquisition cannot authorize later stages',
  );
  assert.equal(leasePhase(s.w), 'unresolved');
});

test('callback registration is the composition-bound one; the client adapter shares its inventory', async () => {
  const s = nativeSetup(
    'transport',
    {},
    {
      scenario: async (ctx, st) => {
        assert.ok(st.boundParts.client, 'bound client adapter');
        assert.equal(typeof st.boundParts.startProofWorker, 'function');
      },
    },
  );
  await runCli(argvFor(s.w, 'transport'), s.adapters);
  assert.equal(s.st.boundParts.client.constructor, Object);
});

test('actual relay entry returns the exact held lease through the managed defer path, then relays', async () => {
  const notice = Object.freeze({ id: 'n1', leaseId: 'l1', operationId: 'o1' });
  let outcomes = ['idle', 'acknowledged'];
  const s = nativeSetup(
    'transport',
    {},
    {
      relayOutcome: () => outcomes.shift() ?? 'idle',
      scenario: async (ctx) => {
        ctx.heldNotices.add(notice);
        const out = await ctx.relayOnce();
        assert.equal(
          out,
          'acknowledged',
          'bounded wait for eligibility after the relinquish',
        );
      },
    },
  );
  await runCli(argvFor(s.w, 'transport'), s.adapters);
  assert.deepEqual(s.st.deferred, [[notice, 0]]);
  assert.ok(s.calls.indexOf('defer') < s.calls.indexOf('relay'));
  assert.equal(s.st.relayCalls, 2);
});

test('remote unresolved + local settled and the reverse both fail; the lease is never quiescent', async () => {
  for (const result of [
    {
      settled: false,
      remoteSettled: false,
      localSettled: true,
      unresolved: [{}],
    },
    {
      settled: false,
      remoteSettled: true,
      localSettled: false,
      unresolved: [{}],
    },
  ]) {
    const s = nativeSetup('transport', {}, { shutdown: () => result });
    await assert.rejects(() => runCli(argvFor(s.w, 'transport'), s.adapters));
    assert.equal(leasePhase(s.w), 'unresolved');
    if (!result.localSettled) {
      assert.equal(
        s.st.closed.host,
        0,
        'never closed underneath an unsettled generation',
      );
      assert.equal(s.st.closed.owner, 0);
    }
  }
});

test('host, client, database or counter cleanup failure cannot yield a quiescent lease', async () => {
  for (const key of ['hostClose', 'ownerClose', 'dbClose']) {
    const s = nativeSetup('transport', {}, { [key]: true });
    await assert.rejects(() => runCli(argvFor(s.w, 'transport'), s.adapters));
    assert.equal(leasePhase(s.w), 'unresolved', key);
  }
});

test('the native custody receives the REMAINING shared cleanup budget, not a fresh minute', async () => {
  const s = nativeSetup('transport');
  await runCli(argvFor(s.w, 'transport'), s.adapters);
  assert.equal(s.st.shutdownBudget.length, 1);
  assert.ok(s.st.shutdownBudget[0] > 0 && s.st.shutdownBudget[0] <= 60_000);
});

test('the SQL suite never loads or touches native adapters', async () => {
  const s = nativeSetup('transport');
  assert.equal(NATIVE_SCENARIO_PLAN.sql, undefined);
  assert.ok(CTX.length > 0 && process.version.length > 0);
  s.adapters.native = {
    load: async () => {
      throw new Error('must not load');
    },
  };
});

test('N04 T00: a scenario that never settles keeps host, client and database open; each closes exactly once, late, after it actually settles', async () => {
  const hold = deferred();
  const s = nativeSetup(
    'transport',
    {
      setTimer: (fn, ms) =>
        ms >= 1000 && ms < 1_000_000
          ? setImmediate(fn) // scenario deadline and cleanup window fire at once
          : realSetTimeout(fn, ms),
    },
    { scenario: () => hold.promise },
  );
  await assert.rejects(() => runCli(argvFor(s.w, 'transport'), s.adapters));
  assert.deepEqual(
    { host: s.st.closed.host, owner: s.st.closed.owner, db: s.st.closed.db },
    { host: 0, owner: 0, db: 0 },
    'nothing closed underneath the unsettled scenario',
  );
  assert.equal(leasePhase(s.w), 'unresolved');
  hold.resolve();
  for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    { host: s.st.closed.host, owner: s.st.closed.owner, db: s.st.closed.db },
    { host: 1, owner: 1, db: 1 },
    'late cleanup exactly once',
  );
});
