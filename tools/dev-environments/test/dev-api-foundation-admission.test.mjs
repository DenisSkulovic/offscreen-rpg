// API-E1-13 T04: combined Worker + API admission proof (CAPACITY 1-2,
// JOURNAL-CUSTODY 1). Real temp registries, slot locks and journal files;
// injected host/cluster/build/create traces; no cluster, network or child.
import assert from 'node:assert/strict';
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { admitAgentWorker } from '../src/application/dev-agent-startup.mjs';
import {
  admitApiFoundation,
  admitOptionalRolePair,
  defaultObserveWorkerSubmissionReceipts,
  planApiFoundationSelection,
  reserveOptionalRolePair,
  rollbackFirstPairedIntent,
} from '../src/application/dev-api-foundation-startup.mjs';
import { apiJournalPath, computeApiJournalCheckpoint, verifyApiJournal } from '../src/application/dev-api-foundation-journal.mjs';
import { environmentSessionRoot } from '../src/domain/dev-environment-session.mjs';
import {
  acquireSlotOperationLock,
  compareAndWriteAgentWorker,
  compareAndWriteApiFoundation,
  compareAndWriteOptionalRoles,
  readAgentWorkerRecord,
  readApiFoundationRecord,
  readExistingRegistryV2,
  registryFilePath,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const API_UID = '33333333-3333-4333-8333-333333333333';
const OTHER_UID = '66666666-6666-4666-8666-666666666666';
const MIB = 1024;
const FLOOR = 4 * 1024 * MIB;
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const sha = (c) => `sha256:${c.repeat(64)}`;
const nodesFor = (digest) => Object.fromEntries(NODES.map((n) => [n, { configId: sha('c'), manifestDigest: sha('d'), targetDigest: digest }]));
const AGENT_FP = 'a'.repeat(64);
const API_FP = 'b'.repeat(64);
const WORKER_RECEIPT = { ref: `offscreen-dev-workspace:agent-${AGENT_FP}`, fingerprint: AGENT_FP, digest: sha('e'), bundleSha256: '9'.repeat(64), nodes: nodesFor(sha('e')) };
const API_RECEIPT = { ref: `offscreen-dev-workspace:api-foundation-${API_FP}`, fingerprint: API_FP, digest: sha('f'), nodes: nodesFor(sha('f')) };
const API_RECEIPT_2 = { ...API_RECEIPT, fingerprint: 'c'.repeat(64), ref: `offscreen-dev-workspace:api-foundation-${'c'.repeat(64)}` };
const WORKER_RECEIPT_2 = { ...WORKER_RECEIPT, fingerprint: 'd'.repeat(64), ref: `offscreen-dev-workspace:agent-${'d'.repeat(64)}` };
const SEL = Object.freeze({ enabled: true, replicas: 1, memoryProfile: 'lean' });
const bigNode = (name, mem = '32Gi', pods = '110') => ({ metadata: { name }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '16', memory: mem, pods } } });
const AMPLE = { ok: true, nodes: NODES.map((n) => bigNode(n)), pods: [] };

// ---------------------------------------------------------------- harness

function makeEnv() {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-admission-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  const owner = (n) => ({
    slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
    ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
    processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null,
  });
  writeRegistry(root, {
    version: 2, nextSequence: 4,
    environmentsById: { 'dev-1': owner(1), 'dev-2': owner(2), 'dev-3': owner(3) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2', '/canonical/checkout-3': 'dev-3' },
  });
  const locks = [];
  return {
    base, root, locks,
    bytes: () => readFileSync(registryFilePath(root)),
    journalPath: (slot = 'dev-1') => apiJournalPath(root, slot),
    cleanup() {
      for (const l of locks) { try { l.release(); } catch { /* already released */ } }
      try { chmodSync(join(environmentSessionRoot(root), 'api-foundation-receipts'), 0o700); } catch { /* absent */ }
      rmSync(base, { recursive: true, force: true });
    },
  };
}

const dep = (name, uid, ns, slot, replicas = 0, labels = {}) => ({
  kind: 'Deployment', apiVersion: 'apps/v1',
  metadata: { name, namespace: ns, uid, labels: { 'offscreen.dev/slot': slot, 'offscreen.dev/owner': 'offscreen-dev', ...labels } },
  spec: { replicas },
});

/** One slot's complete injected dependency set over the shared real registry. */
function slotDeps(env, slotId, opts = {}) {
  const n = slotId.slice(-1);
  const ns = `offscreen-dev-${n}`;
  for (const old of env.locks.filter((l) => l.slotId === slotId)) { try { old.release(); } catch { /* released */ } }
  const lock = acquireSlotOperationLock({ registryRoot: env.root, slotId, tryOnly: true });
  env.locks.push(lock);
  const trace = [];
  const world = { worker: opts.worker ?? null, api: opts.api ?? null };
  let ids = 0;
  const mem = () => (typeof opts.mem === 'function' ? opts.mem() : opts.mem);
  const deps = {
    registryRoot: env.root, slotId, slotLock: lock,
    lockHeld: () => lock.isHeld(),
    newId: () => { trace.push('newId'); ids += 1; return `aaaaaaaa-aaaa-4aaa-8aaa-${n}${String(ids + (opts.idBase ?? 0)).padStart(11, '0')}`; },
    observeNamespace: async (name, id) => ({ ok: true, namespace: name, id }),
    readMemAvailableKib: async () => mem(),
    readMemAvailableKibSync: opts.syncMem ?? (() => mem()),
    readOtherReservedMiB: async () => 0, // deliberately stale pre-check view
    observeCluster: async () => { trace.push('cluster'); return opts.cluster ?? AMPLE; },
    observeOptional: async () => ({ ok: true, deployment: world.worker, pods: [] }),
    observeApiOptional: async () => (opts.observeApi ? opts.observeApi(world) : { ok: true, deployment: world.api, pods: [] }),
    cas: (args) => {
      trace.push(`cas:worker:${args.next?.phase ?? 'absent'}`);
      return compareAndWriteAgentWorker({ registryRoot: env.root, slotId, slotLock: lock, ...args });
    },
    casPaired: (args) => {
      trace.push(`cas:paired:${args.nextAgent?.phase ?? 'absent'}/${args.nextApi?.phase ?? 'absent'}`);
      if (opts.pairedFail) throw Object.assign(new Error('injected'), { id: 'registry-write-failed' });
      return compareAndWriteOptionalRoles({ registryRoot: env.root, slotId, lockHandle: lock, ...args });
    },
    casApi: (args) => {
      trace.push(`cas:api:${args.next?.phase ?? 'absent'}`);
      if (opts.casApiFail?.(args.next)) throw Object.assign(new Error('injected'), { id: 'registry-write-failed' });
      return compareAndWriteApiFoundation({ registryRoot: env.root, slotId, slotLock: lock, ...args });
    },
    readRoleRecords: () => ({ agentWorker: readAgentWorkerRecord(env.root, slotId), apiFoundation: readApiFoundationRecord(env.root, slotId) }),
    buildArtifact: async () => { trace.push('build-worker'); if (opts.buildWorker) return opts.buildWorker(); return structuredClone(WORKER_RECEIPT); },
    buildApiArtifact: async () => { trace.push('build-api'); if (opts.buildApi) return opts.buildApi(); return structuredClone(API_RECEIPT); },
    renderAgentDocument: ({ replicas }) => dep('agent-worker', WORKER_UID, ns, slotId, replicas),
    renderApiDocument: ({ replicas }) => dep('api-foundation', API_UID, ns, slotId, replicas, { app: 'api-foundation' }),
    createDeployment: async () => {
      trace.push('create-worker');
      world.worker = dep('agent-worker', WORKER_UID, ns, slotId);
      return { status: 0, stdout: JSON.stringify(world.worker) };
    },
    createApiDeployment: async (_ns, doc) => {
      trace.push('create-api');
      if (opts.createApi) return opts.createApi(world, ns, slotId, doc);
      world.api = dep('api-foundation', API_UID, ns, slotId, 0, { app: 'api-foundation' });
      return { status: 0, stdout: JSON.stringify(world.api) };
    },
    writeApiManifest: (manifest) => { trace.push('manifest'); return join(env.base, `${slotId}-api.json`); },
    observeWorkerSubmissionReceipts: opts.receipts ?? (() => ({ ok: true, count: 0 })),
  };
  const ctx = {
    record: { slotId, worktreePath: `/canonical/checkout-${n}`, namespace: ns },
    projected: { namespaceUid: NS_UID },
    temporal: { id: TEMPORAL_ID, namespace: ns },
  };
  const plan = { mode: 'select', selection: { ...SEL }, retained: opts.retained ?? null };
  const builds = () => trace.filter((t) => t.startsWith('build-')).length;
  const creates = () => trace.filter((t) => t.startsWith('create-')).length;
  return { deps, ctx, plan, trace, world, lock, builds, creates, ns };
}

const mem = (extraMiB) => FLOOR + extraMiB * MIB;
const apiSel = (replicas) => ({ enabled: true, replicas });
const workerOnly = (s) => ({ ...s.plan, selection: { ...SEL } });
const ids = (r) => r.refusals?.map((x) => x.id);
const withEnv = async (fn) => { const env = makeEnv(); try { return await fn(env); } finally { env.cleanup(); } };
const journalBytes = (env, slot = 'dev-1') => readFileSync(env.journalPath(slot));
/** Subsequence of the ordered effect events of interest. */
const pick = (trace) => trace.filter((t) => /^(build-|create-|cas:|manifest)/.test(t));

async function fullPair(s, replicas = 1) {
  const pair = await admitOptionalRolePair(s.plan, apiSel(replicas), s.ctx, s.deps);
  assert.equal(pair.ok, true, JSON.stringify(pair));
  const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
  return { pair, api };
}

/** Run a fresh success, then park both roles in the registry (retained verified-zero lane). */
async function makeRetainedLane(env, opts = {}) {
  const first = slotDeps(env, 'dev-1', opts);
  const { api } = await fullPair(first);
  assert.equal(api.ok, true, JSON.stringify(api));
  const snap = readExistingRegistryV2(env.root);
  const rec = snap.environmentsById['dev-1'];
  rec.agentWorker = { ...rec.agentWorker, phase: 'parked', desiredReplicas: 0 };
  rec.apiFoundation = { ...rec.apiFoundation, phase: 'parked', desiredReplicas: 0 };
  writeRegistry(env.root, snap);
  first.lock.release();
  const retained = readAgentWorkerRecord(env.root, 'dev-1');
  const second = slotDeps(env, 'dev-1', { ...opts, retained, worker: first.world.worker, api: first.world.api });
  return { second, retained, parkedApi: readApiFoundationRecord(env.root, 'dev-1') };
}

// ================================================================ ordering

test('fresh pair: header first, ONE paired prepare CAS before any build; ordered Worker then API effects', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const reserved = await reserveOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(reserved.ok, true, JSON.stringify(reserved));
    assert.deepEqual(pick(s.trace), ['cas:paired:prepare-pending/prepare-pending']); // no build/create yet
    const header = journalBytes(env);
    assert.equal(header.toString('utf8').split('\n').length, 2); // header + trailing LF only
    const w = readAgentWorkerRecord(env.root, 'dev-1');
    const a = readApiFoundationRecord(env.root, 'dev-1');
    assert.equal(w.phase, 'prepare-pending');
    assert.equal(a.phase, 'prepare-pending');
    assert.equal(a.journal.records, 1);
    assert.equal(a.createAttemptId, JSON.parse(header.toString('utf8').split('\n')[0]).createAttemptId);
    assert.notEqual(a.createAttemptId, w.createAttemptId);
  });
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const { api } = await fullPair(s, 3);
    assert.equal(api.ok, true, JSON.stringify(api));
    assert.deepEqual(pick(s.trace), [
      'cas:paired:prepare-pending/prepare-pending',
      'build-worker', 'cas:worker:create-pending', 'create-worker', 'cas:worker:activation-pending',
      'build-api', 'cas:api:create-pending', 'create-api', 'manifest', 'cas:api:activation-pending',
    ]);
    assert.equal(s.creates(), 2);
    assert.equal(api.apiFoundation.record.phase, 'activation-pending');
    assert.equal(api.apiFoundation.deploymentUid, API_UID);
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').deploymentUid, API_UID);
    assert.equal(readAgentWorkerRecord(env.root, 'dev-1').phase, 'activation-pending');
    // Both created at zero: only the API Deployment doc rendered at zero for create.
    assert.equal(s.world.api.spec.replicas, 0);
  });
});

test('paired path never reserves the Worker twice (no second Worker prepare CAS)', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    await fullPair(s);
    assert.equal(s.trace.filter((t) => t === 'cas:worker:prepare-pending').length, 0);
    assert.equal(s.trace.filter((t) => t.startsWith('cas:paired')).length, 1);
  });
});

test('no bulk create: neither optional role is created by an unselected or refused path', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(100) }); // too little for the pair
    const r = await admitOptionalRolePair(s.plan, apiSel(3), s.ctx, s.deps);
    assert.equal(r.ok, false);
    assert.equal(s.creates(), 0);
    assert.equal(planApiFoundationSelection(undefined).mode, 'none');
    assert.equal(planApiFoundationSelection({ enabled: true, replicas: 2 }).refusal.id, 'api-foundation-retired');
    assert.equal(planApiFoundationSelection({ enabled: true }).refusal.id, 'api-foundation-retired');
    assert.equal(planApiFoundationSelection({ enabled: false, replicas: 1 }).refusal.id, 'api-foundation-selection');
  });
});

// ================================================================ capacity

test('individually fit but combined refuses: no header, no registry write, no build', async () => {
  await withEnv(async (env) => {
    // Worker lean 512 and API x3 768 each fit in 1000 alone; 1280 combined does not.
    const s = slotDeps(env, 'dev-1', { mem: mem(1000) });
    const before = env.bytes();
    const r = await admitOptionalRolePair(s.plan, apiSel(3), s.ctx, s.deps);
    assert.equal(r.ok, false);
    assert.equal(ids(r)[0], 'capacity-host');
    assert.equal(s.builds() + s.creates(), 0);
    assert.ok(env.bytes().equals(before));
    assert.equal(existsSync(env.journalPath()), false);
    const workerAlone = slotDeps(env, 'dev-1', { mem: mem(1000), idBase: 50 });
    assert.equal((await reserveOptionalRolePair(workerAlone.plan, apiSel(1), workerAlone.ctx, workerAlone.deps)).ok, true); // 768 fits
  });
});

test('competing slots, paired reserves first: Worker-only loser refused by the locked snapshot; zero loser build/create; registry bytes unchanged', async () => {
  await withEnv(async (env) => {
    const m = mem(1400);
    const paired = slotDeps(env, 'dev-1', { mem: m });
    const loser = slotDeps(env, 'dev-2', { mem: m });
    assert.equal((await reserveOptionalRolePair(paired.plan, apiSel(3), paired.ctx, paired.deps)).ok, true);
    const before = env.bytes();
    const r = await admitAgentWorker(workerOnly(loser), loser.ctx, loser.deps);
    assert.deepEqual(ids(r), ['agent-worker-capacity']);
    assert.match(r.refusals[0].detail, /capacity-host/);
    assert.equal(loser.builds() + loser.creates(), 0);
    assert.ok(env.bytes().equals(before), 'byte-identical registry');
    assert.equal(readAgentWorkerRecord(env.root, 'dev-2'), null);
    // Exact pending sum = Worker 512 + API 3*256; loser needs 512 more than 1400.
    const snap = readExistingRegistryV2(env.root);
    const { sumOtherReservedMiB } = await import('../src/application/dev-agent-startup.mjs');
    assert.equal(sumOtherReservedMiB(snap, 'dev-2'), 512 + 768);
    assert.equal(sumOtherReservedMiB(snap, 'dev-1'), 0);
    // The paired winner continues to build and is never refused by its own reservation.
    const w = await admitAgentWorker(paired.plan, paired.ctx, paired.deps, { reservedWorker: readAgentWorkerRecord(env.root, 'dev-1'), apiReplicas: 3 });
    assert.equal(w.ok, true, JSON.stringify(w));
  });
});

test('competing slots, Worker-only reserves first: paired loser refused; header retained, zero build/create, registry bytes unchanged', async () => {
  await withEnv(async (env) => {
    const m = mem(1400);
    const first = slotDeps(env, 'dev-2', { mem: m, buildWorker: () => { throw Object.assign(new Error('hold'), { id: 'hold' }); } });
    const loser = slotDeps(env, 'dev-1', { mem: m });
    const held = await admitAgentWorker(workerOnly(first), first.ctx, first.deps);
    assert.equal(ids(held)[0], 'agent-artifact'); // held after prepare, before create
    assert.equal(readAgentWorkerRecord(env.root, 'dev-2').phase, 'prepare-pending');
    const before = env.bytes();
    const r = await reserveOptionalRolePair(loser.plan, apiSel(3), loser.ctx, loser.deps);
    assert.deepEqual(ids(r), ['agent-worker-capacity']);
    assert.equal(loser.builds() + loser.creates(), 0);
    assert.ok(env.bytes().equals(before), 'byte-identical registry');
    assert.equal(readAgentWorkerRecord(env.root, 'dev-1'), null);
    assert.equal(readApiFoundationRecord(env.root, 'dev-1'), null);
    assert.equal(loser.trace.some((t) => t.startsWith('cas:paired')), true); // judged inside the locked CAS
    assert.equal(first.builds(), 1);
    assert.equal(first.creates(), 0);
    // Header was created before the CAS and is retained untouched for later exact reuse.
    assert.equal(existsSync(env.journalPath()), true);
  });
});

test('API contribution is decisive: Worker-only sums would admit the loser; with enough memory both are admitted', async () => {
  await withEnv(async (env) => {
    // 1 API replica: paired 768; Worker-only loser 512; sum 1280 > 1100 while 512+512 would fit.
    const m = mem(1100);
    const paired = slotDeps(env, 'dev-1', { mem: m });
    const loser = slotDeps(env, 'dev-2', { mem: m });
    assert.equal((await reserveOptionalRolePair(paired.plan, apiSel(1), paired.ctx, paired.deps)).ok, true);
    assert.deepEqual(ids(await admitAgentWorker(workerOnly(loser), loser.ctx, loser.deps)), ['agent-worker-capacity']);
  });
  await withEnv(async (env) => {
    const m = mem(1792);
    const paired = slotDeps(env, 'dev-1', { mem: m });
    const other = slotDeps(env, 'dev-2', { mem: m, buildWorker: () => { throw Object.assign(new Error('hold'), { id: 'hold' }); } });
    assert.equal((await reserveOptionalRolePair(paired.plan, apiSel(3), paired.ctx, paired.deps)).ok, true);
    assert.equal(ids(await admitAgentWorker(workerOnly(other), other.ctx, other.deps))[0], 'agent-artifact'); // admitted, held at build
    assert.equal(readAgentWorkerRecord(env.root, 'dev-2').phase, 'prepare-pending');
  });
});

test('atomic predicate: unreadable or asynchronous MemAvailable at the CAS refuses with a retained header and no registry write', async () => {
  for (const syncMem of [() => Number.NaN, () => { throw new Error('EACCES'); }, async () => mem(5000)]) {
    await withEnv(async (env) => {
      const s = slotDeps(env, 'dev-1', { mem: mem(5000), syncMem });
      const before = env.bytes();
      const r = await reserveOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
      assert.equal(r.ok, false);
      assert.equal(ids(r)[0], 'agent-worker-capacity');
      assert.ok(env.bytes().equals(before));
      assert.equal(s.builds() + s.creates(), 0);
    });
  }
});

test('first-fit Worker-then-API placement refuses when only the aggregate would fit (no write, no header)', async () => {
  await withEnv(async (env) => {
    // Two nodes of 320Mi: aggregate 640Mi = Worker 256 + 3 x 128; first-fit strands the third API Pod.
    const cluster = { ok: true, nodes: [bigNode(NODES[0], '320Mi'), bigNode(NODES[1], '320Mi')], pods: [] };
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), cluster });
    const before = env.bytes();
    const r = await admitOptionalRolePair(s.plan, apiSel(3), s.ctx, s.deps);
    assert.deepEqual(ids(r), ['capacity-nodes']);
    assert.ok(env.bytes().equals(before));
    assert.equal(existsSync(env.journalPath()), false);
    assert.equal(s.builds() + s.creates(), 0);
    // One API replica fits the same nodes.
    const ok = slotDeps(env, 'dev-1', { mem: mem(5000), cluster, idBase: 10 });
    assert.equal((await reserveOptionalRolePair(ok.plan, apiSel(1), ok.ctx, ok.deps)).ok, true);
  });
});

test('nonterminal Pod init/overhead requests and pod-slot exhaustion are counted; terminal Pods are not', async () => {
  const pod = (name, node, spec, phase = 'Running') => ({ metadata: { name }, spec: { nodeName: node, ...spec }, status: { phase } });
  const c = (mem) => ({ name: 'c', resources: { requests: { cpu: '10m', memory: mem } } });
  const single = (extra = {}, allocatable = {}) => ({ ok: true, nodes: [{ ...bigNode(NODES[0], '640Mi'), status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '16', memory: '640Mi', pods: '110', ...allocatable } } }, { ...bigNode(NODES[1]), status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '1m', memory: '1Mi', pods: '0' } } }], pods: [], ...extra });
  const attempt = async (cluster, replicas = 1) => withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), cluster });
    const before = env.bytes();
    const r = await admitOptionalRolePair(s.plan, apiSel(replicas), s.ctx, s.deps);
    if (!r.ok) { assert.ok(env.bytes().equals(before)); assert.equal(existsSync(env.journalPath()), false); }
    return r.ok ? 'ok' : ids(r)[0];
  });
  // 640Mi node, Worker 256 + API 128 = 384 needed.
  assert.equal(await attempt(single()), 'ok');
  assert.equal(await attempt(single({ pods: [pod('big', NODES[0], { containers: [c('128Mi')], initContainers: [{ name: 'i', resources: { requests: { memory: '384Mi' } } }] })] })), 'capacity-nodes'); // init max 384 -> 256 free
  assert.equal(await attempt(single({ pods: [pod('oh', NODES[0], { containers: [c('128Mi')], overhead: { memory: '256Mi' } })] })), 'capacity-nodes'); // 384 used
  assert.equal(await attempt(single({ pods: [pod('done', NODES[0], { containers: [c('600Mi')] }, 'Succeeded'), pod('dead', NODES[0], { containers: [c('600Mi')] }, 'Failed')] })), 'ok');
  assert.equal(await attempt(single({ pods: [pod('run', NODES[0], { containers: [c('600Mi')] }, 'Pending')] })), 'capacity-nodes'); // nonterminal Pending counts
  assert.equal(await attempt(single({ pods: [pod('p1', NODES[0], { containers: [c('1Mi')] })] }, { pods: '2' })), 'capacity-nodes'); // 1 free slot, needs 2
  assert.equal(await attempt(single({}, { pods: '2' })), 'ok');
  assert.equal(await attempt({ ok: false }), 'capacity-unknown');
});

// ================================================================ failure custody

test('second role failure after Worker ack: Worker activation-pending and API prepare-pending retained, workloadsTouched, no API create', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), buildApi: () => { throw Object.assign(new Error('x'), { id: 'boom' }); } });
    const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(pair.ok, true);
    assert.equal(pair.workloadsTouched, true);
    const header = journalBytes(env);
    const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
    assert.equal(api.ok, false);
    assert.equal(api.workloadsTouched, true);
    assert.equal(api.apiPending, 'prepare-pending');
    assert.equal(ids(api)[0], 'api-artifact');
    assert.equal(s.trace.includes('create-api'), false);
    assert.equal(readAgentWorkerRecord(env.root, 'dev-1').phase, 'activation-pending');
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').phase, 'prepare-pending');
    assert.ok(journalBytes(env).equals(header));
    assert.equal(s.world.worker.spec.replicas, 0); // Worker created at zero, untouched
  });
});

test('Worker failure after paired reservation retains both pending records and builds no API', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), buildWorker: () => { throw Object.assign(new Error('x'), { id: 'boom' }); } });
    const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(pair.ok, false);
    assert.equal(ids(pair)[0], 'agent-artifact');
    assert.equal(pair.reserved.agentWorker.phase, 'prepare-pending');
    assert.equal(pair.reserved.apiFoundation.phase, 'prepare-pending');
    assert.equal(readAgentWorkerRecord(env.root, 'dev-1').phase, 'prepare-pending');
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').phase, 'prepare-pending');
    assert.equal(s.builds(), 1);
    assert.equal(s.trace.includes('build-api') || s.trace.includes('create-api'), false);
  });
});

test('pre-effect rollback: header-only first intent returns to absent, header retained and exactly reused', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const r = await reserveOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(r.ok, true);
    const header = journalBytes(env);
    const ino = statSync(env.journalPath()).ino;
    const attempt = r.apiFoundation.createAttemptId;
    const rb = await rollbackFirstPairedIntent(s.ctx, s.deps);
    assert.equal(rb.ok, true, JSON.stringify(rb));
    assert.equal(rb.rolledBack, true);
    assert.equal(readAgentWorkerRecord(env.root, 'dev-1'), null);
    assert.equal(readApiFoundationRecord(env.root, 'dev-1'), null);
    assert.ok(journalBytes(env).equals(header), 'header retained, never removed');
    assert.equal(statSync(env.journalPath()).ino, ino);
    // A later fresh attempt reuses the exact header (attemptId and inode), never overwrites it.
    const again = slotDeps(env, 'dev-1', { mem: mem(5000), idBase: 100 });
    const r2 = await reserveOptionalRolePair(again.plan, apiSel(1), again.ctx, again.deps);
    assert.equal(r2.ok, true, JSON.stringify(r2));
    assert.equal(r2.apiFoundation.createAttemptId, attempt);
    assert.equal(statSync(env.journalPath()).ino, ino);
    assert.ok(journalBytes(env).equals(header));
  });
});

test('rollback refuses (pending custody retained) on any effect evidence: resource, receipts, unknown, non-fresh records', async () => {
  const cases = {
    'api resource exists': (o) => ({ ...o, api: dep('api-foundation', API_UID, 'offscreen-dev-1', 'dev-1', 0, { app: 'api-foundation' }) }),
    'worker resource exists': (o) => ({ ...o, worker: dep('agent-worker', WORKER_UID, 'offscreen-dev-1', 'dev-1') }),
    'receipts non-empty': (o) => ({ ...o, receipts: () => ({ ok: true, count: 1 }) }),
    'receipts unknown': (o) => ({ ...o, receipts: () => ({ ok: false }) }),
    'api inventory unreadable': (o) => ({ ...o, observeApi: () => ({ ok: false }) }),
  };
  for (const [name, tweak] of Object.entries(cases)) {
    await withEnv(async (env) => {
      const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
      assert.equal((await reserveOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps)).ok, true);
      const t = slotDeps(env, 'dev-1', tweak({ mem: mem(5000) }));
      s.lock.release();
      const before = env.bytes();
      const rb = await rollbackFirstPairedIntent(t.ctx, t.deps);
      assert.equal(rb.ok, false, name);
      assert.equal(ids(rb)[0], 'api-rollback-refused', name);
      assert.ok(env.bytes().equals(before), name);
      assert.equal(readApiFoundationRecord(env.root, 'dev-1').phase, 'prepare-pending', name);
    });
  }
  // After the Worker was created (activation-pending) rollback is never available.
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), buildApi: () => { throw new Error('x'); } });
    await fullPair(s);
    const before = env.bytes();
    const rb = await rollbackFirstPairedIntent(s.ctx, s.deps);
    assert.equal(ids(rb)[0], 'api-rollback-refused');
    assert.ok(env.bytes().equals(before));
  });
});

test('lost create: create-pending retained, exactly one create, no retry, adoption, scale or rollback', async () => {
  const lost = [
    ['throws', () => { throw new Error('connection reset'); }],
    ['null', () => null],
    ['nonzero status', () => ({ status: 1, stdout: '' })],
    ['signal', () => ({ status: null, signal: 'SIGTERM', stdout: '' })],
    ['error', () => ({ status: 0, error: new Error('x'), stdout: '' })],
  ];
  for (const [name, createApi] of lost) {
    await withEnv(async (env) => {
      const s = slotDeps(env, 'dev-1', { mem: mem(5000), createApi });
      const { api } = await fullPair(s);
      assert.equal(api.ok, false, name);
      assert.equal(api.apiPending, 'create-pending', name);
      assert.equal(api.workloadsTouched, true);
      assert.equal(ids(api)[0], 'api-create-ambiguous', name);
      assert.equal(s.trace.filter((t) => t === 'create-api').length, 1, name);
      const rec = readApiFoundationRecord(env.root, 'dev-1');
      assert.equal(rec.phase, 'create-pending', name);
      assert.equal(rec.deploymentUid, null);
      assert.ok(rec.binding && rec.workerBinding);
      assert.equal(s.trace.includes('manifest'), false);
      assert.equal(s.trace.includes('cas:api:activation-pending'), false);
      // A repeat entry finds a stale/non-prepare pair: refuses without a second create or rollback.
      const before = env.bytes();
      const pair = { ok: true, agentWorker: { record: readAgentWorkerRecord(env.root, 'dev-1'), deploymentUid: WORKER_UID, binding: WORKER_RECEIPT }, apiFoundation: rec, reserved: { apiReplicas: 1 } };
      const again = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
      assert.equal(again.ok, false, name);
      assert.equal(s.trace.filter((t) => t === 'create-api').length, 1, name);
      assert.ok(env.bytes().equals(before), name);
      const rb = await rollbackFirstPairedIntent(s.ctx, s.deps);
      assert.equal(ids(rb)[0], 'api-rollback-refused');
      assert.equal(s.world.api === null || s.world.api.spec.replicas === 0, true); // never scaled
    });
  }
});

test('wrong returned UID, wrong identity or malformed create response stay create-pending with one create', async () => {
  const dep1 = (over = {}) => ({ ...dep('api-foundation', API_UID, 'offscreen-dev-1', 'dev-1', 0, { app: 'api-foundation' }), ...over });
  const meta = (m) => ({ ...dep1().metadata, ...m });
  const responses = {
    'not json': () => ({ status: 0, stdout: 'created' }),
    'non-uuid uid': () => ({ status: 0, stdout: JSON.stringify(dep1({ metadata: meta({ uid: 'abc' }) })) }),
    'wrong name': () => ({ status: 0, stdout: JSON.stringify(dep1({ metadata: meta({ name: 'agent-worker' }) })) }),
    'wrong namespace': () => ({ status: 0, stdout: JSON.stringify(dep1({ metadata: meta({ namespace: 'offscreen-dev-2' }) })) }),
    'foreign slot label': () => ({ status: 0, stdout: JSON.stringify(dep1({ metadata: meta({ labels: { 'offscreen.dev/slot': 'dev-2', 'offscreen.dev/owner': 'offscreen-dev' } }) })) }),
    'nonzero replicas': () => ({ status: 0, stdout: JSON.stringify(dep1({ spec: { replicas: 1 } })) }),
    'wrong kind': () => ({ status: 0, stdout: JSON.stringify(dep1({ kind: 'StatefulSet' })) }),
  };
  for (const [name, resp] of Object.entries(responses)) {
    await withEnv(async (env) => {
      const s = slotDeps(env, 'dev-1', { mem: mem(5000), createApi: (world) => { world.api = dep1(); return resp(); } });
      const { api } = await fullPair(s);
      assert.equal(api.ok, false, name);
      assert.equal(api.apiPending, 'create-pending', name);
      assert.equal(s.trace.filter((t) => t === 'create-api').length, 1, name);
      assert.equal(readApiFoundationRecord(env.root, 'dev-1').phase, 'create-pending', name);
      assert.equal(readApiFoundationRecord(env.root, 'dev-1').deploymentUid, null, name);
    });
  }
  // Valid response but the readback is a different UID (replaced/foreign): never acknowledged.
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', {
      mem: mem(5000),
      createApi: (world) => { world.api = dep('api-foundation', OTHER_UID, 'offscreen-dev-1', 'dev-1', 0, { app: 'api-foundation' }); return { status: 0, stdout: JSON.stringify(dep1()) }; },
    });
    const { api } = await fullPair(s);
    assert.equal(api.apiPending, 'create-pending');
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').deploymentUid, null);
    assert.equal(s.trace.filter((t) => t === 'create-api').length, 1);
  });
  // Readback shows replicas, Pods, or unreadable.
  for (const mut of [(w) => { w.api.spec.replicas = 1; return { ok: true, deployment: w.api, pods: [] }; }, (w) => ({ ok: true, deployment: w.api, pods: [{}] }), () => ({ ok: false })]) {
    await withEnv(async (env) => {
      let created = false;
      const s = slotDeps(env, 'dev-1', {
        mem: mem(5000),
        observeApi: (w) => (created ? mut(w) : { ok: true, deployment: w.api, pods: [] }),
        createApi: (world) => { created = true; world.api = dep1(); return { status: 0, stdout: JSON.stringify(dep1()) }; },
      });
      const { api } = await fullPair(s);
      assert.equal(api.apiPending, 'create-pending');
      assert.equal(s.trace.filter((t) => t === 'create-api').length, 1);
    });
  }
});

test('create-pending persistence failure: no API create is issued and prepare-pending is retained', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), casApiFail: (next) => next?.phase === 'create-pending' });
    const { api } = await fullPair(s);
    assert.equal(api.ok, false);
    assert.equal(api.apiPending, 'prepare-pending');
    assert.equal(s.trace.includes('create-api'), false);
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').phase, 'prepare-pending');
  });
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000), casApiFail: (next) => next?.phase === 'activation-pending' });
    const { api } = await fullPair(s);
    assert.equal(api.ok, false);
    assert.equal(api.apiPending, 'create-pending');
    assert.equal(s.trace.filter((t) => t === 'create-api').length, 1);
    assert.equal(readApiFoundationRecord(env.root, 'dev-1').deploymentUid, null);
  });
});

// ================================================================ retained lane

test('retained verified-zero lane: exact same artifacts reactivate with no create and no new header', async () => {
  await withEnv(async (env) => {
    const { second, retained, parkedApi } = await makeRetainedLane(env, { mem: mem(5000) });
    const header = journalBytes(env);
    const pair = await admitOptionalRolePair({ ...second.plan, retained }, apiSel(1), second.ctx, second.deps);
    assert.equal(pair.ok, true, JSON.stringify(pair));
    assert.equal(pair.mode, 'retained');
    const api = await admitApiFoundation({ ...second.plan, retained }, second.ctx, second.deps, pair);
    assert.equal(api.ok, true, JSON.stringify(api));
    assert.equal(second.creates(), 0);
    assert.equal(api.apiFoundation.deploymentUid, parkedApi.deploymentUid);
    assert.ok(journalBytes(env).equals(header));
  });
});

test('retained lane refuses: changed API artifact, changed Worker artifact (no create, frozen binding retained)', async () => {
  await withEnv(async (env) => {
    const { second, retained } = await makeRetainedLane(env, { mem: mem(5000) });
    second.deps.buildApiArtifact = async () => { second.trace.push('build-api'); return structuredClone(API_RECEIPT_2); };
    const plan = { ...second.plan, retained };
    const pair = await admitOptionalRolePair(plan, apiSel(1), second.ctx, second.deps);
    assert.equal(pair.ok, true);
    const api = await admitApiFoundation(plan, second.ctx, second.deps, pair);
    assert.equal(api.ok, false);
    assert.equal(ids(api)[0], 'api-artifact-changed');
    assert.equal(api.apiPending, 'prepare-pending');
    assert.equal(second.creates(), 0);
    assert.deepEqual(readApiFoundationRecord(env.root, 'dev-1').binding, API_RECEIPT);
  });
  await withEnv(async (env) => {
    const { second, retained } = await makeRetainedLane(env, { mem: mem(5000) });
    second.deps.buildArtifact = async () => { second.trace.push('build-worker'); return structuredClone(WORKER_RECEIPT_2); };
    const pair = await admitOptionalRolePair({ ...second.plan, retained }, apiSel(1), second.ctx, second.deps);
    assert.equal(pair.ok, false);
    assert.equal(ids(pair)[0], 'agent-artifact-changed');
    assert.equal(second.trace.includes('build-api'), false);
    assert.equal(second.creates(), 0);
    assert.equal(pair.reserved.apiFoundation.phase, 'prepare-pending'); // pair custody retained
  });
});

test('unknown retained zero refuses before any mutation: unreadable, replaced UID, scaled, Pods, missing', async () => {
  const mutations = {
    unreadable: (s) => { s.deps.observeApiOptional = async () => ({ ok: false }); },
    'worker unreadable': (s) => { s.deps.observeOptional = async () => ({ ok: false }); },
    'api replaced uid': (s) => { s.world.api = dep('api-foundation', OTHER_UID, s.ns, 'dev-1', 0, { app: 'api-foundation' }); },
    'api scaled': (s) => { s.world.api = { ...s.world.api, spec: { replicas: 1 } }; },
    'api missing': (s) => { s.world.api = null; },
    'worker replaced uid': (s) => { s.world.worker = dep('agent-worker', OTHER_UID, s.ns, 'dev-1'); },
    'api pods': (s) => { s.deps.observeApiOptional = async () => ({ ok: true, deployment: s.world.api, pods: [{}] }); },
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    await withEnv(async (env) => {
      const { second, retained } = await makeRetainedLane(env, { mem: mem(5000) });
      mutate(second);
      const before = env.bytes();
      const r = await admitOptionalRolePair({ ...second.plan, retained }, apiSel(1), second.ctx, second.deps);
      assert.equal(r.ok, false, name);
      assert.equal(second.trace.some((t) => /^(build-|create-|cas:)/.test(t)), false, name);
      assert.ok(env.bytes().equals(before), name);
    });
  }
});

test('retained lane refuses mixed, non-parked, stale-plan and incompatible Worker bindings', async () => {
  await withEnv(async (env) => {
    const { second, retained } = await makeRetainedLane(env, { mem: mem(5000) });
    // stale plan: retained Worker plan absent while records exist
    const r1 = await admitOptionalRolePair({ ...second.plan, retained: null }, apiSel(1), second.ctx, second.deps);
    assert.equal(ids(r1)[0], 'api-lane-stale');
    // different Worker binding (digest drift) in the plan
    const drift = { ...retained, binding: { ...retained.binding, digest: sha('1'), nodes: nodesFor(sha('1')) } };
    const r2 = await admitOptionalRolePair({ ...second.plan, retained: drift }, apiSel(1), second.ctx, second.deps);
    assert.equal(ids(r2)[0], 'api-lane-stale');
    // Worker-only lane (API absent) cannot be paired
    const snap = readExistingRegistryV2(env.root);
    delete snap.environmentsById['dev-1'].apiFoundation;
    writeRegistry(env.root, snap);
    const before = env.bytes();
    const r3 = await admitOptionalRolePair({ ...second.plan, retained }, apiSel(1), second.ctx, second.deps);
    assert.equal(ids(r3)[0], 'api-lane-mixed');
    assert.ok(env.bytes().equals(before));
    assert.equal(second.trace.some((t) => /^(build-|create-|cas:)/.test(t)), false);
  });
});

// ================================================================ journal custody

test('first header initialized then the paired CAS fails: registry unchanged, header retained, next process reuses the exact header', async () => {
  await withEnv(async (env) => {
    const crash = slotDeps(env, 'dev-1', { mem: mem(5000), pairedFail: true });
    const before = env.bytes();
    const r = await reserveOptionalRolePair(crash.plan, apiSel(1), crash.ctx, crash.deps);
    assert.equal(r.ok, false);
    assert.equal(ids(r)[0], 'api-journal');
    assert.match(r.refusals[0].detail, /no build or create occurred, any header is retained/);
    assert.ok(env.bytes().equals(before));
    assert.equal(crash.builds() + crash.creates(), 0);
    const header = journalBytes(env);
    const attempt = JSON.parse(header.toString('utf8').split('\n')[0]).createAttemptId;
    const ino = statSync(env.journalPath()).ino;
    crash.lock.release();
    const next = slotDeps(env, 'dev-1', { mem: mem(5000), idBase: 200 });
    const ok = await reserveOptionalRolePair(next.plan, apiSel(1), next.ctx, next.deps);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(ok.apiFoundation.createAttemptId, attempt, 'exact reuse of the existing header attempt');
    assert.equal(statSync(env.journalPath()).ino, ino);
    assert.ok(journalBytes(env).equals(header));
  });
});

test('conflicting, zero-byte or partial pre-existing journal file refuses and is never overwritten', async () => {
  const conflicts = {
    'zero byte': () => Buffer.alloc(0),
    partial: () => Buffer.from('{"v":1,"n":0'),
    'wrong scope header': () => Buffer.from(`${JSON.stringify({ v: 1, n: 0, type: 'header', slotId: 'dev-1', namespaceUid: OTHER_UID, temporalNamespaceId: TEMPORAL_ID, createAttemptId: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001' })}\n`),
    'header plus record': (env) => {
      const s = slotDeps(env, 'dev-3', { mem: mem(5000) });
      s.lock.release();
      return Buffer.from('x');
    },
  };
  for (const [name, make] of Object.entries(conflicts)) {
    await withEnv(async (env) => {
      const dir = join(environmentSessionRoot(env.root), 'api-foundation-receipts');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      chmodSync(dir, 0o700);
      const bytes = make(env);
      writeFileSync(env.journalPath(), bytes, { mode: 0o600 });
      const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
      const before = env.bytes();
      const r = await reserveOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
      assert.equal(r.ok, false, name);
      assert.equal(ids(r)[0], 'api-journal', name);
      assert.ok(journalBytes(env).equals(bytes), `${name}: file untouched`);
      assert.ok(env.bytes().equals(before), name);
      assert.equal(s.trace.some((t) => /^(build-|create-|cas:)/.test(t)), false, name);
    });
  }
});

test('retained valid-prefix loss, missing, replaced or tampered journal refuses; nothing is recreated, truncated or adopted', async () => {
  const tamper = {
    'registry ahead of file (valid earlier prefix)': (env) => {
      const snap = readExistingRegistryV2(env.root);
      const st = statSync(env.journalPath(), { bigint: true });
      const fake = Buffer.concat([journalBytes(env), Buffer.from('{"v":1,"n":1}\n')]);
      snap.environmentsById['dev-1'].apiFoundation.journal = computeApiJournalCheckpoint(st, fake, 2);
      writeRegistry(env.root, snap);
    },
    'file has an extra suffix': (env) => { writeFileSync(env.journalPath(), Buffer.concat([journalBytes(env), Buffer.from('{"v":1,"n":1}\n')])); },
    'file truncated to empty': (env) => { truncateSync(env.journalPath(), 0); },
    'file replaced by same bytes (new inode)': (env) => {
      const bytes = journalBytes(env);
      const old = statSync(env.journalPath(), { bigint: true }).ino;
      const copy = `${env.journalPath()}.copy`;
      writeFileSync(copy, bytes, { mode: 0o600 }); // allocated while the old inode is live
      renameSync(copy, env.journalPath());
      assert.notEqual(statSync(env.journalPath(), { bigint: true }).ino, old);
    },
    'file removed': (env) => { unlinkSync(env.journalPath()); },
    'file symlink': (env) => {
      const bytes = journalBytes(env);
      const target = join(env.base, 'elsewhere.jsonl');
      writeFileSync(target, bytes, { mode: 0o600 });
      unlinkSync(env.journalPath());
      symlinkSync(target, env.journalPath());
    },
    'bad mode': (env) => { chmodSync(env.journalPath(), 0o644); },
  };
  for (const [name, mutate] of Object.entries(tamper)) {
    await withEnv(async (env) => {
      const { second, retained } = await makeRetainedLane(env, { mem: mem(5000) });
      mutate(env);
      const exists = existsSync(env.journalPath());
      const bytes = exists ? journalBytes(env) : null;
      const reg = env.bytes();
      const r = await admitOptionalRolePair({ ...second.plan, retained }, apiSel(1), second.ctx, second.deps);
      assert.equal(r.ok, false, name);
      assert.equal(ids(r)[0], 'api-journal', name);
      assert.ok(env.bytes().equals(reg), `${name}: registry untouched`);
      assert.equal(existsSync(env.journalPath()), exists, `${name}: no lane recreation`);
      if (bytes) assert.ok(journalBytes(env).equals(bytes), `${name}: journal untouched`);
      assert.equal(second.trace.some((t) => /^(build-|create-|cas:)/.test(t)), false, name);
    });
  }
});

test('journal checkpoint is exact at handoff: a journal changed after reservation blocks the API build and create', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(pair.ok, true);
    writeFileSync(env.journalPath(), Buffer.concat([journalBytes(env), Buffer.from('{"v":1,"n":1}\n')]));
    const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
    assert.equal(api.ok, false);
    assert.equal(ids(api)[0], 'api-journal');
    assert.equal(api.apiPending, 'prepare-pending');
    assert.equal(s.trace.includes('build-api') || s.trace.includes('create-api'), false);
    assert.equal(verifyApiJournal.length, 1);
  });
});

// ================================================================ freshness

test('fresh lane refuses when any named resource exists, inventory is unreadable or receipts are non-zero/unknown (no header written)', async () => {
  const cases = {
    'worker exists': { worker: dep('agent-worker', WORKER_UID, 'offscreen-dev-1', 'dev-1') },
    'api exists': { api: dep('api-foundation', API_UID, 'offscreen-dev-1', 'dev-1', 0, { app: 'api-foundation' }) },
    'api unreadable': { observeApi: () => ({ ok: false }) },
    'receipts non-empty': { receipts: () => ({ ok: true, count: 2 }) },
    'receipts unknown': { receipts: () => ({ ok: false }) },
    'receipts throws': { receipts: () => { throw new Error('x'); } },
  };
  for (const [name, o] of Object.entries(cases)) {
    await withEnv(async (env) => {
      const s = slotDeps(env, 'dev-1', { mem: mem(5000), ...o });
      const before = env.bytes();
      const r = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
      assert.equal(r.ok, false, name);
      assert.match(ids(r)[0], /^api-lane-/, name);
      assert.ok(env.bytes().equals(before), name);
      assert.equal(existsSync(env.journalPath()), false, name);
      assert.equal(s.builds() + s.creates(), 0, name);
    });
  }
});

test('defaultObserveWorkerSubmissionReceipts: absent, empty, non-empty, symlink, bad mode, hardlink, bad JSON, non-directory', async () => {
  await withEnv(async (env) => {
    const observe = defaultObserveWorkerSubmissionReceipts(env.root);
    const dir = join(environmentSessionRoot(env.root), 'agent-worker-receipts');
    const file = join(dir, 'dev-1.jsonl');
    assert.deepEqual(observe('dev-1'), { ok: true, count: 0 }); // absent directory
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    assert.deepEqual(observe('dev-1'), { ok: true, count: 0 }); // absent file
    writeFileSync(file, '', { mode: 0o600 });
    assert.deepEqual(observe('dev-1'), { ok: true, count: 0 }); // empty
    writeFileSync(file, '\n\n', { mode: 0o600 });
    assert.deepEqual(observe('dev-1'), { ok: true, count: 0 }); // blank lines only
    writeFileSync(file, '{"a":1}\n{"b":2}\n', { mode: 0o600 });
    assert.deepEqual(observe('dev-1'), { ok: true, count: 2 }); // non-empty
    writeFileSync(file, '{"a":1}\nnot json\n', { mode: 0o600 });
    assert.deepEqual(observe('dev-1'), { ok: false }); // unparsable
    writeFileSync(file, '{"a":1}\n', { mode: 0o600 });
    chmodSync(file, 0o644);
    assert.deepEqual(observe('dev-1'), { ok: false }); // group/other readable
    chmodSync(file, 0o600);
    linkSync(file, join(dir, 'alias.jsonl'));
    assert.deepEqual(observe('dev-1'), { ok: false }); // hardlinked
    unlinkSync(join(dir, 'alias.jsonl'));
    const target = join(env.base, 'real.jsonl');
    writeFileSync(target, '', { mode: 0o600 });
    unlinkSync(file);
    symlinkSync(target, file);
    assert.deepEqual(observe('dev-1'), { ok: false }); // symlink even when it points at an empty file
    unlinkSync(file);
    rmSync(dir, { recursive: true });
    writeFileSync(dir, 'x');
    assert.deepEqual(observe('dev-1'), { ok: false }); // directory is a file
    unlinkSync(dir);
    const sym = join(env.base, 'realdir');
    mkdirSync(sym, { mode: 0o700 });
    symlinkSync(sym, dir);
    assert.deepEqual(observe('dev-1'), { ok: false }); // directory is a symlink
    // Injected lstat error that is not ENOENT is unknown, not zero.
    const failing = defaultObserveWorkerSubmissionReceipts(env.root, { lstatSync: () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); } });
    assert.deepEqual(failing('dev-1'), { ok: false });
  });
});

test('real default receipts observer wired into a fresh lane: non-empty receipts refuse before any header or CAS', async () => {
  await withEnv(async (env) => {
    const dir = join(environmentSessionRoot(env.root), 'agent-worker-receipts');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, 'dev-1.jsonl'), '{"a":1}\n', { mode: 0o600 });
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    delete s.deps.observeWorkerSubmissionReceipts; // use the real default
    const r = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(ids(r)[0], 'api-lane-not-fresh');
    assert.equal(existsSync(env.journalPath()), false);
  });
});

test('Worker-only external behavior unchanged: an API option requires the paired reservation', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const r = await admitAgentWorker(s.plan, s.ctx, s.deps, { apiReplicas: 1 });
    assert.equal(ids(r)[0], 'agent-worker-selection');
    assert.equal(s.trace.some((t) => /^(build-|create-|cas:)/.test(t)), false);
    // The plain Worker-only path still reaches ordinary create-pending/activation-pending with no API record.
    const ok = await admitAgentWorker(s.plan, s.ctx, s.deps);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(readApiFoundationRecord(env.root, 'dev-1'), null);
    assert.equal(existsSync(env.journalPath()), false);
    assert.deepEqual(pick(s.trace), ['cas:worker:prepare-pending', 'build-worker', 'cas:worker:create-pending', 'create-worker', 'cas:worker:activation-pending']);
  });
});

test('reservation preconditions: selection, slot identity, lock and namespace identity refuse before any mutation', async () => {
  await withEnv(async (env) => {
    const s = slotDeps(env, 'dev-1', { mem: mem(5000) });
    const before = env.bytes();
    const run = (plan, sel, ctx = s.ctx) => reserveOptionalRolePair(plan, sel, ctx, s.deps);
    assert.equal(ids(await run({ ...s.plan, mode: 'none' }, apiSel(1)))[0], 'agent-worker-selection');
    assert.equal(ids(await run(s.plan, { enabled: true, replicas: 2 }))[0], 'api-foundation-retired');
    assert.equal(ids(await run(s.plan, apiSel(1), { ...s.ctx, record: { ...s.ctx.record, slotId: 'dev-2' } }))[0], 'api-slot');
    assert.equal(ids(await run(s.plan, apiSel(1), { ...s.ctx, projected: { namespaceUid: 'nope' } }))[0], 'agent-namespace-uid');
    assert.equal(ids(await run(s.plan, apiSel(1), { ...s.ctx, temporal: { id: 'nope', namespace: s.ns } }))[0], 'agent-namespace');
    s.lock.release();
    assert.equal(ids(await run(s.plan, apiSel(1)))[0], 'agent-worker-lock');
    assert.ok(env.bytes().equals(before));
    assert.equal(existsSync(env.journalPath()), false);
  });
});
