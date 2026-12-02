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
  proveChangedInputReconcile, runApiOperatorCommand,
} from '../src/application/dev-api-foundation-client.mjs';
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

// ------------------------------------------------------------------ operator wiring
function operator(w, a, o = {}) {
  const calls = [];
  const box = { live: a.live, pendingSpawn: false, script: null, observeHook: null, n: 0, uuid: 0 };
  const replyFor = (item) => {
    const b = { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId) };
    return item.verb === 'submit' ? { status: 202, body: { ...b, state: 'accepted' } } : { status: 200, body: { ...b, state: 'running' } };
  };
  const spawn = (cmd, args, opts) => {
    const call = { cmd, args, opts, kills: [], frame: null };
    calls.push(call);
    w.cmd.push(`spawn:${args.join(' ')}`);
    const child = new EventEmitter();
    child.pid = 5000 + calls.length;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = (sig) => { call.kills.push(sig); };
    let ended = false;
    child.stdin = Object.assign(new EventEmitter(), {
      end(buf, cb) {
        if (ended || buf === undefined) return;
        ended = true;
        call.frame = JSON.parse(Buffer.from(buf).toString('utf8'));
        setImmediate(() => {
          cb?.();
          const sc = box.script?.(call);
          if (sc?.onFrame) sc.onFrame();
          const out = sc?.stdout ?? call.frame.items.map((i) => `${JSON.stringify({ opId: i.opId, reply: sc?.replyFor?.(i) ?? replyFor(i) })}\n`).join('');
          if (out.length > 0) child.stdout.emit('data', Buffer.from(out));
          if (!sc?.hang) child.emit('close', sc?.code ?? 0, null);
        });
      },
    });
    return child;
  };
  const deps = (over = {}) => ({
    checkout: CHECKOUT,
    observe: () => { box.n += 1; box.observeHook?.(box.n); return box.live; },
    readSession: () => { const x = structuredClone(a.session); if (box.pendingSpawn) x.pendingSpawn = { attemptId: 'x' }; return x; },
    processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
    readD08Inventory: ordinaryD08Inventory(NS_UID),
    loadManifest: () => a.ho.manifestDocument,
    verifyImage: () => binding(),
    spawn,
    randomUUID: () => { box.uuid += 1; return `a0000000-0000-4000-8000-${String(box.uuid).padStart(12, '0')}`; },
    authorizeProof: ({ qualificationRunId, candidateSha, slotId }) => qualificationRunId === QRUN && candidateSha === SHA && slotId === SLOT,
    timeouts: { attemptMs: 2000, termGraceMs: 30, settleMs: 30 },
    ...(o.deps ?? {}), ...over,
  });
  const op = (verb, missionId, extra = {}, over = {}) => runApiOperatorCommand({ registryRoot: w.root, slotId: SLOT, verb, missionId, ...extra }, deps(over));
  return { calls, box, deps, op };
}
const completedBody = (item) => ({
  status: 200, body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId), state: 'completed', outcome: COMPLETED },
});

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
      scaleRole: (_n, role) => events.push(`scale:${role}`), readDesiredReplicas: () => Object.fromEntries(['game-web', 'game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'agent-worker', 'api-foundation'].map((r) => [r, 0])),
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
test('joint: fresh attached slot -> paired prepare -> zero ack -> handoff -> active -> submit/ack/read -> park API then Worker -> retained warm', async () => {
  await withWorld(async (w) => {
    w.registryOwner = () => registryOwner(w);
    const a = await activateFresh(w);
    const t = w.trace.filter((e) => /build-|create-|cas:/.test(e)).map((e) => e.replace(`${SLOT}:`, ''));
    assert.deepEqual(t, [
      'cas:paired:prepare-pending/prepare-pending',
      'build-worker', 'cas:worker:create-pending', 'create-worker', 'cas:worker:activation-pending',
      'build-api', 'cas:api:create-pending', 'create-api', 'cas:api:activation-pending',
      'cas:api:active',
    ].filter((e) => e !== 'cas:worker:active'));
    // zero Worker/API: both created at zero before any handoff
    assert.equal(w.cluster.worker.spec.replicas, 0);
    assert.equal(a.api.apiFoundation.record.phase, 'activation-pending');
    assert.equal(a.ho.generation, 1);
    assert.equal(a.ho.continuity.state, 'valid');
    assert.equal(a.ho.manifestSha256, a.api.apiFoundation.manifestSha256);
    assert.equal(a.ho.tiltEnv.OFFSCREEN_DEV_API_FOUNDATION_MANIFEST_SHA256, a.api.apiFoundation.manifestSha256);
    assert.equal(a.session.apiFoundation.generation, 2, 'active generation persisted strictly newer than baseline');

    // submit, ack and read through the real operator client with the injected command log
    const ex = operator(w, a);
    const sub = await ex.op('submit', MISSION, { input: INPUT });
    assert.equal(sub.outcome, 'acknowledged', JSON.stringify(sub));
    assert.equal(sub.runId, runFor(MISSION));
    assert.equal(ex.calls.length, 1);
    assert.equal(ex.calls[0].frame.items[0].verb, 'submit');
    const got = await ex.op('get', MISSION, { runId: runFor(MISSION) });
    assert.equal(got.outcome, 'observed');
    assert.deepEqual(ex.calls.map((c) => c.frame.items[0].verb), ['submit', 'get']);
    assert.ok(w.cmd.every((c) => c.startsWith('spawn:--context kind-offscreen-dev -n offscreen-dev-1 exec -i')));
    assert.equal(w.api().journal.records, 3);
    assert.equal(continuity(w).state, 'valid');

    // park: API first, then Worker, only then release; retained warm
    const park = parkWires(w, a);
    const r = park.run();
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.reason, 'parked');
    assert.ok(park.events.indexOf('api:patch') < park.events.indexOf('worker:patch'), park.events.join(','));
    assert.equal(w.api().phase, 'parked');
    assert.equal(w.api().desiredReplicas, 0);
    assert.equal(w.worker().phase, 'parked');
    assert.equal(r.apiFoundation.laneReleased, false, 'retained warm lane is never released by park');
    assert.equal(w.api().deploymentUid, DEP_UID);
    assert.equal(w.worker().deploymentUid, WORKER_UID);
  });
});

// ================================================================== helpers for negatives
const jbytes = (w) => readFileSync(w.journal());
const types = (w) => jbytes(w).toString('utf8').split('\n').filter(Boolean).slice(1).map((l) => JSON.parse(l).type);
const fsWith = (over) => new Proxy(realFs, { get: (t, k) => (k in over ? over[k] : t[k]) });
async function activeWorld(w) {
  w.registryOwner = () => registryOwner(w);
  const a = await activateFresh(w);
  return { a, ex: operator(w, a) };
}
const regTmp = (w) => `${registryFilePath(w.root)}.tmp-${process.pid}`;
/** Re-point the registry checkpoint at given on-disk bytes (same inode), as the journal fixtures do. */
function rebind(w, bytes) {
  const st = realFs.lstatSync(w.journal(), { bigint: true });
  const cp = computeApiJournalCheckpoint(st, bytes, bytes.toString('utf8').split('\n').length - 1);
  const snap = readExistingRegistryV2(w.root);
  snap.environmentsById[SLOT].apiFoundation.journal = cp;
  writeRegistry(w.root, snap);
}

// ================================================================== admission-stage failures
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
test('joint: stale session, pendingSpawn, exact node identity drift and foreign Pod refuse with zero spawn and unchanged bytes', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    const reg = w.bytes();
    const jr = jbytes(w);
    const cases = {
      'stale session generation': { session: { ...a.session, apiFoundation: { ...a.session.apiFoundation, generation: 99, deploymentUid: FOREIGN } } },
      'pendingSpawn': { pending: true },
      'node identity drift': { mutate: (live) => { live.pods[0].spec.nodeName = 'some-other-node'; } },
      'container identity drift': { mutate: (live) => { live.pods[0].status.containerStatuses[0].imageID = `docker.io/library/x@sha256:${'9'.repeat(64)}`; } },
      'foreign Pod owner': { mutate: (live) => { live.pods[0].metadata.ownerReferences[0].uid = FOREIGN; } },
    };
    for (const [label, c] of Object.entries(cases)) {
      const live = structuredClone(a.live);
      c.mutate?.(live);
      ex.box.live = live;
      ex.box.pendingSpawn = c.pending === true;
      const over = c.session ? { readSession: () => structuredClone(c.session) } : {};
      const r = await ex.op('submit', MISSION, { input: INPUT }, over);
      assert.equal(r.outcome, 'refused', `${label}: ${JSON.stringify(r)}`);
      assert.equal(r.durable, false, label);
      assert.equal(ex.calls.length, 0, `${label}: zero command`);
      assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr), `${label}: no registry/journal effect`);
    }
    assert.deepEqual(w.cmd, []);
  });
});

test('joint: wrong Run refuses and writes nothing; identity loss after close is unknown, freezes, never a clean ack', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'acknowledged');
    const reg = w.bytes();
    const jr = jbytes(w);
    ex.box.script = () => ({ replyFor: (item) => ({ status: 200, body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', state: 'running' } }) });
    const wrong = await ex.op('reconcile', MISSION, { input: INPUT });
    assert.equal(wrong.outcome, 'refused');
    assert.equal(wrong.code, 'api-run-mismatch');
    assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr));
    // identity drift after the child closed: unknown, journal frozen
    ex.box.script = (call) => ({ onFrame: () => { a.live.pods[0].status.containerStatuses[0].containerID = 'containerd://restarted'; } });
    const m2 = 'b0000000-0000-4000-8000-000000000002';
    const drift = await ex.op('submit', m2, { input: INPUT });
    assert.equal(drift.outcome, 'unknown', JSON.stringify(drift));
    assert.equal(drift.code, 'identity-drift');
    assert.deepEqual(types(w).slice(-2), ['intent', 'unknown']);
    assert.ok(!types(w).slice(-2).includes('ack'));
    const callsBefore = ex.calls.length;
    ex.box.script = null;
    a.live.pods[0].status.containerStatuses[0].containerID = 'containerd://c0';
    const blocked = await ex.op('submit', 'b0000000-0000-4000-8000-000000000003', { input: INPUT });
    assert.equal(blocked.code, 'api-journal-frozen');
    assert.equal(ex.calls.length, callsBefore, 'no new command while unresolved');
  });
});

test('joint: fresh image proof with changed admitted node tuple refuses before dispatch', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    const registry = w.bytes();
    const journal = jbytes(w);
    for (const key of ['targetDigest', 'manifestDigest', 'configId']) {
      const changed = binding();
      changed.nodes[NODES[0]][key] = `sha256:${'8'.repeat(64)}`;
      const r = await ex.op('submit', MISSION, { input: INPUT }, { verifyImage: () => changed });
      assert.equal(r.outcome, 'refused', key);
      assert.equal(r.code, 'api-exec-not-ready', key);
      assert.equal(ex.calls.length, 0, key);
      assert.ok(w.bytes().equals(registry) && jbytes(w).equals(journal), key);
    }
  });
});

const BAD_D08_INVENTORIES = {
  unknown: () => ({ kind: 'unknown', reason: 'read-fault' }),
  'orphan pod': (o) => {
    const i = ordinaryD08Inventory(NS_UID)(o);
    i.items = [{ kind: 'Pod', metadata: { name: 'game-api-orphan', namespace: o.namespace, uid: '00000000-0000-4000-8000-0000000000e1', labels: { app: 'game-api' } } }];
    return i;
  },
  'marked enabled deployment': (o) => {
    const i = ordinaryD08Inventory(NS_UID)(o);
    i.items = [{
      kind: 'Deployment',
      metadata: { name: 'game-api', namespace: o.namespace, uid: '00000000-0000-4000-8000-0000000000a1', generation: 3, labels: { app: 'game-api', 'offscreen.dev/slot': o.slotId, 'offscreen.dev/owner': 'offscreen-dev', 'offscreen.rpg/profile': 'dev-slot' } },
      spec: { replicas: 1, selector: { matchLabels: { app: 'game-api' } }, template: { metadata: { annotations: { 'offscreen.dev/d08-launch': 'x' } }, spec: { containers: [{ name: 'api', env: [{ name: 'D08_FIXTURE', value: 'x' }] }] } } },
      status: { observedGeneration: 3 },
    }];
    return i;
  },
};

test('joint: D08 exec fence refuses api-exec-d08 for unknown, orphan or enabled-marked inventory; nothing spawned', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    const registry = w.bytes();
    for (const [key, inv] of Object.entries(BAD_D08_INVENTORIES)) {
      const r = await ex.op('submit', MISSION, { input: INPUT }, { readD08Inventory: inv });
      assert.equal(r.outcome, 'refused', key);
      assert.equal(r.code, 'api-exec-d08', key);
      assert.equal(ex.calls.length, 0, key);
      assert.ok(w.bytes().equals(registry), key);
    }
  });
});

test('joint: child close failure retains lock and journal, no ack, lock busy until released', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    let held = null;
    ex.box.script = () => ({ hang: true });
    const r = await ex.op('submit', MISSION, { input: INPUT }, {
      timeouts: { attemptMs: 20, termGraceMs: 20, settleMs: 20 },
      acquireLock: (o) => { held = acquireSlotOperationLock(o); return held; },
    });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-exec-unsettled');
    assert.deepEqual(ex.calls[0].kills, ['SIGTERM', 'SIGKILL']);
    assert.throws(() => acquireSlotOperationLock({ registryRoot: w.root, slotId: SLOT, tryOnly: true }), (e) => e.id === 'slot-operation-busy');
    assert.deepEqual(types(w), ['intent']);
    held.release();
  });
});

test('joint: journal fsync failure refuses before any command; no ack and no clean release', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    const reg = w.bytes();
    const r = await ex.op('submit', MISSION, { input: INPUT }, {
      journalFs: fsWith({ fsyncSync: () => { throw Object.assign(new Error('EIO'), { code: 'EIO' }); } }),
    });
    assert.equal(r.ok, false);
    assert.notEqual(r.outcome, 'acknowledged');
    assert.equal(r.durable, false);
    assert.equal(ex.calls.length, 0, 'zero command after a non-durable intent');
    assert.ok(w.bytes().equals(reg), 'registry checkpoint never advanced');
    assert.ok(!types(w).includes('ack'));
  });
});

test('joint: read-only reconcile recovers a lost response from the original input only; no second intent, no cancel', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    ex.box.script = (call) => (call.frame.items[0].verb === 'submit' ? { stdout: '', code: 1 } : undefined);
    const lost = await ex.op('submit', MISSION, { input: INPUT });
    assert.equal(lost.outcome, 'unknown');
    ex.box.script = null;
    const before = ex.calls.length;
    const reg = w.bytes();
    const jr = jbytes(w);
    const diff = await ex.op('reconcile', MISSION, { input: 'api-e1-mismatch-b' });
    assert.equal(diff.code, 'api-input-mismatch');
    assert.equal(ex.calls.length, before);
    assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr));
    const ok = await ex.op('reconcile', MISSION, { input: INPUT });
    assert.equal(ok.outcome, 'observed');
    assert.equal(ok.runId, runFor(MISSION));
    assert.deepEqual(types(w), ['intent', 'unknown', 'ack']);
    assert.deepEqual(ex.calls.map((c) => c.frame.items[0].verb), ['submit', 'reconcile']);
    assert.ok(ex.calls.every((c) => c.kills.length === 0));
  });
});

// ================================================================== bound journal custody (JOURNAL-CUSTODY)
const NEW_MISSION = 'b0000000-0000-4000-8000-0000000000aa';
/** Every warm-use surface refuses; a verified emergency park still succeeds and never releases the lane. */
async function assertWarmRefusedButEmergencyParkAllowed(w, a, ex, label) {
  const calls = ex.calls.length;
  const reg = w.bytes();
  const jr = jbytes(w);
  // exec
  const sub = await ex.op('submit', NEW_MISSION, { input: INPUT });
  assert.equal(sub.ok, false, `${label}: exec`);
  assert.notEqual(sub.outcome, 'acknowledged', label);
  assert.equal(ex.calls.length, calls, `${label}: zero command`);
  assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr), `${label}: no adoption/repair`);
  // continuity -> ready
  const c = continuity(w);
  assert.equal(c.state, 'invalid', `${label}: ${JSON.stringify(c)}`);
  const runtime = classifyApiFoundation({
    record: w.api(), observation: a.live, namespace: NS, session: a.session.apiFoundation, imageProof: binding(), manifest: a.ho.manifestDocument, ownership: ACTIVE_OWN,
  });
  assert.equal(runtime.state, 'ready', `${label}: runtime identity alone is healthy`);
  const status = buildApiStatus({ runtime, continuity: c });
  assert.equal(status.ready, false, label);
  assert.ok(status.reasons.includes('journal-invalid'), label);
  // warm activation
  const pend = { ...w.api(), phase: 'activation-pending' };
  const events = [];
  const act = completeApiActivation({
    api: { casApi: () => events.push('cas') }, record: pend, session: { generation: 1 },
    classification: classifyApiFoundation({ record: pend, observation: a.live, namespace: NS, session: { generation: 1 }, imageProof: binding(), manifest: a.ho.manifestDocument, ownership: ACTIVE_OWN }),
    continuity: c, persistSession: () => events.push('persist'),
  });
  assert.equal(act.ok, false, label);
  assert.deepEqual(events, [], label);
  // verified emergency park: allowed, lane frozen, never released
  const park = parkWires(w, a);
  const r = park.run();
  assert.equal(r.ok, true, `${label}: ${JSON.stringify(r)}`);
  assert.equal(r.apiFoundation.laneReleased, false, label);
  assert.equal(r.apiFoundation.laneFrozen, true, label);
  assert.equal(r.apiFoundation.continuity.state, 'invalid', label);
  assert.equal(w.api().phase, 'parked', label);
  assert.ok(park.events.indexOf('api:patch') < park.events.indexOf('worker:patch'), label);
}

const replaceInode = (w) => {
  const copy = join(w.base, 'swap.jsonl');
  copyFileSync(w.journal(), copy);
  renameSync(copy, w.journal());
};

test('joint: journal replaced (new inode) after an acknowledged mission refuses warm exec/ready/activation; emergency park allowed', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'acknowledged');
    replaceInode(w);
    await assertWarmRefusedButEmergencyParkAllowed(w, a, ex, 'replacement after ack');
  });
});

test('joint: journal replaced after an unresolved intent refuses warm use; emergency park allowed with the lane frozen', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    ex.box.script = (call) => (call.frame.items[0].verb === 'submit' ? { stdout: '', code: 1 } : undefined);
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'unknown');
    ex.box.script = null;
    replaceInode(w);
    await assertWarmRefusedButEmergencyParkAllowed(w, a, ex, 'replacement after unresolved intent');
  });
});

test('joint: same-inode truncation to an earlier valid prefix (after ack) refuses warm use; no repair or regrowth', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'acknowledged');
    const rec = w.api();
    const header = encodeApiJournalHeader({ slotId: SLOT, namespaceUid: rec.namespaceUid, temporalNamespaceId: rec.temporalNamespaceId, createAttemptId: rec.createAttemptId }).length;
    const ino = realFs.statSync(w.journal()).ino;
    truncateSync(w.journal(), header);
    assert.equal(realFs.statSync(w.journal()).ino, ino, 'same inode');
    await assertWarmRefusedButEmergencyParkAllowed(w, a, ex, 'same-inode prefix');
    assert.equal(jbytes(w).length, header);
  });
});

test('joint: stale checkpoint CAS is refused without effect; failed checkpoint CAS on the ack is unknown and leaves the suffix uncommitted', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'acknowledged');
    const old = w.api();
    assert.equal((await ex.op('get', MISSION, { runId: runFor(MISSION) })).outcome, 'observed');
    // a second writer holding the old predecessor cannot move the checkpoint
    const lock = w.lock();
    const reg = w.bytes();
    assert.throws(() => compareAndWriteApiFoundation({
      registryRoot: w.root, slotId: SLOT, slotLock: lock, expected: { ...old, journal: { ...old.journal, records: old.journal.records - 1 } }, next: { ...old, phase: 'park-incomplete' },
    }));
    assert.ok(w.bytes().equals(reg));
    lock.release();
    // failed publication on the next ack: unknown, never a credited ack
    let armed = false;
    const m2 = 'b0000000-0000-4000-8000-000000000002';
    ex.box.script = () => ({ onFrame: () => { armed = true; } });
    const r = await ex.op('submit', m2, { input: INPUT }, {
      journalFs: fsWith({ fsyncSync: (fd) => { if (armed) { armed = false; mkdirSync(regTmp(w)); } return realFs.fsyncSync(fd); } }),
    });
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.code, 'journal-failure');
    assert.equal(r.durable, false);
    ex.box.script = null;
    rmSync(regTmp(w), { recursive: true, force: true });
    assert.equal(w.api().journal.records, 4, 'checkpoint covers header, intent, ack, 2nd intent; the failed ack is not credited');
    await assertWarmRefusedButEmergencyParkAllowed(w, a, ex, 'failed checkpoint CAS');
  });
});

test('joint: recovery capacity: a full journal still reconciles an unsettled intent but refuses a new mission', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    const rec = w.api();
    const scope = { slotId: SLOT, namespaceUid: rec.namespaceUid, temporalNamespaceId: rec.temporalNamespaceId };
    const AT = '2026-11-30T10:00:00.000Z';
    const WBIND = rec.workerBinding;
    const lines = [];
    let n = 1;
    const add = (r) => { lines.push(JSON.stringify(normalizeApiJournalRecord({ ...r, n }, scope))); n += 1; };
    const intentOf = (opId, missionId) => ({
      v: 1, type: 'intent', opId, missionId, workflowId: `agent-core-e1-${missionId}`, input: 'x', slotId: SLOT, namespaceUid: scope.namespaceUid,
      temporalNamespaceId: scope.temporalNamespaceId, apiDeploymentUid: DEP_UID, apiImageDigest: DIGEST, workerBinding: WBIND, podUid: POD_UID, at: AT,
    });
    const op = (i) => `a1000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    for (let c = 0; c < 681; c += 1) {
      const runId = `f${String(c).padStart(7, '0')}-0000-4000-8000-000000000000`;
      add(intentOf(op(c), `b${String(c).padStart(7, '0')}-0000-4000-8000-000000000000`));
      add({ v: 1, type: 'ack', opId: op(c), runId, at: AT });
      add({ v: 1, type: 'observation', opId: op(c), runId, state: 'completed', outcome: COMPLETED, at: AT });
    }
    const lastMission = 'b0000000-0000-4000-8000-000000000500';
    add(intentOf(op(9000), lastMission));
    const header = jbytes(w).subarray(0, encodeApiJournalHeader({ ...scope, createAttemptId: rec.createAttemptId }).length);
    const bytes = Buffer.concat([header, Buffer.from(`${lines.join('\n')}\n`)]);
    writeFileSync(w.journal(), bytes);
    rebind(w, bytes);
    assert.equal(w.api().journal.records, 2045);
    assert.equal((await ex.op('submit', 'b0000000-0000-4000-8000-000000000501', { input: 'x' })).code, 'api-journal-frozen');
    ex.box.script = () => ({ replyFor: completedBody });
    const r = await ex.op('reconcile', lastMission, { input: 'x' });
    assert.equal(r.outcome, 'observed');
    assert.equal(w.api().journal.records, 2047, 'ack + terminal fit the reserved room');
    const full = jbytes(w);
    const refused = await ex.op('submit', 'b0000000-0000-4000-8000-000000000502', { input: 'x' });
    assert.equal(refused.code, 'api-journal-capacity');
    assert.ok(jbytes(w).equals(full));
    assert.equal(ex.calls.length, 1, 'only the reconcile ran');
  });
});

// ================================================================== 16 proof-only mismatch vs ordinary refusal
test('joint: 16 proof-only changed-input mismatch is distinct from ordinary CLI refusal; intent, Run and bytes unchanged', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    const original = 'api-e1-mismatch-a';
    assert.equal((await ex.op('submit', MISSION, { input: original })).outcome, 'acknowledged');
    ex.box.script = () => ({ replyFor: completedBody });
    assert.equal((await ex.op('reconcile', MISSION, { input: original })).state, 'completed');
    const reg = w.bytes();
    const jr = jbytes(w);
    const typesBefore = types(w);
    const callsBefore = ex.calls.length;
    // ordinary CLI surface: different input refuses with zero helper calls
    ex.box.script = null;
    const ordinary = await ex.op('reconcile', MISSION, { input: 'api-e1-mismatch-b' });
    assert.equal(ordinary.outcome, 'refused');
    assert.equal(ordinary.code, 'api-input-mismatch');
    assert.equal(ex.calls.length, callsBefore);
    // proof-only route: authorized, injected native 409 (a fixture reply, NOT a native PASS)
    ex.box.script = () => ({ replyFor: () => ({ status: 409, body: { code: 'execution-mismatch' } }) });
    const proof = await proveChangedInputReconcile(
      { registryRoot: w.root, slotId: SLOT, qualificationRunId: QRUN, candidateSha: SHA, missionId: MISSION, runId: runFor(MISSION) }, ex.deps(),
    );
    assert.equal(proof.outcome, 'mismatch-observed', JSON.stringify(proof));
    assert.equal(proof.code, 'execution-mismatch');
    assert.equal(proof.runId, runFor(MISSION));
    assert.equal(proof.durable, false);
    assert.notEqual(proof.outcome, ordinary.outcome);
    assert.equal(ex.calls.length, callsBefore + 1);
    assert.equal(ex.calls.at(-1).frame.items[0].input, 'api-e1-mismatch-b');
    assert.deepEqual(ex.calls.slice(callsBefore).map((c) => c.frame.items[0].verb), ['reconcile']);
    assert.ok(w.bytes().equals(reg) && jbytes(w).equals(jr), 'registry and journal unchanged by the proof');
    assert.deepEqual(types(w), typesBefore);
    // an unauthorized caller never reaches the helper
    const unauth = await proveChangedInputReconcile(
      { registryRoot: w.root, slotId: SLOT, qualificationRunId: 'x', candidateSha: SHA, missionId: MISSION, runId: runFor(MISSION) }, ex.deps(),
    ).then((x) => x, (e) => ({ ok: false, threw: e.id }));
    assert.equal(unauth.ok, false);
    assert.equal(ex.calls.length, callsBefore + 1);
    // the bound intent and Run are unchanged
    assert.equal(w.api().journal.records, 4);
  });
});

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

test('joint: parked pair re-admits exact retained identities and hands off a fresh generation', async () => {
  await withWorld(async (w) => {
    const { a, ex } = await activeWorld(w);
    const submit = await ex.op('submit', MISSION, { input: INPUT });
    assert.equal(submit.outcome, 'acknowledged');
    const park = parkWires(w, a);
    assert.equal(park.run().ok, true);
    for (const l of w.locks) l.release();
    const parkedApi = w.api();
    const parkedWorker = w.worker();
    const journal = jbytes(w);
    // Reflect the observed zero park in the next injected inventory, with an
    // advanced Deployment generation and the same exact retained UID.
    w.cluster.api.metadata.generation = 3;
    w.cluster.api.spec.replicas = 0;
    w.cluster.worker.spec.replicas = 0;
    const mark = w.trace.length;
    const warm = await activateFresh(w, {
      retained: parkedWorker,
      liveOptions: { generation: 4, podUid: '66666666-6666-4666-8666-666666666662' },
    });
    assert.equal(warm.pair.mode, 'retained');
    assert.equal(warm.ho.generation, 3);
    assert.equal(warm.session.apiFoundation.generation, 4);
    assert.equal(w.api().deploymentUid, parkedApi.deploymentUid);
    assert.equal(w.worker().deploymentUid, parkedWorker.deploymentUid);
    assert.deepEqual(w.api().binding, parkedApi.binding);
    assert.deepEqual(w.api().journal, parkedApi.journal);
    assert.ok(jbytes(w).equals(journal));
    assert.equal(w.trace.slice(mark).filter((e) => /create-(worker|api)$/.test(e)).length, 0);
    // A different session incarnation serves the original acknowledged Run.
    warm.session.pid = 4243;
    warm.session.processStartTicks = '200';
    warm.session.startedAt = '2026-11-30T00:00:00.000Z';
    const resumed = operator(w, warm, { deps: { processDeps: { pidAlive: () => true, readStartTicks: () => '200' } } });
    const read = await resumed.op('get', MISSION, { runId: runFor(MISSION) });
    assert.equal(read.outcome, 'observed');
    assert.equal(resumed.calls.length, 1);
    assert.equal(resumed.calls[0].frame.items[0].verb, 'get');
    assert.ok(jbytes(w).equals(journal), 'running GET is read-only');
  });
});

test('joint: a separate Node process reopens the bound unresolved intent without changing custody', async () => {
  await withWorld(async (w) => {
    const { ex } = await activeWorld(w);
    ex.box.script = () => ({ stdout: '', code: 1 });
    assert.equal((await ex.op('submit', MISSION, { input: INPUT })).outcome, 'unknown');
    const registry = w.bytes();
    const journal = jbytes(w);
    const registryUrl = new URL('../src/domain/dev-worktree-registry.mjs', import.meta.url).href;
    const journalUrl = new URL('../src/application/dev-api-foundation-journal.mjs', import.meta.url).href;
    const script = `
      import assert from 'node:assert/strict';
      import { acquireSlotOperationLock } from ${JSON.stringify(registryUrl)};
      import { openApiJournal, closeApiJournal, apiJournalFreeze } from ${JSON.stringify(journalUrl)};
      const registryRoot = process.argv[1];
      const slotId = process.argv[2];
      const slotLock = acquireSlotOperationLock({ registryRoot, slotId, tryOnly: true });
      try {
        const h = openApiJournal({ registryRoot, slotId, slotLock, readOnly: true });
        try {
          assert.equal(h.fold.state.ops.size, 1);
          assert.equal(apiJournalFreeze(h.fold.state).frozen, true);
        } finally { closeApiJournal(h); }
      } finally { slotLock.release(); }
    `;
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', script, w.root, SLOT], { encoding: 'utf8', timeout: 10000 });
    assert.equal(child.status, 0, child.stderr || String(child.error ?? ''));
    assert.ok(w.bytes().equals(registry) && jbytes(w).equals(journal));
    ex.box.script = () => ({ replyFor: completedBody });
    const recovered = await ex.op('reconcile', MISSION, { input: INPUT });
    assert.equal(recovered.outcome, 'observed');
    assert.equal(ex.calls.length, 2);
    assert.equal(ex.calls[1].frame.items[0].verb, 'reconcile');
    assert.equal(types(w).filter((t) => t === 'intent').length, 1);
  });
});

test('joint: unselected retained parked API is verified at zero only: never built, created, scaled, activated or written', async () => {
  await withWorld(async (w) => {
    w.registryOwner = () => registryOwner(w);
    const a = await activeWorld(w).then((x) => x.a);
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
