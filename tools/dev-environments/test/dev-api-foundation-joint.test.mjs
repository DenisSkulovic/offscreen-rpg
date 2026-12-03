// API-E1-17 T01: joined offline custody regression. Real temp registry, slot lock,
// journal and frozen manifest; real admission, handoff, activation, operator client
// and park modules; injected command/observation deps only. No cluster, network,
// child process or provider. This is source/offline proof, never native PASS.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import * as realFs from 'node:fs';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync, renameSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { admitAgentWorker, sumOtherReservedMiB } from '../src/application/dev-agent-startup.mjs';
import { buildAgentParkInputs } from '../src/application/dev-agent-park.mjs';
import { buildApiParkInputs } from '../src/application/dev-api-foundation-park.mjs';
import {
  admitApiFoundation, admitOptionalRolePair, reserveOptionalRolePair, rollbackFirstPairedIntent,
} from '../src/application/dev-api-foundation-startup.mjs';
import {
  buildApiStatus, classifyApiFoundation, completeApiActivation, prepareApiHandoff, verifyApiContinuity,
} from '../src/application/dev-api-foundation-observation.mjs';
import {
  API_JOURNAL_COMPLETED_TEXT, apiJournalPath, closeApiJournal, encodeApiJournalHeader, openApiJournal, apiJournalFreeze,
  canStartNewApiMission, verifyApiJournal, computeApiJournalCheckpoint, normalizeApiJournalRecord,
} from '../src/application/dev-api-foundation-journal.mjs';
import { observeV2SessionOwnership, parkSelectedEnvironment, environmentSessionRoot } from '../src/domain/dev-environment-session.mjs';
import {
  acquireSlotOperationLock, compareAndWriteAgentWorker, compareAndWriteApiFoundation, compareAndWriteOptionalRoles,
  readAgentWorkerRecord, readApiFoundationRecord, readExistingRegistryV2, registryFilePath, writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';
import { reconcileDevSlot } from '../src/application/dev-slot-startup.mjs';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';

const SLOT = 'dev-1';
const NS = 'offscreen-dev-1';
const CHECKOUT = '/canonical/checkout-1';
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const RS_UID = '77777777-7777-4777-8777-777777777777';
const POD_UID = '66666666-6666-4666-8666-666666666661';
const FOREIGN = '99999999-9999-4999-8999-999999999999';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const MAN = `sha256:${'d'.repeat(64)}`;
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const REF = `offscreen-dev-workspace:api-foundation-${FP}`;
const WREF = `offscreen-dev-workspace:agent-${'e'.repeat(64)}`;
const nodesFor = () => Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST }]));
const WORKER_RECEIPT = { ref: WREF, fingerprint: 'e'.repeat(64), digest: DIGEST, bundleSha256: '9'.repeat(64), nodes: nodesFor() };
const API_RECEIPT = { ref: REF, fingerprint: FP, digest: DIGEST, nodes: nodesFor() };
const binding = () => structuredClone(API_RECEIPT);
const SEL = Object.freeze({ enabled: true, replicas: 1, memoryProfile: 'lean' });
const MIB = 1024;
const MEM = 4 * 1024 * MIB + 5000 * MIB;
const bigNode = (name) => ({ metadata: { name }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '16', memory: '32Gi', pods: '110' } } });
const AMPLE = { ok: true, nodes: NODES.map(bigNode), pods: [] };
const INPUT = 'synthetic hello';
const MISSION = 'b0000000-0000-4000-8000-000000000001';
const runFor = (m) => `c${m.slice(1)}`;
const QRUN = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const SHA = '1'.repeat(40);
const COMPLETED = { status: 'completed', text: API_JOURNAL_COMPLETED_TEXT, steps: 1, toolCalls: 0 };

const labels = { 'offscreen.dev/slot': SLOT, 'offscreen.dev/owner': 'offscreen-dev' };
const dep = (name, uid, replicas, extra = {}, meta = {}) => ({
  kind: 'Deployment', apiVersion: 'apps/v1',
  metadata: { name, namespace: NS, uid, labels: { ...labels, ...extra }, ...meta }, spec: { replicas },
});

// ------------------------------------------------------------------ world
function makeWorld() {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-joint-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  const owner = (n) => ({
    slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
    ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
    processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null,
  });
  writeRegistry(root, {
    version: 2, nextSequence: 3,
    environmentsById: { 'dev-1': owner(1), 'dev-2': owner(2) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' },
  });
  const w = {
    base, root, locks: [], cmd: [], trace: [], handles: [],
    cluster: { worker: null, api: null, apiPods: [], gen: 1, replicas: 0 },
    bytes: () => readFileSync(registryFilePath(root)),
    journal: () => apiJournalPath(root, SLOT),
    api: () => readApiFoundationRecord(root, SLOT),
    worker: () => readAgentWorkerRecord(root, SLOT),
  };
  w.lock = (slot = SLOT) => {
    const l = acquireSlotOperationLock({ registryRoot: root, slotId: slot, tryOnly: true });
    w.locks.push(l);
    return l;
  };
  w.cleanup = () => {
    for (const h of w.handles) { try { closeApiJournal(h); } catch { /* closed */ } }
    for (const l of w.locks) { try { l.release(); } catch { /* released */ } }
    try { chmodSync(join(environmentSessionRoot(root), 'api-foundation-receipts'), 0o700); } catch { /* absent */ }
    rmSync(base, { recursive: true, force: true });
  };
  return w;
}
async function withWorld(fn) { const w = makeWorld(); try { return await fn(w); } finally { w.cleanup(); } }

/** Admission dependencies (slot dev-1 by default) over the shared real registry. */
function admissionDeps(w, o = {}) {
  const slotId = o.slotId ?? SLOT;
  const n = slotId.slice(-1);
  const ns = `offscreen-dev-${n}`;
  const lock = o.lock ?? w.lock(slotId);
  const T = (e) => w.trace.push(`${slotId}:${e}`);
  let ids = 0;
  const world = o.world ?? w.cluster;
  const deps = {
    registryRoot: w.root, slotId, slotLock: lock, lockHeld: () => lock.isHeld(),
    newId: () => { ids += 1; return `aaaaaaaa-aaaa-4aaa-8aaa-${n}${String(ids).padStart(11, '0')}`; },
    observeNamespace: async (name, id) => ({ ok: true, namespace: name, id }),
    readMemAvailableKib: async () => o.mem ?? MEM, readMemAvailableKibSync: () => o.mem ?? MEM, readOtherReservedMiB: async () => 0,
    observeCluster: async () => AMPLE,
    observeOptional: async () => ({ ok: true, deployment: world.worker, pods: [] }),
    observeApiOptional: async () => ({ ok: true, deployment: world.api, pods: world.apiPods }),
    cas: (a) => { T(`cas:worker:${a.next?.phase}`); return compareAndWriteAgentWorker({ registryRoot: w.root, slotId, slotLock: lock, ...a }); },
    casPaired: (a) => { T(`cas:paired:${a.nextAgent?.phase ?? 'absent'}/${a.nextApi?.phase ?? 'absent'}`); return compareAndWriteOptionalRoles({ registryRoot: w.root, slotId, lockHandle: lock, ...a }); },
    casApi: (a) => {
      T(`cas:api:${a.next?.phase}`);
      if (o.casApiFail?.(a.next)) throw Object.assign(new Error('injected'), { id: 'registry-write-failed' });
      return compareAndWriteApiFoundation({ registryRoot: w.root, slotId, slotLock: lock, ...a });
    },
    readRoleRecords: () => ({ agentWorker: readAgentWorkerRecord(w.root, slotId), apiFoundation: readApiFoundationRecord(w.root, slotId) }),
    buildArtifact: async () => { T('build-worker'); return structuredClone(WORKER_RECEIPT); },
    buildApiArtifact: async () => { T('build-api'); if (o.buildApi) return o.buildApi(); return structuredClone(API_RECEIPT); },
    renderAgentDocument: ({ replicas }) => dep('agent-worker', WORKER_UID, replicas),
    createDeployment: async () => { T('create-worker'); world.worker = dep('agent-worker', WORKER_UID, 0, {}, { namespace: ns }); return { status: 0, stdout: JSON.stringify(world.worker) }; },
    createApiDeployment: async (_n, doc) => {
      T('create-api');
      if (o.createApi) return o.createApi(world);
      world.api = dep('api-foundation', DEP_UID, 0, { app: 'api-foundation' }, { generation: 1 });
      return { status: 0, stdout: JSON.stringify(world.api), doc };
    },
    observeWorkerSubmissionReceipts: () => ({ ok: true, count: 0 }),
    verifyImage: () => structuredClone(API_RECEIPT),
    observeNamespaceObject: async (name) => ({ name, uid: NS_UID }),
    ...(o.deps ?? {}),
  };
  const ctx = {
    record: { slotId, worktreePath: `/canonical/checkout-${n}`, namespace: ns, ports: { game: 13100 + n * 4, control: 0, tilt: 0, spare: 0 } },
    projected: { namespaceUid: NS_UID }, temporal: { id: TEMPORAL_ID, namespace: ns },
  };
  const plan = { mode: 'select', selection: { ...SEL }, retained: o.retained ?? null };
  const count = (p) => w.trace.filter((t) => t.startsWith(`${slotId}:${p}`)).length;
  return { deps, ctx, plan, lock, count };
}
const apiSel = (replicas) => ({ enabled: true, replicas });
const ids = (r) => r.refusals?.map((x) => x.id);

/** Fresh slot through paired prepare, zero Worker/API ack: both activation-pending. */
async function admitFresh(w, o = {}) {
  const s = admissionDeps(w, o);
  const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
  assert.equal(pair.ok, true, JSON.stringify(pair));
  const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
  return { s, pair, api };
}

/** Live API objects derived from a frozen manifest document. */
function liveFrom(doc, { replicas = 1, generation = 2, podUid = POD_UID } = {}) {
  const tl = doc.spec.template.metadata.labels;
  const deployment = {
    metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID, generation, labels: { ...doc.metadata.labels }, annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: structuredClone(doc.spec),
    status: { observedGeneration: generation, replicas, updatedReplicas: replicas, readyReplicas: replicas, availableReplicas: replicas },
  };
  const rs = {
    metadata: { uid: RS_UID, ownerReferences: [{ kind: 'Deployment', uid: DEP_UID, controller: true }], annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: { replicas, template: { metadata: { labels: { ...tl, 'pod-template-hash': 'h' } }, spec: structuredClone(doc.spec.template.spec) } },
  };
  const pods = replicas === 0 ? [] : [{
    metadata: { name: 'api-foundation-h-1', uid: podUid, labels: { ...tl, 'pod-template-hash': 'h' }, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID, controller: true }] },
    spec: { ...structuredClone(doc.spec.template.spec), nodeName: NODES[0] },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }],
      containerStatuses: [{ name: 'api-foundation', containerID: 'containerd://c0', restartCount: 0, ready: true, image: REF, imageID: `docker.io/library/x@${DIGEST}` }] },
  }];
  return { ok: true, namespaceObject: { name: NS, uid: NS_UID }, deployment, replicaSets: [rs], pods, services: [] };
}

function handoffApi(w, s, over = {}) {
  return {
    registryRoot: w.root, slotLock: s.lock, lockHeld: () => s.lock.isHeld(),
    readRoleRecords: s.deps.readRoleRecords, observeNamespaceObject: s.deps.observeNamespaceObject, observeNamespace: s.deps.observeNamespace,
    readMemAvailableKib: s.deps.readMemAvailableKib, readMemAvailableKibSync: s.deps.readMemAvailableKibSync, readOtherReservedMiB: s.deps.readOtherReservedMiB,
    observeCluster: s.deps.observeCluster, verifyImage: () => binding(), observeApiOptional: s.deps.observeApiOptional,
    casApi: s.deps.casApi, ...over,
  };
}

const ACTIVE_OWN = { state: 'active', reason: 'ok', incarnation: { pid: 1, processStartTicks: '100' } };
const SESSION = (apiSession, workerRec) => ({
  slotId: SLOT, namespace: NS, checkoutPath: CHECKOUT, gamePort: 13104, tiltPort: 13106,
  pid: 4242, processStartTicks: '100', forwardPid: null, forwardStartTicks: null, startedAt: '2026-11-29T00:00:00.000Z', ...(apiSession ? { apiFoundation: apiSession } : {}),
  ...(workerRec ? { agentWorker: { binding: workerRec.binding, deploymentUid: workerRec.deploymentUid, desiredReplicas: 1, generation: 1, memoryProfile: 'lean' } } : {}),
});

/** Fresh slot through verified active session: admission, handoff, ready classification, activation CAS. */
async function activateFresh(w, o = {}) {
  const { s, pair, api } = await admitFresh(w, o);
  assert.equal(api.ok, true, JSON.stringify(api));
  const ho = await prepareApiHandoff({ api: handoffApi(w, s), result: api.apiFoundation, slotId: SLOT, namespace: NS });
  assert.equal(ho.ok, true, JSON.stringify(ho));
  // Worker becomes active (its own launch path), then the API is classified and activated.
  const wr = w.worker();
  compareAndWriteAgentWorker({ registryRoot: w.root, slotId: SLOT, slotLock: s.lock, expected: wr, next: { ...wr, phase: 'active' } });
  const live = liveFrom(ho.manifestDocument, o.liveOptions);
  const record = w.api();
  const cls = classifyApiFoundation({
    record, observation: live, namespace: NS, session: ho.session, imageProof: binding(), manifest: ho.manifestDocument, ownership: ACTIVE_OWN,
  });
  assert.equal(cls.state, 'ready', JSON.stringify(cls));
  let persisted = null;
  const act = completeApiActivation({
    api: { casApi: s.deps.casApi }, record, session: ho.session, classification: cls, continuity: ho.continuity,
    persistSession: (x) => { persisted = x; },
  });
  assert.equal(act.ok, true, JSON.stringify(act));
  assert.equal(w.api().phase, 'active');
  s.lock.release();
  return { s, pair, api, ho, live, session: SESSION(persisted, w.worker()) };
}

// ------------------------------------------------------------------ park wiring
function parkWires(w, a, o = {}) {
  const events = [];
  const lock = o.lock ?? w.lock();
  const owner = { ...w.registryOwner(), };
  let clock = 0;
  const apiObs = (replicas, pods) => ({
    ok: true, namespaceObject: { name: NS, uid: NS_UID },
    deployment: { metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID, resourceVersion: '7', labels }, spec: { replicas } },
    replicaSets: [], pods, services: [],
  });
  const seq = { api: [apiObs(1, [{ metadata: { uid: POD_UID, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID }] } }]), apiObs(0, [])], worker: 0 };
  const apiPark = {
    observe: () => { events.push('api:observe'); const v = seq.api.length > 1 ? seq.api.shift() : seq.api[0]; return o.apiObserve ? o.apiObserve(v) : v; },
    patchReplicasZero: () => { events.push('api:patch'); return { status: 0 }; },
    sleep: (ms) => { clock += ms; }, now: () => clock,
    ...(o.apiPark ?? {}),
  };
  const agentPark = {
    readNamespaceUid: () => NS_UID,
    observe: () => { events.push('worker:observe'); return { ok: true, deployment: { metadata: { name: 'agent-worker', namespace: NS, uid: WORKER_UID, resourceVersion: '3', labels }, spec: { replicas: seq.worker } }, pods: [] }; },
    patchReplicasZero: () => { events.push('worker:patch'); seq.worker = 0; return { status: 0 }; },
    sleep: (ms) => { clock += ms; }, now: () => clock,
    ...(o.agentPark ?? {}),
  };
  seq.worker = 1;
  const run = () => {
    const inputs = {
      ...buildAgentParkInputs({ registryRoot: w.root, owner, slotLock: lock, deps: { agentPark } }),
      ...buildApiParkInputs({ registryRoot: w.root, owner, slotLock: lock, deps: { apiPark } }),
    };
    return parkSelectedEnvironment({
      owner, session: a.session, sessionRoot: environmentSessionRoot(w.root), portOccupied: () => false,
      processDeps: { pidAlive: () => false, readStartTicks: () => null, sleep: () => {} },
      scaleRole: (_n, role) => events.push(`scale:${role}`), readDesiredReplicas: () => Object.fromEntries(['game-web', 'game-api', 'game-worker', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'agent-worker', 'api-foundation'].map((r) => [r, 0])),
      observeOwnership: (i) => observeV2SessionOwnership(i),
      ...inputs,
    });
  };
  return { events, run, seq };
}

function continuity(w) {
  const lock = w.lock();
  try { return verifyApiContinuity({ deps: { registryRoot: w.root, slotLock: lock }, record: w.api(), slotId: SLOT }); } finally { lock.release(); }
}

function registryOwner(w) {
  return JSON.parse(readFileSync(registryFilePath(w.root), 'utf8')).environmentsById[SLOT];
}

// ================================================================== sequence
test('joint: failure after Worker ack retains Worker activation-pending + API prepare-pending; no API create, no clean release', async () => {
  await withWorld(async (w) => {
    const s = admissionDeps(w, { buildApi: () => { throw Object.assign(new Error('x'), { id: 'boom' }); } });
    const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    assert.equal(pair.ok, true);
    const header = jbytes(w);
    const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
    assert.equal(api.ok, false);
    assert.equal(api.apiPending, 'prepare-pending');
    assert.equal(api.workloadsTouched, true);
    assert.equal(s.count('create-api'), 0);
    assert.equal(w.worker().phase, 'activation-pending');
    assert.equal(w.api().phase, 'prepare-pending');
    assert.ok(jbytes(w).equals(header));
    // proven pre-effect rollback is refused once the Worker exists: custody retained, registry untouched
    const before = w.bytes();
    const rb = await rollbackFirstPairedIntent(s.ctx, s.deps);
    assert.equal(rb.ok, false);
    assert.equal(ids(rb)[0], 'api-rollback-refused');
    assert.ok(w.bytes().equals(before));
    assert.equal(w.cluster.worker.spec.replicas, 0);
  });
});

test('joint: ambiguous API create stays create-pending; no retry/adopt/scale; park keeps unconfirmed custody and never releases', async () => {
  await withWorld(async (w) => {
    w.registryOwner = () => registryOwner(w);
    const s = admissionDeps(w, { createApi: () => ({ status: 1, stdout: '' }) });
    const pair = await admitOptionalRolePair(s.plan, apiSel(1), s.ctx, s.deps);
    const api = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
    assert.equal(api.ok, false);
    assert.equal(ids(api)[0], 'api-create-ambiguous');
    assert.equal(api.apiPending, 'create-pending');
    assert.equal(w.api().phase, 'create-pending');
    assert.equal(w.api().deploymentUid, null);
    // a second admit attempt is refused by the registry authority, never a second create
    const again = await admitApiFoundation(s.plan, s.ctx, s.deps, pair);
    assert.equal(again.ok, false);
    assert.equal(ids(again)[0], 'api-lane-stale');
    assert.equal(s.count('create-api'), 1);
    assert.equal(s.count('build-api'), 1);
    // handoff refuses without an activation-pending record
    const ho = await prepareApiHandoff({ api: handoffApi(w, s), result: { record: w.api() }, slotId: SLOT, namespace: NS });
    assert.equal(ho.ok, false);
    // park scales nothing for an unacknowledged UID
    s.lock.release();
    const lock = w.lock();
    const patches = [];
    const inputs = buildApiParkInputs({ registryRoot: w.root, owner: registryOwner(w), slotLock: lock, deps: { apiPark: { observe: () => ({ ok: true, deployment: null, pods: [] }), patchReplicasZero: () => { patches.push(1); return { status: 0 }; } } } });
    const parked = inputs.parkApiFoundation(inputs.apiFoundationRecord);
    assert.equal(parked.ok, false);
    assert.equal(parked.reason, 'api_foundation_unconfirmed');
    assert.equal(parked.laneReleased, false);
    assert.deepEqual(patches, []);
    assert.equal(w.api().phase, 'park-incomplete', 'unconfirmed custody is journaled incomplete, never parked');
    assert.equal(w.api().deploymentUid, null);
  });
});

// ================================================================== exec-stage refusals: no effects after refusal

// ================================================================== both cross-role CAS directions (CAPACITY)
const memOf = (extraMiB) => 4 * 1024 * MIB + extraMiB * MIB;
const workerOnly = (x) => ({ ...x.plan, selection: { ...SEL } });

test('joint: paired reserves first, Worker-only loser refused by the actual locked snapshot; zero loser build/create; bytes unchanged', async () => {
  await withWorld(async (w) => {
    const m = memOf(1400);
    const paired = admissionDeps(w, { mem: m, world: { worker: null, api: null, apiPods: [] } });
    const loser = admissionDeps(w, { mem: m, slotId: 'dev-2', world: { worker: null, api: null, apiPods: [] } });
    assert.equal((await reserveOptionalRolePair(paired.plan, apiSel(3), paired.ctx, paired.deps)).ok, true);
    const before = w.bytes();
    const r = await admitAgentWorker(workerOnly(loser), loser.ctx, loser.deps);
    assert.deepEqual(ids(r), ['agent-worker-capacity']);
    assert.match(r.refusals[0].detail, /capacity-host/);
    assert.equal(loser.count('build-') + loser.count('create-'), 0);
    assert.ok(w.bytes().equals(before));
    assert.equal(readAgentWorkerRecord(w.root, 'dev-2'), null);
    // the loser was judged against the actual current snapshot: Worker 512 + API 3 x 256
    assert.equal(sumOtherReservedMiB(readExistingRegistryV2(w.root), 'dev-2'), 512 + 768);
    assert.equal(sumOtherReservedMiB(readExistingRegistryV2(w.root), SLOT), 0);
    assert.equal(paired.count('build-') + paired.count('create-'), 0);
  });
});

test('joint: Worker-only reserves first, paired loser refused by the actual locked snapshot; zero loser build/create; header retained', async () => {
  await withWorld(async (w) => {
    const m = memOf(1400);
    const first = admissionDeps(w, {
      mem: m, slotId: 'dev-2', world: { worker: null, api: null, apiPods: [] },
      deps: { buildArtifact: async () => { throw Object.assign(new Error('hold'), { id: 'hold' }); } },
    });
    const loser = admissionDeps(w, { mem: m, world: { worker: null, api: null, apiPods: [] } });
    const held = await admitAgentWorker(workerOnly(first), first.ctx, first.deps);
    assert.equal(ids(held)[0], 'agent-artifact');
    assert.equal(readAgentWorkerRecord(w.root, 'dev-2').phase, 'prepare-pending');
    const before = w.bytes();
    const r = await reserveOptionalRolePair(loser.plan, apiSel(3), loser.ctx, loser.deps);
    assert.deepEqual(ids(r), ['agent-worker-capacity']);
    assert.equal(loser.count('build-') + loser.count('create-'), 0);
    assert.ok(w.bytes().equals(before));
    assert.equal(readApiFoundationRecord(w.root, SLOT), null);
    assert.equal(readAgentWorkerRecord(w.root, SLOT), null);
    assert.equal(loser.count('cas:paired'), 1, 'judged inside the locked CAS');
    assert.equal(realFs.existsSync(w.journal()), true, 'header retained for exact later reuse');
    assert.equal(realFs.readFileSync(w.journal(), 'utf8').split('\n').length, 2);
  });
});

// ================================================================== unselected retained zero / default Worker-only unaffected
const slotDepsForReconcile = (w, s) => ({
  probeCluster: async () => ({ ok: true, cluster: 'kind-offscreen-dev', memoryMiB: 50000 }),
  ensureSql: async () => ({ ok: true }), ensureMigration: async () => ({ ok: true }), ensureS3: async () => ({ ok: true }),
  ensureTemporal: async () => ({ ok: true, namespace: NS, id: TEMPORAL_ID }),
  project: async (record) => ({ ok: true, record, namespaceUid: NS_UID }),
  ensureImages: async () => ({ ok: true, refs: {} }),
  agentStartup: s.deps,
});


test('joint: unselected retained parked API is verified at zero only: never built, created, scaled, activated or written', async () => {
  await withWorld(async (w) => {
    w.registryOwner = () => registryOwner(w);
    const a = await activateFresh(w);
    const park = parkWires(w, a);
    assert.equal(park.run().ok, true);
    for (const l of w.locks) l.release();
    const s = admissionDeps(w, { slotId: SLOT });
    const reg = w.bytes();
    const jr = jbytes(w);
    const mark = w.trace.length;
    const r = await reconcileDevSlot({ worktree: CHECKOUT, registryRoot: w.root, owner: registryOwner(w) }, slotDepsForReconcile(w, s));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.apiFoundation, undefined, 'unselected: no API handoff');
    const effects = w.trace.slice(mark).filter((e) => /build-|create-|cas:/.test(e));
    assert.deepEqual(effects, []);
    assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr));
    assert.equal(w.api().phase, 'parked');
    // a retained API that drifted from exact zero refuses before any workload mutation
    const drift = admissionDeps(w, { slotId: SLOT, lock: s.lock, world: { worker: w.cluster.worker, api: { ...w.cluster.api, spec: { replicas: 1 } }, apiPods: [] } });
    const bad = await reconcileDevSlot({ worktree: CHECKOUT, registryRoot: w.root, owner: registryOwner(w) }, slotDepsForReconcile(w, drift));
    assert.equal(bad.ok, false);
    assert.ok(w.bytes().equals(reg));
  });
});

test('joint: default Worker-only startup is unaffected: no API record, journal, observation, build, create or CAS', async () => {
  await withWorld(async (w) => {
    const s = admissionDeps(w);
    let apiObserved = 0;
    s.deps.observeApiOptional = async () => { apiObserved += 1; return { ok: true, deployment: null, pods: [] }; };
    const out = await admitAgentWorker(workerOnly(s), s.ctx, s.deps);
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(readApiFoundationRecord(w.root, SLOT), null);
    assert.equal(realFs.existsSync(w.journal()), false);
    assert.equal(apiObserved, 0);
    assert.equal(s.count('build-api') + s.count('create-api') + s.count('cas:api') + s.count('cas:paired'), 0);
    assert.equal(w.worker().phase, 'activation-pending');
    // default reconcile with neither record nor selection never touches either optional role
    const fresh = makeWorld();
    try {
      const f = admissionDeps(fresh);
      let touched = 0;
      f.deps.observeApiOptional = async () => { touched += 1; return { ok: true, deployment: null, pods: [] }; };
      const r = await reconcileDevSlot({ worktree: CHECKOUT, registryRoot: fresh.root, owner: registryOwner(fresh) }, slotDepsForReconcile(fresh, f));
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.apiFoundation, undefined);
      assert.equal(r.agentWorker, undefined);
      assert.equal(touched, 0);
      assert.equal(readAgentWorkerRecord(fresh.root, SLOT), null);
    } finally { fresh.cleanup(); }
  });
});

/** Complete raw D08 inventory for an ordinary owner: namespace present, no D08 role objects. */
function ordinaryD08Inventory(uid) {
  return (owner) => ({
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: owner.namespace, uid, labels: { 'offscreen.dev/slot': owner.slotId } } },
    items: [],
  });
}
