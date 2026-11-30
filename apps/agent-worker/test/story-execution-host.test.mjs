// Offline harness unit checks for D06 E1 14 T03: in-memory fakes only, no database, Kubernetes, Temporal or network.
// Not SQL or native evidence.
import { TextEncoder } from 'node:util';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createFaultController } from './story-execution-fixture/faults.mjs';
import {
  CROSS_FIELDS,
  SQL_ROUTE,
  baseOrigin,
  crossOrigin,
  composeFixture,
  createRunCustody,
  createScenarioContext,
  sqlActivityFor,
  wrapDatabase,
} from './story-execution-fixture/composition.mjs';
import {
  createInventory,
  suiteModuleFor,
  trackedShutdown,
  assertAuthorizedRun,
  createLeaseAdapter,
  createTemporalClientAdapter,
  runAuthorized,
} from './story-execution-qualification.mjs';

const OP = '11111111-1111-4111-8111-111111111111';
const MISSION = '22222222-2222-4222-8222-222222222222';
const RUN = '33333333-3333-4333-8333-333333333333';
const WF = `story-execution-fixture-e1-${MISSION}`;

function fakeJournal() {
  const log = [];
  return {
    log,
    intent: (k, f) => log.push([k, f]),
    outcome: (s, k, f) => log.push([`o.${k}`, f]),
  };
}
function controller(over = {}) {
  const journal = fakeJournal();
  return {
    journal,
    c: createFaultController({
      journal,
      scenarioId: 's1',
      deadlineMs: Date.now() + 60_000,
      suite: 'recovery',
      ...over,
    }),
  };
}
const snap = (over = {}) => ({
  scope: { operationId: OP, missionId: MISSION },
  route: ['n', 'nm', WF, 't', 'q', 'b'],
  runId: RUN,
  start: {
    bytes: new TextEncoder().encode(JSON.stringify(['s', 1, 2])),
    sha256: 'a'.repeat(64),
  },
  version: 3,
  ...over,
});
const OBS = {
  edge: 'observe-bound-unavailable',
  operationId: OP,
  workflowId: WF,
  runId: RUN,
  snapshotVersion: 3,
  action: 'substitute-unavailable',
};

test('observe-bound exact match substitutes once without underlying observe', async () => {
  const { c } = controller();
  const h = c.arm(OBS);
  let calls = 0;
  const s = snap();
  const r = await c.observeBound(s, 5000, async () => {
    calls += 1;
    return { snapshot: s, kind: 'running' };
  });
  assert.equal(calls, 0);
  assert.equal(r.kind, 'unavailable');
  assert.equal(r.snapshot, s);
  assert.equal((await h.arrived).edge, 'observe-bound-unavailable');
  c.assertConsumed();
  // consumed once: next identical observation forwards
  const r2 = await c.observeBound(s, 5000, async () => {
    calls += 1;
    return { snapshot: s, kind: 'running' };
  });
  assert.equal(calls, 1);
  assert.equal(r2.kind, 'running');
});

test('observe-bound wrong op/run/version forwards, does not consume, unconsumed arm fails', async () => {
  const { c } = controller();
  c.arm(OBS);
  let calls = 0;
  const f = async (s) => {
    calls += 1;
    return { snapshot: s, kind: 'running' };
  };
  await c.observeBound(snap({ version: 4 }), 5000, f);
  await c.observeBound(
    snap({ runId: '44444444-4444-4444-8444-444444444444' }),
    5000,
    f,
  );
  await c.observeBound(
    snap({ scope: { operationId: MISSION, missionId: MISSION } }),
    5000,
    f,
  );
  assert.equal(calls, 3);
  assert.throws(() => c.assertConsumed(), /not consumed/);
});

test('arm refuses SQL suite, before-start, wrong action, extra field, duplicate', () => {
  const { c: sqlC } = controller({ suite: 'sql' });
  assert.throws(() => sqlC.arm(OBS), /recovery suite/);
  const { c } = controller();
  assert.throws(() => c.arm({ ...OBS, edge: 'before-start' }), /unknown edge/);
  assert.throws(() => c.arm({ ...OBS, action: 'pause' }), /action/);
  assert.throws(() => c.arm({ ...OBS, extra: 1 }), /not allowed/);
  c.arm(OBS);
  assert.throws(() => c.arm(OBS), /duplicate/);
});

test('rollback and post-commit suppression are distinct faults', () => {
  const { c } = controller();
  const SCENE = '55555555-5555-4555-8555-555555555555';
  const SHA = 'a'.repeat(64);
  c.arm({
    edge: 'after-scene-insert',
    operationId: OP,
    sceneId: SCENE,
    resultSha: SHA,
    action: 'rollback',
  });
  c.arm({
    edge: 'after-commit',
    operationId: OP,
    policyName: 'story-execution.publish',
    ordinal: 1,
    action: 'suppress-ack',
  });
  // wrong coordinates cannot consume
  assert.equal(
    c.afterSceneInsert({ operationId: OP, sceneId: OP, resultSha: SHA }),
    undefined,
  );
  assert.throws(
    () =>
      c.afterSceneInsert({ operationId: OP, sceneId: SCENE, resultSha: SHA }),
    (e) => e.name === 'FixtureRollback',
  );
  c.afterCommit('story-execution.publish', { operationId: OP, ordinal: 2 });
  assert.throws(
    () =>
      c.afterCommit('story-execution.publish', { operationId: OP, ordinal: 1 }),
    (e) =>
      e.name === 'DatabaseTransactionError' && e.category === 'commit-unknown',
  );
  c.assertConsumed();
});

test('wrapDatabase: unknown op passes through; known op gets ordinals and after-commit hook', async () => {
  const { c } = controller();
  const seen = [];
  const db = {
    other: 7,
    transaction: async (p, run) => {
      seen.push(p.name);
      return run('tx');
    },
  };
  const w = wrapDatabase(db, c);
  assert.equal(w.other, 7);
  await w.transaction({ name: 'story-execution.claim' }, async () => 1);
  c.arm({
    edge: 'after-commit',
    operationId: OP,
    policyName: 'story-execution.reconcile',
    ordinal: 2,
    action: 'suppress-ack',
  });
  await c.withScenarioOperation(
    { scenarioId: 's1', operationId: OP, method: 'x' },
    async () => {
      await w.transaction({ name: 'story-execution.reconcile' }, async () => 1);
      await assert.rejects(
        w.transaction({ name: 'story-execution.reconcile' }, async () => 1),
        /acknowledgement suppressed/,
      );
    },
  );
  assert.equal(seen.length, 3); // real transaction ran before suppression
  c.assertConsumed();
});

test('eight crossings differ in exactly one field; null preserves all', () => {
  const base = baseOrigin(snap(), RUN, 'publish');
  assert.deepEqual(crossOrigin(base, null), base);
  assert.equal(CROSS_FIELDS.length, 8);
  for (const f of CROSS_FIELDS) {
    const o = crossOrigin(base, f);
    const diff = Object.keys(base).filter((k) => base[k] !== o[k]);
    assert.deepEqual(diff, [f]);
  }
  assert.equal(
    crossOrigin(baseOrigin(snap(), RUN, 'gate'), 'activityId').activityId,
    'fixture.prepare.v1',
  );
  assert.equal(SQL_ROUTE.namespaceId, '00000000-0000-4000-8000-000000000001');
});

test('unknown suite has no module path; native shutdown leaves unknown remote Run unresolved', async () => {
  assert.throws(() => suiteModuleFor('../x'), /unknown suite/);
  const journal = fakeJournal();
  const inv = createInventory(journal);
  const a = inv.recordIntent({ workflowId: 'w1' });
  inv.settle(a, 'unknown');
  const b = inv.recordIntent({ workflowId: 'w2' });
  inv.settle(b, 'accepted', RUN);
  let stopped = 0;
  const res = await trackedShutdown({
    inventory: inv,
    journal,
    canTerminate: true,
    ops: {
      latchNoNewWork: async () => {},
      describe: async () => ({ verified: true, status: 'terminated' }),
      terminate: async () => assert.fail('must not terminate'),
      stopLocal: async () => {
        stopped += 1;
      },
      closeLocal: async () => {},
    },
  });
  assert.equal(stopped, 1); // local stopped, yet remote unknown => unresolved
  assert.equal(res.quiescent, false);
  assert.equal(res.unresolved.length, 1);
});

function custodyFixture(over = {}) {
  const journal = fakeJournal();
  const events = [];
  const gen = (name) => ({
    stop: async () => {
      events.push(`stop-${name}`);
    },
  });
  const deps = {
    journal,
    scenarioId: 's1',
    namespace: { id: 'ns', name: 'nsn' },
    registration: {},
    bundleSha: 'b'.repeat(64),
    host: {},
    normalBundle: { profile: 'normal' },
    hostApi: {
      startNormalGeneration: async (a) => {
        events.push('start-normal');
        events.normalArgs = a;
        return gen('normal');
      },
    },
    verifyProof: () => {},
    startProofWorker: async () => {
      events.push('start-proof');
      return gen('proof');
    },
    client: {
      start: async () => ({ kind: 'accepted', runId: RUN }),
      describe: async () => ({ verified: true, status: 'terminated' }),
      terminate: async () => {},
      cancel: async () => {},
    },
    lease: {
      markQuiescent: async () => events.push('quiescent'),
      markUnresolved: async () => events.push('unresolved'),
    },
    ...over,
  };
  return { journal, events, c: createRunCustody(deps), deps };
}
const RESULT = {
  operationId: OP,
  missionId: MISSION,
  prepareSha: 'a'.repeat(64),
  deliveryId: OP,
  deliverySha: 'a'.repeat(64),
  bodySha: 'a'.repeat(64),
  sealSha: 'a'.repeat(64),
  resultSha: 'a'.repeat(64),
};

test('every actual start is journaled before the client call', async () => {
  const { journal, c, deps } = custodyFixture();
  let seenAtSend = null;
  deps.client.start = async () => {
    seenAtSend = journal.log.map((l) => l[0]);
    return { kind: 'accepted', runId: RUN };
  };
  await c.startNormalGeneration();
  await c.startDirectTestRun({
    snapshot: { ...snap(), count: 0, runId: null },
  });
  assert.deepEqual(seenAtSend, ['intent.start'.replace('intent.', '')]);
  assert.equal(journal.log.at(-1)[0], 'o.start');
});

test('wrong artifact and overlapping generations are refused; profiles are distinct', async () => {
  const f = custodyFixture({
    verifyProof: () => {
      throw new Error('wrong artifact');
    },
  });
  await f.c.startNormalGeneration();
  await assert.rejects(f.c.startProofGeneration({}), /overlap/);
  await f.c.stopGeneration();
  await assert.rejects(f.c.startProofGeneration({}), /wrong artifact/);
  assert.ok(!f.events.includes('start-proof'));
  assert.equal(f.events.normalArgs.bundle.profile, 'normal');
  // no live proof generation: proof run refused; selector closed
  const g = custodyFixture();
  assert.throws(
    () =>
      g.c.startProofRun({
        result: RESULT,
        workflowType: 'x',
        activityCoordinate: 'exact',
      }),
    /selector/,
  );
  await assert.rejects(
    Promise.resolve().then(() =>
      g.c.startProofRun({
        result: RESULT,
        workflowType: 'storyExecutionFixtureV1',
        activityCoordinate: 'exact',
      }),
    ),
    /proof generation not live/,
  );
  await g.c.startProofGeneration({});
  const run = await g.c.startProofRun({
    result: RESULT,
    workflowType: 'storyExecutionFixtureWrongTypeV1',
    activityCoordinate: 'wrong-id',
  });
  assert.match(run.workflowId, /^story-execution-proof-e1-/);
  await assert.rejects(g.c.replaceWorker(), /only a normal/);
});

test('unknown remote Run leaves the lease unresolved even though local stop ran', async () => {
  const f = custodyFixture();
  f.deps.client.start = async () => {
    throw new Error('rpc lost');
  };
  await f.c.startNormalGeneration();
  await assert.rejects(
    f.c.startDirectTestRun({ snapshot: { ...snap(), count: 0, runId: null } }),
    /unknown/,
  );
  const res = await f.c.shutdown();
  assert.ok(f.events.includes('stop-normal'));
  assert.equal(res.quiescent, false);
  assert.ok(f.events.includes('unresolved'));
  assert.ok(!f.events.includes('quiescent'));
});

test('tracked borrowers are awaited before the generation stops; known terminal Run is quiescent', async () => {
  const f = custodyFixture();
  let release;
  const gate = new Promise((r) => (release = r));
  f.deps.client.start = () =>
    gate.then(() => ({ kind: 'accepted', runId: RUN }));
  await f.c.startNormalGeneration();
  const started = f.c.startDirectTestRun({
    snapshot: { ...snap(), count: 0, runId: null },
  });
  const down = f.c.shutdown();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(!f.events.includes('stop-normal')); // borrower still pending
  release();
  await started.catch(() => {});
  const res = await down;
  assert.ok(f.events.indexOf('stop-normal') >= 0);
  assert.equal(res.quiescent, true);
  assert.ok(f.events.includes('quiescent'));
  await assert.rejects(f.c.startNormalGeneration(), /latched/);
});

test('replaceWorker stops, awaits, rechecks and restarts the same normal profile', async () => {
  let rechecks = 0;
  const f = custodyFixture({ recheck: () => (rechecks += 1) });
  await f.c.startNormalGeneration();
  await f.c.replaceWorker();
  assert.deepEqual(
    f.events.filter((e) => typeof e === 'string'),
    ['start-normal', 'stop-normal', 'start-normal'],
  );
  assert.equal(rechecks, 2);
});

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- method kept for call-site readability
const SQL_SNAP = (method = 'gate', over = {}) => ({
  scope: { operationId: OP, missionId: MISSION },
  route: [
    SQL_ROUTE.namespaceId,
    SQL_ROUTE.namespaceName,
    WF,
    'storyExecutionFixtureV1',
    'story-execution-fixture-e1-v1',
    SQL_ROUTE.bundleSha,
  ],
  runId: null,
  candidateRunId: null,
  ...over,
});

function sqlHarness(activities) {
  const { c } = controller({ suite: 'sql' });
  let readOrigin;
  const custody = { activities };
  const h = sqlActivityFor({
    custody,
    controller: c,
    scenarioId: 's1',
    sqlRoute: SQL_ROUTE,
  });
  readOrigin = h.readActivityOrigin;
  return { ...h, readOrigin, c };
}
const opts = (method, cross = null, over = {}) => ({
  snapshot: SQL_SNAP(),
  runId: RUN,
  method,
  cross,
  ...over,
});

test('sqlActivity: eight crossings through the real path differ in one field; args delivered by identity', async () => {
  let origin;
  let got;
  const h = sqlHarness({
    gate: async (...a) => {
      got = a;
      origin = h.readActivityOrigin();
      return 'ok';
    },
  });
  const ref = { operationId: OP, missionId: MISSION };
  assert.equal(await h.sqlActivity(opts('gate'), ref), 'ok');
  assert.equal(got[0], ref);
  const base = origin;
  assert.equal(base.runId, RUN);
  assert.equal(base.activityId, 'fixture.gate.v1');
  for (const f of CROSS_FIELDS) {
    await h.sqlActivity(opts('gate', f), ref);
    const diff = Object.keys(base).filter((k) => base[k] !== origin[k]);
    assert.deepEqual(diff, [f]);
  }
});

test('sqlActivity: nested scope, bad options, arity and scope mismatch are refused; origin missing or escaped refuses', async () => {
  let escaped;
  let inner;
  const h = sqlHarness({
    gate: async () => {
      escaped = h.readActivityOrigin;
      try {
        await inner();
      } catch (e) {
        inner = e;
      }
      return 1;
    },
  });
  const ref = { operationId: OP, missionId: MISSION };
  inner = () => h.sqlActivity(opts('gate'), ref);
  await h.sqlActivity(opts('gate'), ref);
  assert.match(String(inner.message), /nested origin scope/);
  assert.throws(
    () => escaped(),
    (e) => e.name === 'CustodyRefusal',
  ); // escaped after settle
  assert.throws(
    () => h.readActivityOrigin(),
    (e) => e.name === 'CustodyRefusal',
  ); // never established
  await assert.rejects(
    h.sqlActivity(opts('gate', null, { extra: 1 }), ref),
    /options/,
  );
  await assert.rejects(h.sqlActivity(opts('gate'), ref, ref), /arity/);
  await assert.rejects(
    h.sqlActivity(opts('gate'), { operationId: MISSION, missionId: MISSION }),
    /scope mismatch/,
  );
  await assert.rejects(h.sqlActivity(opts('gate', 'bogus'), ref), /cross/);
});

test('sqlActivity: interleaved invocations keep invocation-local origin', async () => {
  const OP2 = '66666666-6666-4666-8666-666666666666';
  const seen = {};
  let release;
  const gate = new Promise((r) => (release = r));
  const h = sqlHarness({
    gate: async (ref) => {
      await gate;
      seen[ref.operationId] = h.readActivityOrigin();
    },
    prepare: async (ref) => {
      seen[`p${ref.operationId}`] = h.readActivityOrigin();
    },
  });
  const a = h.sqlActivity(opts('gate'), {
    operationId: OP,
    missionId: MISSION,
  });
  const b = h.sqlActivity(
    opts('prepare', 'isLocal', {
      snapshot: SQL_SNAP('prepare', {
        scope: { operationId: OP2, missionId: MISSION },
      }),
    }),
    { operationId: OP2, missionId: MISSION },
  );
  await b;
  release();
  await a;
  assert.equal(seen[OP].isLocal, false);
  assert.equal(seen[OP].activityType, 'gate');
  assert.equal(seen[`p${OP2}`].isLocal, true);
  assert.equal(seen[`p${OP2}`].activityType, 'prepare');
});

test('composeFixture: mixed/unknown admission refused before factories; sql composition has no native members', async () => {
  const { c } = controller({ suite: 'sql' });
  const adm = (suite) => ({ manifest: { suite } });
  await assert.rejects(
    composeFixture({ admission: adm('x'), db: {}, journal: {}, controller: c }),
    /unrecognized/,
  );
  await assert.rejects(
    composeFixture({
      admission: adm('sql'),
      db: {},
      namespaceAdmission: {},
      bundleReceipt: null,
      journal: {},
      controller: c,
    }),
    /mixed/,
  );
  await assert.rejects(
    composeFixture({
      admission: adm('transport'),
      db: {},
      journal: {},
      controller: c,
    }),
    /mixed/,
  );
  const comp = await composeFixture({
    admission: adm('sql'),
    db: { transaction: async () => undefined },
    journal: {},
    controller: c,
    scenarioId: 's1',
  });
  assert.equal(comp.relayOnce, null);
  assert.equal(comp.reconcileOnce, null);
  assert.equal(comp.host, null);
  assert.equal(comp.transport, null);
  assert.equal(typeof comp.sqlActivity, 'function');
  assert.deepEqual(comp.sqlRoute, SQL_ROUTE);
  const ctx = createScenarioContext({
    composition: comp,
    suite: 'sql',
    scenarioId: 's1',
    deadlineMs: 1,
    signal: null,
  });
  assert.equal(ctx.startProofRun, null);
  assert.equal(ctx.replaceWorker, null);
  assert.throws(() => ctx.check('x', false), /check failed: x/);
  ctx.check('ok', true);
  assert.equal(await ctx.withOperation(OP, 'm', async () => 5), 5);
});

test('composeFixture: native composition has no callable sqlActivity', async () => {
  const { c } = controller({ suite: 'recovery' });
  const comp = await composeFixture({
    admission: { manifest: { suite: 'recovery' } },
    db: { transaction: async () => undefined },
    namespaceAdmission: {
      id: '77777777-7777-4777-8777-777777777777',
      name: 'offscreen-agent-poc-ns',
      owner: {},
      host: null,
    },
    bundleReceipt: { bundleSha256: 'c'.repeat(64) },
    journal: {},
    controller: c,
  });
  assert.equal(comp.sqlActivity, null);
  assert.equal(comp.sqlRoute, null);
  assert.equal(typeof comp.relayOnce, 'function');
  assert.equal(typeof comp.reconcileOnce, 'function');
});

test('host.ts: provider credentials, wrong keys, non-normal bundle and overlapping start are refused', async () => {
  const hostMod = await import('../dist/workloads/narrative/host.js');
  const bundleMod = await import('../dist/workloads/narrative/build-bundle.js');
  const { ACTIVITY_IDS } =
    await import('../dist/workloads/narrative/activity-contract.js');
  const repoRoot = path.join(APP, '..', '..');
  const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
  })
    .toString()
    .trim();
  const built = await bundleMod.buildNormalBundle({ repoRoot, sourceSha });
  const bundle = bundleMod.verifyNormalBundle({
    repoRoot,
    sourceSha,
    built,
    offlineSourceTest: true,
  });
  const acts = Object.fromEntries(
    Object.keys(ACTIVITY_IDS).map((k) => [k, async () => 1]),
  );
  let started = 0;
  const host = {
    startWorker: async (o) => {
      started += 1;
      assert.equal(o.taskQueue, 'story-execution-fixture-e1-v1');
      assert.equal(o.maxConcurrentActivityTaskExecutions, 2);
      return { termination: Promise.resolve() };
    },
    stopWorker: async () => {},
  };
  const base = { host, bundle, activities: acts, env: {} };
  for (const name of [
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GOOGLE_API_KEY',
    'AI_GATEWAY_API_KEY',
  ])
    await assert.rejects(
      hostMod.startNormalGeneration({ ...base, env: { [name]: 'x' } }),
      /credentials/,
    );
  // benign names and empty values pass the credential check
  const ok = await hostMod.startNormalGeneration({
    ...base,
    env: { PATH: '/bin', OPENAI_API_KEY: '', KEYBOARD: 'x' },
  });
  await assert.rejects(hostMod.startNormalGeneration(base), /already live/);
  await ok.stop();
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- publish is deliberately omitted
  const { publish, ...fewer } = acts;
  await assert.rejects(
    hostMod.startNormalGeneration({ ...base, activities: fewer }),
    /keys mismatch/,
  );
  await assert.rejects(
    hostMod.startNormalGeneration({
      ...base,
      activities: { ...acts, extra: async () => 1 },
    }),
    /keys mismatch/,
  );
  await assert.rejects(
    hostMod.startNormalGeneration({ ...base, bundle: { ...bundle } }),
    /profile.mismatch/,
  );
  assert.equal(started, 1);
});

test('runner: authorization gate, fixed suite table, no automatic native execution', async () => {
  const adm = (suite, native) => ({
    manifest: { suite, authorization: { nativeNamespaceAndOwnedRuns: native } },
  });
  assert.throws(
    () =>
      assertAuthorizedRun({
        suite: 'sql',
        authorizeDisposable: false,
        admission: adm('sql'),
      }),
    /not authorized/,
  );
  assert.throws(
    () =>
      assertAuthorizedRun({
        suite: 'joint',
        authorizeDisposable: true,
        admission: adm('joint', false),
      }),
    /native authorization/,
  );
  assert.throws(
    () =>
      assertAuthorizedRun({
        suite: 'sql',
        authorizeDisposable: true,
        admission: adm('joint'),
      }),
    /suite mismatch/,
  );
  assert.throws(
    () =>
      assertAuthorizedRun({
        suite: '../evil',
        authorizeDisposable: true,
        admission: adm('sql'),
      }),
    /unknown suite/,
  );
  let built = 0;
  await assert.rejects(
    runAuthorized({
      suite: 'joint',
      authorizeDisposable: undefined,
      admission: adm('joint', true),
      run: async () => {},
      buildScenario: async () => {
        built += 1;
      },
    }),
    /not authorized/,
  );
  assert.equal(built, 0);
  const { c } = controller({ suite: 'sql' });
  let ran = 0;
  await runAuthorized({
    suite: 'sql',
    authorizeDisposable: true,
    admission: adm('sql'),
    run: async () => {
      ran += 1;
    },
    buildScenario: async () => ({ ctx: {}, controller: c, shutdown: null }),
  });
  assert.equal(ran, 1);
});

test('adapters: client adapter uses exact handles; lease adapter writes quiescent/unresolved in a temp dir', async () => {
  const calls = [];
  const client = {
    workflow: {
      start: async (type, o) => {
        calls.push(['start', type, o.workflowId, o.args]);
        return { firstExecutionRunId: RUN };
      },
      getHandle: (w, r, o) => ({
        describe: async () => ({
          workflowId: w,
          runId: r,
          type: 'T',
          status: { name: 'TERMINATED' },
        }),
        fetchHistory: async () => ({
          events: [
            {
              eventId: 1,
              eventType: 1,
              workflowExecutionStartedEventAttributes: {
                workflowType: { name: 'T' },
                taskQueue: { name: 'q' },
                firstExecutionRunId: RUN,
                originalExecutionRunId: RUN,
                input: {
                  payloads: [
                    {
                      metadata: { encoding: Buffer.from('json/plain') },
                      data: Buffer.from('[1,2]'),
                    },
                  ],
                },
              },
            },
          ],
        }),
        terminate: async (reason) =>
          calls.push(['terminate', w, r, o.followRuns, reason]),
        cancel: async () => calls.push(['cancel', w, r]),
      }),
    },
  };
  const a = createTemporalClientAdapter({ client });
  assert.deepEqual(
    await a.start({
      descriptor: { type: 'T', workflowId: 'w', queue: 'q' },
      args: [1, 2],
    }),
    { kind: 'accepted', runId: RUN },
  );
  assert.deepEqual(calls[0][3], [[1, 2]]);
  assert.deepEqual(await a.describe('w', RUN), {
    verified: true,
    status: 'terminated',
  });
  assert.equal((await a.describe('w2', RUN)).verified, false); // unstarted workflow: no original intent
  await a.terminate('w', RUN);
  assert.deepEqual(calls.at(-1), [
    'terminate',
    'w',
    RUN,
    false,
    'fixture-qualification-cleanup',
  ]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lease-'));
  try {
    fs.chmodSync(dir, 0o700);
    const file = path.join(dir, 'owner.json');
    fs.writeFileSync(
      file,
      JSON.stringify({ phase: 'admitted', runId: 'r' }) + '\n',
      { mode: 0o600 },
    );
    const lease = createLeaseAdapter({ leasePath: dir, uid: process.getuid() });
    await lease.markUnresolved(2);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
      phase: 'unresolved',
      runId: 'r',
      unresolved: 2,
    });
    await lease.markQuiescent();
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).phase, 'quiescent');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
