// API-E1-14 T04: lifecycle discrimination fixtures. Injected observation only;
// no cluster, network or child process.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import { classifyApiFoundation } from '../src/application/dev-api-foundation-observation.mjs';
import { observeV2SessionOwnership } from '../src/domain/dev-environment-session.mjs';

const SLOT = 'dev-1';
const NS = 'offscreen-dev-1';
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const RS_UID = '77777777-7777-4777-8777-777777777777';
const POD_UID = '66666666-6666-4666-8666-666666666661';
const POD_UID2 = '66666666-6666-4666-8666-666666666662';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const MAN = `sha256:${'d'.repeat(64)}`;
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const REF = `offscreen-dev-workspace:api-foundation-${FP}`;
const WREF = `offscreen-dev-workspace:agent-${'e'.repeat(64)}`;

const binding = () => ({
  ref: REF, fingerprint: FP, digest: DIGEST,
  nodes: Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST }])),
});
const proof = () => structuredClone(binding());
const manifest = (replicas = 1) =>
  renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 13104 } }, {
    agentWorker: { ref: WREF, bundleSha256: '9'.repeat(64), namespaceId: TEMPORAL_ID, replicas: 1, memoryProfile: 'lean' },
    apiFoundation: { ref: REF, namespaceId: TEMPORAL_ID, replicas },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'api-foundation');
const apiRecord = (over = {}) => ({
  version: 1, phase: 'active', namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: DEP_UID,
  createAttemptId: ATTEMPT, desiredReplicas: 1, binding: binding(),
  workerBinding: { deploymentUid: WORKER_UID, ref: WREF, digest: DIGEST, bundleSha256: '9'.repeat(64), temporalNamespaceId: TEMPORAL_ID },
  manifestSha256: '8'.repeat(64),
  journal: { device: '1', inode: '2', records: 1, bytes: 10, sha256: '0'.repeat(64) },
  ...over,
});

/** Healthy live objects derived from the authored manifest. */
function live({ generation = 2, replicas = 1, pods = null } = {}) {
  const doc = manifest(replicas);
  const tl = doc.spec.template.metadata.labels;
  const deployment = {
    metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID, generation, labels: { ...doc.metadata.labels },
      annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: structuredClone(doc.spec),
    status: { observedGeneration: generation, replicas, updatedReplicas: replicas, readyReplicas: replicas, availableReplicas: replicas },
  };
  const rs = {
    metadata: { uid: RS_UID, ownerReferences: [{ kind: 'Deployment', uid: DEP_UID, controller: true }], annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: { replicas, template: { metadata: { labels: { ...tl, 'pod-template-hash': 'h' } }, spec: structuredClone(doc.spec.template.spec) } },
  };
  const mkPod = (uid, node) => ({
    metadata: { name: `api-foundation-h-${uid.slice(-1)}`, uid, labels: { ...tl, 'pod-template-hash': 'h' }, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID, controller: true }] },
    spec: { ...structuredClone(doc.spec.template.spec), nodeName: node },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }],
      containerStatuses: [{ name: 'api-foundation', containerID: 'containerd://c0', restartCount: 0, ready: true, image: REF, imageID: `docker.io/library/x@${DIGEST}` }] },
  });
  const podList = pods ?? [mkPod(POD_UID, NODES[0]), mkPod(POD_UID2, NODES[1])].slice(0, replicas);
  return {
    doc, mkPod,
    observation: { ok: true, namespaceObject: { name: NS, uid: NS_UID }, deployment, replicaSets: [rs], pods: podList, services: [] },
  };
}
const ACTIVE = { state: 'active', reason: 'ok', incarnation: { pid: 1, processStartTicks: '100' } };
const classify = (l, over = {}) =>
  classifyApiFoundation({ record: apiRecord(), observation: l.observation, namespace: NS, session: { generation: 2 }, imageProof: proof(), manifest: l.doc, ownership: ACTIVE, ...over });

// ================================================================ classification

test('healthy exact API classifies ready/required with Pod UIDs and generation', () => {
  const l = live();
  const c = classify(l);
  assert.equal(c.state, 'ready', JSON.stringify(c));
  assert.equal(c.required, true);
  assert.deepEqual(c.podUids, [POD_UID]);
  assert.equal(c.generation, 2);
});

test('missing or wrong image proof is never ready', () => {
  const l = live();
  const missing = classify(l, { imageProof: null });
  assert.equal(missing.state, 'pending');
  assert.ok(missing.reasons.includes('image-proof-missing'));
  const wrong = proof();
  wrong.digest = `sha256:${'f'.repeat(64)}`;
  const c = classify(l, { imageProof: wrong });
  assert.equal(c.state, 'mismatch');
  assert.ok(c.reasons.includes('image-proof-mismatch'));
});

test('wrong Pod image identity, unadmitted node and bad Pod UID each refuse ready', () => {
  let l = live();
  l.observation.pods[0].status.containerStatuses[0].imageID = `docker.io/library/x@sha256:${'9'.repeat(64)}`;
  assert.equal(classify(l).state, 'stale');
  assert.ok(classify(l).reasons.includes('image-identity'));

  l = live();
  l.observation.pods[0].spec.nodeName = 'some-other-node';
  assert.ok(classify(l).reasons.includes('node-not-admitted'));
  assert.notEqual(classify(l).state, 'ready');

  l = live();
  l.observation.pods[0].metadata.uid = 'not-a-uuid';
  assert.ok(classify(l).reasons.includes('pod-uid-invalid'));

  l = live();
  l.observation.pods[0].status.containerStatuses[0].image = 'busybox:latest';
  assert.ok(classify(l).reasons.includes('image-identity'));
});

test('wrong Deployment UID or namespace UID is a mismatch', () => {
  let l = live();
  l.observation.deployment.metadata.uid = OTHER();
  assert.ok(classify(l).reasons.includes('uid-mismatch'));
  l = live();
  l.observation.namespaceObject.uid = OTHER();
  assert.ok(classify(l).reasons.includes('namespace-uid-mismatch'));
  l = live();
  l.observation.deployment = null;
  assert.equal(classify(l).state, 'mismatch');
});
function OTHER() { return '99999999-9999-4999-8999-999999999999'; }

test('extra Pods, foreign Pods and terminating Pods are never ready', () => {
  let l = live({ replicas: 1 });
  l.observation.pods.push(l.mkPod(POD_UID2, NODES[1]));
  const extra = classify(l);
  assert.equal(extra.state, 'mismatch');
  assert.ok(extra.reasons.includes('extra-pods'));

  l = live();
  const foreign = l.mkPod(POD_UID2, NODES[1]);
  foreign.metadata.ownerReferences = [{ kind: 'ReplicaSet', uid: OTHER(), controller: true }];
  l.observation.pods.push(foreign);
  assert.ok(classify(l).reasons.includes('foreign-pods'));

  l = live();
  const dying = l.mkPod(POD_UID2, NODES[1]);
  dying.metadata.deletionTimestamp = '2026-11-30T00:00:00Z';
  l.observation.pods.push(dying);
  const c = classify(l);
  assert.equal(c.state, 'pending');
  assert.ok(c.reasons.includes('terminating-pods'));
});

test('generation: baseline equal while pending is not advanced; active needs exact session generation', () => {
  const l = live({ generation: 2 });
  const pend = classify(l, { record: apiRecord({ phase: 'activation-pending' }), session: { generation: 2 } });
  assert.equal(pend.state, 'pending');
  assert.ok(pend.reasons.includes('generation-not-advanced'));
  assert.equal(classify(l, { record: apiRecord({ phase: 'activation-pending' }), session: { generation: 1 } }).state, 'ready');
  assert.ok(classify(l, { session: { generation: 1 } }).reasons.includes('generation-mismatch'));
  assert.ok(classify(l, { session: undefined }).reasons.includes('session-generation-invalid'));
});

test('exposure Service or drifted template refuses ready', () => {
  let l = live();
  l.observation.services = [{ metadata: { name: 'api-foundation' }, spec: { selector: { app: 'api-foundation' } } }];
  assert.ok(classify(l).reasons.includes('exposure-service'));
  l = live();
  l.observation.deployment.spec.template.spec.containers[0].image = 'evil:latest';
  assert.notEqual(classify(l).state, 'ready');
});

// ================================================================ process ownership (DER01)

const OWNER = {
  slotId: SLOT, worktreePath: '/canonical/checkout-1', cluster: 'kind-offscreen-dev', namespace: NS,
  ports: { game: 13104, control: 13105, tilt: 13106, spare: 13107 }, processIdentity: null, lease: null, resourceUids: { namespace: 'uid-1' },
};
const SESSION = {
  slotId: SLOT, namespace: NS, checkoutPath: '/canonical/checkout-1', gamePort: 13104, tiltPort: 13106,
  pid: 4242, processStartTicks: '100', forwardPid: null, forwardStartTicks: null, startedAt: '2026-11-29T00:00:00.000Z',
};
const ownership = (ticks) =>
  observeV2SessionOwnership({ owner: OWNER, session: SESSION, processDeps: { pidAlive: () => true, readStartTicks: () => ticks }, checkout: '/canonical/checkout-1' });

test('null legacy lease with matching process ticks is valid active ownership and API ready', () => {
  const own = ownership('100');
  assert.equal(own.state, 'active', JSON.stringify(own));
  assert.ok(own.incarnation);
  assert.equal(classify(live(), { ownership: own }).state, 'ready');
});

test('wrong process ticks never yield ready', () => {
  const own = ownership('999');
  assert.notEqual(own.state, 'active');
  const c = classify(live(), { ownership: own });
  assert.notEqual(c.state, 'ready');
  assert.equal(c.ok, false);
  // unobserved/unknown process is unknown, never absent or ready
  assert.equal(classify(live(), { ownership: { state: 'unknown', reason: 'x' } }).state, 'unknown');
});

test('parked record is verified only at exact UID/zero/no Pods; unknown observation is never parked', () => {
  const rec = apiRecord({ phase: 'parked', desiredReplicas: 0 });
  const l = live({ replicas: 0 });
  assert.equal(classify(l, { record: rec }).state, 'parked');
  const notZero = live({ replicas: 1 });
  assert.equal(classify(notZero, { record: rec }).state, 'parked-violation');
  assert.equal(classify(l, { record: rec, observation: { ok: false } }).state, 'unknown');
  assert.equal(classify(l, { record: undefined }).state, 'not-selected');
});

// ================================================================ park (T02)
import { parkOwnedApiFoundation } from '../src/application/dev-api-foundation-park.mjs';

const LOCK = { isHeld: () => true };
const dep0 = (replicas, extra = {}) => ({
  metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID, resourceVersion: '7', labels: { 'offscreen.dev/slot': SLOT }, ...extra },
  spec: { replicas },
});
const rsAt = (n) => ({ metadata: { uid: RS_UID, ownerReferences: [{ kind: 'Deployment', uid: DEP_UID }] }, spec: { replicas: n }, status: { replicas: n } });
const obsOf = (deployment, { pods = [], rs = [rsAt(0)], nsUid = NS_UID } = {}) => ({
  ok: true, namespaceObject: { name: NS, uid: nsUid }, deployment, replicaSets: rs, pods, services: [],
});
const ownedPod = { metadata: { uid: POD_UID, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID }] } };

function parkHarness({ observations, record = apiRecord(), patchStatus = 0, verifyJournal, casFail = null, timeoutMs = 3000 } = {}) {
  const events = [];
  const queue = [...observations];
  let clock = 0;
  const deps = {
    observe: () => { events.push('observe'); return queue.length > 1 ? queue.shift() : queue[0]; },
    patchReplicasZero: (_ns, ops) => { events.push(['patch', ops]); return { status: patchStatus }; },
    sleep: (ms) => { clock += ms; events.push('sleep'); },
    now: () => clock,
    cas: ({ expected, next }) => { events.push(`cas:${expected.phase}->${next.phase}`); if (casFail?.(next)) throw new Error('cas'); },
    verifyJournal: verifyJournal ?? (() => ({ checkpoint: record.journal })),
  };
  const run = (over = {}) => parkOwnedApiFoundation({ record, slotId: SLOT, namespace: NS, registryRoot: '/unused', slotLock: LOCK, deps, timeoutMs, ...over });
  return { events, run };
}

test('park scales only the exact UID/resourceVersion to zero, journals park-incomplete first, parks only after zero + no children', () => {
  const h = parkHarness({ observations: [obsOf(dep0(1), { rs: [rsAt(1)], pods: [ownedPod] }), obsOf(dep0(0), { rs: [rsAt(1)], pods: [ownedPod] }), obsOf(dep0(0))] });
  const r = h.run();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.record.phase, 'parked');
  assert.equal(r.record.desiredReplicas, 0);
  const order = h.events.filter((e) => typeof e !== 'string' || e.startsWith('cas'));
  assert.equal(order[0], 'cas:active->park-incomplete');
  const patch = order[1];
  assert.equal(patch[0], 'patch');
  assert.deepEqual(patch[1].map((o) => `${o.op}:${o.path}`), ['test:/metadata/uid', 'test:/metadata/resourceVersion', 'replace:/spec/replicas']);
  assert.equal(patch[1][0].value, DEP_UID);
  assert.equal(order.at(-1), 'cas:park-incomplete->parked');
  assert.ok(h.events.includes('sleep'), 'waited for the Pod to settle');
  assert.equal(r.laneReleased, false);
});

test('surviving Pods past the quiescence budget keep park-incomplete, never parked', () => {
  const h = parkHarness({ observations: [obsOf(dep0(1), { pods: [ownedPod], rs: [rsAt(1)] }), obsOf(dep0(0), { pods: [ownedPod], rs: [rsAt(1)] })], timeoutMs: 3000 });
  const r = h.run();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'api_foundation_not_quiescent');
  assert.equal(r.record.phase, 'park-incomplete');
  assert.ok(!h.events.includes('cas:park-incomplete->parked'));
});

test('failed scale (patch error, readback still nonzero) is scale_failed with no parked write', () => {
  const h = parkHarness({ observations: [obsOf(dep0(1), { rs: [rsAt(1)] })], patchStatus: 1 });
  const r = h.run();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'api_foundation_scale_failed');
  assert.equal(r.record.phase, 'park-incomplete');
  assert.equal(r.laneReleased, false);
  assert.equal(h.events.filter((e) => Array.isArray(e)).length, 1, 'exactly one patch attempt, no retry');
});

test('uncertain patch whose readback proves exact zero still settles', () => {
  const h = parkHarness({ observations: [obsOf(dep0(1)), obsOf(dep0(0))], patchStatus: 1 });
  assert.equal(h.run().ok, true);
});

test('wrong Deployment UID or namespace UID: no patch, no write, never adopted', () => {
  for (const o of [obsOf(dep0(1, { uid: OTHER() })), obsOf(dep0(1), { nsUid: OTHER() }), obsOf(null)]) {
    const h = parkHarness({ observations: [o] });
    const r = h.run();
    assert.equal(r.ok, false);
    assert.equal(h.events.some((e) => Array.isArray(e) || (typeof e === 'string' && e.startsWith('cas'))), false);
  }
});

test('foreign child of the role is refused and never parked', () => {
  const foreignPod = { metadata: { uid: POD_UID2, ownerReferences: [{ kind: 'ReplicaSet', uid: OTHER() }] } };
  const h = parkHarness({ observations: [obsOf(dep0(1)), obsOf(dep0(0), { pods: [foreignPod] })] });
  const r = h.run();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'api_foundation_foreign_child');
  assert.ok(!h.events.includes('cas:park-incomplete->parked'));
});

test('unobservable cluster refuses before any mutation', () => {
  const h = parkHarness({ observations: [{ ok: false }] });
  assert.equal(h.run().reason, 'api_foundation_unobservable');
  assert.equal(h.events.some((e) => Array.isArray(e) || (typeof e === 'string' && e.startsWith('cas'))), false);
});

test('unacknowledged create custody stays park-incomplete/unconfirmed and scales nothing', () => {
  const rec = apiRecord({ phase: 'create-pending', deploymentUid: null, manifestSha256: null, journal: apiRecord().journal });
  const h = parkHarness({ observations: [obsOf(dep0(1))], record: rec });
  const r = h.run();
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'api_foundation_unconfirmed');
  assert.equal(h.events.some((e) => Array.isArray(e)), false);
});

test('missing slot lock refuses park', () => {
  const h = parkHarness({ observations: [obsOf(dep0(0))] });
  assert.equal(h.run({ slotLock: null }).reason, 'api_foundation_lock');
});

test('unresolved-execution emergency park succeeds at quiescence, retains checkpoint/freeze, never reports lane release', () => {
  // valid exact checkpoint with an unresolved fold (fold absent => unresolved)
  const h = parkHarness({ observations: [obsOf(dep0(1), { rs: [rsAt(1)], pods: [ownedPod] }), obsOf(dep0(0))] });
  const r = h.run();
  assert.equal(r.ok, true);
  assert.equal(r.record.phase, 'parked');
  assert.deepEqual(r.record.journal, apiRecord().journal, 'bound checkpoint retained verbatim');
  assert.equal(r.continuity.state, 'valid');
  assert.equal(r.continuity.unresolved, true);
  assert.equal(r.laneFrozen, true);
  assert.equal(r.laneReleased, false);
  assert.equal(r.continuity.newMissionsAllowed, false);
});

test('invalid/replaced journal does not block the safe owned park but freezes the lane', () => {
  const h = parkHarness({
    observations: [obsOf(dep0(1)), obsOf(dep0(0))],
    verifyJournal: () => { throw Object.assign(new Error('x'), { id: 'api-journal-continuity' }); },
  });
  const r = h.run();
  assert.equal(r.ok, true);
  assert.equal(r.continuity.state, 'invalid');
  assert.equal(r.laneFrozen, true);
  assert.equal(r.laneReleased, false);
  assert.deepEqual(r.record.journal, apiRecord().journal);
});

test('busy journal lock during park reports unknown continuity, not corruption', () => {
  const h = parkHarness({
    observations: [obsOf(dep0(0))],
    record: apiRecord({ phase: 'parked', desiredReplicas: 0 }),
    verifyJournal: () => { throw Object.assign(new Error('busy'), { id: 'api-journal-busy' }); },
  });
  const r = h.run();
  assert.equal(r.ok, true);
  assert.equal(r.continuity.state, 'unknown');
  assert.equal(r.laneReleased, false);
});

test('parked record with nonzero replicas is reported as violation without mutation', () => {
  const h = parkHarness({ observations: [obsOf(dep0(1))], record: apiRecord({ phase: 'parked', desiredReplicas: 0 }) });
  assert.equal(h.run().reason, 'api_foundation_parked_violation');
  assert.equal(h.events.some((e) => Array.isArray(e)), false);
});

// ================================================================ continuity / status / activation
import { mkdirSync, mkdtempSync, renameSync, rmSync, truncateSync, writeFileSync, readFileSync, chmodSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  appendCommitted, initializeFreshApiJournal, openApiJournal, closeApiJournal, apiJournalPath,
} from '../src/application/dev-api-foundation-journal.mjs';
import {
  buildApiStatus, completeApiActivation, evaluateApiReadiness, verifyApiContinuity,
} from '../src/application/dev-api-foundation-observation.mjs';
import { collectApiFoundationStatusInput } from '../src/application/dev-status.mjs';
import { acquireSlotOperationLock, readApiFoundationRecord, writeRegistry } from '../src/domain/dev-worktree-registry.mjs';
import { environmentSessionRoot } from '../src/domain/dev-environment-session.mjs';

const WBIND = { deploymentUid: WORKER_UID, ref: WREF, digest: DIGEST, bundleSha256: '9'.repeat(64), temporalNamespaceId: TEMPORAL_ID };
function agentRecord() {
  const nodes = Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST }]));
  return {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: WORKER_UID, createAttemptId: ATTEMPT, phase: 'active',
    binding: { ref: WREF, fingerprint: 'e'.repeat(64), digest: DIGEST, bundleSha256: '9'.repeat(64), nodes },
    desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: 'f'.repeat(64),
  };
}
const ownerRec = (n, extra = {}) => ({
  slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
  ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
  processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null, ...extra,
});

function journalWorld() {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-lifecycle-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  const seed = (api) => writeRegistry(root, {
    version: 2, nextSequence: 2,
    environmentsById: { 'dev-1': ownerRec(1, { agentWorker: agentRecord(), ...(api ? { apiFoundation: api } : {}) }) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1' },
  });
  seed(null);
  const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
  const init = initializeFreshApiJournal({ registryRoot: root, slotId: SLOT, slotLock: lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, createAttemptId: ATTEMPT });
  seed({ ...apiRecord({ workerBinding: WBIND }), journal: init.journal });
  const path = apiJournalPath(root, SLOT);
  const w = { base, root, lock, path, handles: [] };
  w.record = () => readApiFoundationRecord(root, SLOT);
  w.deps = (extra = {}) => ({ registryRoot: root, slotLock: lock, ...extra });
  w.appendIntent = () => {
    const h = openApiJournal({ registryRoot: root, slotId: SLOT, slotLock: lock });
    w.handles.push(h);
    const missionId = randomUUID();
    appendCommitted(h, {
      v: 1, n: h.fold.recordCount, type: 'intent', opId: randomUUID(), missionId, workflowId: `agent-core-e1-${missionId}`, input: 'synthetic hello',
      slotId: SLOT, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, apiDeploymentUid: DEP_UID, apiImageDigest: DIGEST,
      workerBinding: WBIND, podUid: POD_UID, at: '2026-11-30T10:00:00.000Z',
    });
    closeApiJournal(h);
  };
  w.cleanup = () => {
    for (const h of w.handles) closeApiJournal(h);
    try { lock.release(); } catch { /* released */ }
    try { chmodSync(join(environmentSessionRoot(root), 'api-foundation-receipts'), 0o700); } catch { /* absent */ }
    rmSync(base, { recursive: true, force: true });
  };
  return w;
}
const withJournal = (fn) => { const w = journalWorld(); try { return fn(w); } finally { w.cleanup(); } };

test('real header-only journal: valid, resolved, new missions allowed', () => {
  withJournal((w) => {
    const c = verifyApiContinuity({ deps: w.deps(), record: w.record(), slotId: SLOT });
    assert.equal(c.state, 'valid', JSON.stringify(c));
    assert.equal(c.unresolved, false);
  });
});

test('valid unresolved intent permits read-only reconcile only: valid + unresolved + no new missions', () => {
  withJournal((w) => {
    w.appendIntent();
    const c = verifyApiContinuity({ deps: w.deps(), record: w.record(), slotId: SLOT });
    assert.equal(c.state, 'valid');
    assert.equal(c.unresolved, true);
    assert.equal(c.newMissionsAllowed, false);
    const l = live();
    const status = buildApiStatus({ runtime: classify(l), continuity: c });
    assert.equal(status.ready, true);
  });
});

test('fresh-process same-inode valid-prefix truncation refuses continuity, status-ready and activation', () => {
  withJournal((w) => {
    const headerLen = readFileSync(w.path).length;
    w.appendIntent();
    assert.ok(readFileSync(w.path).length > headerLen);
    truncateSync(w.path, headerLen); // same inode, exact valid prefix
    const c = verifyApiContinuity({ deps: w.deps(), record: w.record(), slotId: SLOT });
    assert.equal(c.state, 'invalid');
    assert.equal(c.checkpoint, null);
    const runtime = classify(live());
    assert.equal(runtime.state, 'ready', 'runtime identity is healthy');
    const s = buildApiStatus({ runtime, continuity: c });
    assert.equal(s.ready, false);
    assert.equal(s.ok, false);
    assert.ok(s.reasons.includes('journal-invalid'));
    // activation refuses
    const calls = [];
    const pend = apiRecord({ phase: 'activation-pending' });
    const act = completeApiActivation({
      api: { casApi: () => calls.push('cas') }, record: pend, session: { generation: 1 },
      classification: classify(live(), { record: pend, session: { generation: 1 } }), continuity: c, persistSession: () => calls.push('persist'),
    });
    assert.equal(act.ok, false);
    assert.deepEqual(calls, []);
  });
});

test('journal replaced by a new inode refuses continuity', () => {
  withJournal((w) => {
    const bytes = readFileSync(w.path);
    writeFileSync(`${w.path}.new`, bytes, { mode: 0o600 });
    renameSync(`${w.path}.new`, w.path);
    const c = verifyApiContinuity({ deps: w.deps(), record: w.record(), slotId: SLOT });
    assert.equal(c.state, 'invalid');
  });
});

test('missing journal file is invalid (not valid, not unknown)', () => {
  withJournal((w) => {
    rmSync(w.path);
    assert.equal(verifyApiContinuity({ deps: w.deps(), record: w.record(), slotId: SLOT }).state, 'invalid');
  });
});

test('record without a bound journal is invalid; busy slot lock is unknown, not corruption', () => {
  const bad = verifyApiContinuity({ deps: {}, record: apiRecord({ journal: null }), slotId: SLOT });
  assert.equal(bad.state, 'invalid');
  for (const id of ['api-journal-busy', 'api-journal-slot-lock', 'api-journal-read']) {
    const c = verifyApiContinuity({ deps: { verifyJournal: () => { throw Object.assign(new Error(id), { id }); } }, record: apiRecord(), slotId: SLOT });
    assert.equal(c.state, 'unknown', id);
  }
  const s = buildApiStatus({ runtime: classify(live()), continuity: { state: 'unknown', unresolved: false, newMissionsAllowed: false, reasons: ['api-journal-busy'] } });
  assert.equal(s.ready, false);
  assert.ok(s.reasons.includes('journal-unknown'));
  assert.ok(!s.reasons.includes('journal-invalid'));
});

test('invalid journal makes required API not-ready though runtime is healthy; valid journal is ready; parked stays ok', () => {
  const rt = classify(live());
  assert.equal(rt.state, 'ready');
  const invalid = { state: 'invalid', unresolved: false, newMissionsAllowed: false, reasons: ['x'] };
  assert.equal(buildApiStatus({ runtime: rt, continuity: invalid }).ready, false);
  assert.equal(buildApiStatus({ runtime: rt, continuity: undefined }).ready, false);
  assert.equal(buildApiStatus({ runtime: rt, continuity: { ...invalid, state: 'valid' } }).ready, true);
  const parked = classify(live({ replicas: 0 }), { record: apiRecord({ phase: 'parked', desiredReplicas: 0 }) });
  const ps = buildApiStatus({ runtime: parked, continuity: invalid });
  assert.equal(ps.required, false);
  assert.equal(buildApiStatus({ runtime: parked, continuity: { ...invalid, state: 'valid' } }).ok, true);
});

test('evaluateApiReadiness: healthy runtime with unobserved continuity deps is not ready', () => {
  const l = live();
  const run = (args) => {
    const r = args[args.indexOf('get') + 1];
    const ok = (o) => ({ status: 0, stdout: JSON.stringify(o) });
    if (r === 'namespace') return ok({ metadata: { name: NS, uid: NS_UID } });
    if (r === 'deployments') return ok({ items: [l.observation.deployment] });
    if (r === 'replicasets') return ok({ items: l.observation.replicaSets });
    if (r === 'pods') return ok({ items: l.observation.pods });
    if (r === 'services') return ok({ items: [] });
    return { status: 1 };
  };
  const base = { record: apiRecord(), namespace: NS, run, session: { generation: 2 }, manifest: l.doc, verifyImage: () => proof(), ownership: ACTIVE, slotId: SLOT };
  const none = evaluateApiReadiness(base);
  assert.equal(none.runtime.state, 'ready');
  assert.equal(none.ready, false);
  const good = evaluateApiReadiness({ ...base, continuityDeps: { verifyJournal: () => ({ checkpoint: apiRecord().journal }) } });
  assert.equal(good.ready, true);
  const noVerifier = evaluateApiReadiness({ ...base, verifyImage: undefined, continuityDeps: { verifyJournal: () => ({ checkpoint: apiRecord().journal }) } });
  assert.equal(noVerifier.runtime.state, 'pending');
  assert.equal(noVerifier.ready, false);
});

// ---- selected status input (dev-status)
const statusRun = (items, live2 = null) => (args) => {
  const r = args[args.indexOf('get') + 1];
  const ok = (o) => ({ status: 0, stdout: JSON.stringify(o) });
  if (r === 'deployments') return ok({ items });
  if (r === 'namespace') return ok({ metadata: { name: NS, uid: NS_UID } });
  if (r === 'replicasets') return ok({ items: live2?.observation.replicaSets ?? [] });
  if (r === 'pods') return ok({ items: live2?.observation.pods ?? [] });
  if (r === 'services') return ok({ items: [] });
  return { status: 1 };
};

test('unowned api-foundation Deployment without a record is refused in status; no Deployment is default view', () => {
  const owner = { slotId: SLOT, namespace: NS };
  const unowned = collectApiFoundationStatusInput({ owner, registryRoot: '/x', run: statusRun([dep0(1)]), readRecord: () => null });
  assert.deepEqual(unowned, { unowned: true });
  assert.equal(collectApiFoundationStatusInput({ owner, registryRoot: '/x', run: statusRun([{ metadata: { name: 'game-api' } }]), readRecord: () => null }), null);
  assert.equal(collectApiFoundationStatusInput({ owner, registryRoot: '/x', run: () => ({ status: 1 }), readRecord: () => null }), null);
});

test('status input: busy slot lock gives unknown continuity (not invalid) and never ready', () => {
  const l = live();
  const owner = { slotId: SLOT, namespace: NS };
  const out = collectApiFoundationStatusInput({
    owner, registryRoot: '/x', run: statusRun([l.observation.deployment], l), readRecord: () => apiRecord(),
    loadManifest: () => l.doc, session: null, ownership: ACTIVE, verifyImage: () => proof(),
    acquireSlotLock: () => { throw Object.assign(new Error('busy'), { id: 'slot-lock-busy' }); },
  });
  assert.equal(out.continuity.state, 'unknown');
  assert.equal(out.ready, false);
  assert.ok(!out.reasons.includes('journal-invalid'));
});

test('status input: unreadable record is not-required mismatch, never the default view', () => {
  const out = collectApiFoundationStatusInput({ owner: { slotId: SLOT, namespace: NS }, registryRoot: '/x', run: statusRun([]), readRecord: () => { throw new Error('bad'); } });
  assert.equal(out.runtime.state, 'mismatch');
  assert.equal(out.ready, false);
});

// ---- activation (completeApiActivation) races
test('activation persists the session generation strictly before the active CAS; either failure never activates', () => {
  const pend = apiRecord({ phase: 'activation-pending' });
  const cls = classify(live({ generation: 2 }), { record: pend, session: { generation: 1 } });
  assert.equal(cls.state, 'ready');
  const valid = { state: 'valid', unresolved: false, newMissionsAllowed: true, reasons: [] };
  const events = [];
  const ok = completeApiActivation({
    api: { casApi: ({ next }) => events.push(`cas:${next.phase}`) }, record: pend, session: { generation: 1, binding: 'b' },
    classification: cls, continuity: valid, persistSession: (s) => events.push(`persist:${s.generation}`),
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(events, ['persist:2', 'cas:active']);
  // stale session publication: persist fails (incarnation changed) => no CAS
  const ev2 = [];
  const stale = completeApiActivation({
    api: { casApi: () => ev2.push('cas') }, record: pend, session: { generation: 1 }, classification: cls, continuity: valid,
    persistSession: () => { throw new Error('session-incarnation-changed'); },
  });
  assert.equal(stale.ok, false);
  assert.deepEqual(ev2, []);
  // CAS failure after persist reports failure
  const cf = completeApiActivation({
    api: { casApi: () => { throw new Error('cas'); } }, record: pend, session: { generation: 1 }, classification: cls, continuity: valid, persistSession: () => {},
  });
  assert.equal(cf.ok, false);
  // not ready / generation not newer / record already active
  const notReady = classify(live(), { record: pend, session: { generation: 1 }, ownership: { state: 'unknown', reason: 'x' } });
  assert.equal(completeApiActivation({ api: {}, record: pend, session: { generation: 1 }, classification: notReady, continuity: valid, persistSession: () => assert.fail('no persist') }).ok, false);
  assert.equal(completeApiActivation({ api: {}, record: pend, session: { generation: 2 }, classification: cls, continuity: valid, persistSession: () => assert.fail('no persist') }).ok, false);
  assert.equal(completeApiActivation({ api: {}, record: apiRecord(), session: { generation: 1 }, classification: cls, continuity: valid, persistSession: () => assert.fail('no persist') }).ok, false);
});

// ================================================================ handoff (T01)
import { createHash } from 'node:crypto';
import { prepareApiHandoff } from '../src/application/dev-api-foundation-observation.mjs';

const bigNode = (name) => ({ metadata: { name }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '16', memory: '32Gi', pods: '110' } } });

function handoffWorld(w, over = {}) {
  const json = JSON.stringify(manifest(1));
  const sha = createHash('sha256').update(json).digest('hex');
  // Worker activation-pending, API activation-pending bound to the manifest hash.
  const snap = JSON.parse(readFileSync(join(w.root, 'owners.json'), 'utf8'));
  void snap;
  const rec = { ...w.record(), phase: 'activation-pending', manifestSha256: sha };
  const worker = { ...agentRecord(), phase: 'activation-pending' };
  const reg = {
    version: 2, nextSequence: 2,
    environmentsById: { 'dev-1': ownerRec(1, { agentWorker: worker, apiFoundation: rec }) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1' },
  };
  writeRegistry(w.root, reg);
  const trace = [];
  const result = {
    record: rec, manifest: { json, sha256: sha }, deploymentUid: DEP_UID, replicas: 1,
    tiltEnv: { OFFSCREEN_DEV_API_FOUNDATION_BINDING: JSON.stringify({ deploymentUid: DEP_UID, namespace: NS, namespaceId: TEMPORAL_ID, namespaceUid: NS_UID, ref: REF, replicas: 1, slotId: SLOT }) },
  };
  const api = {
    registryRoot: w.root, slotLock: w.lock, lockHeld: () => w.lock.isHeld(),
    readRoleRecords: () => ({ agentWorker: worker, apiFoundation: readApiFoundationRecord(w.root, SLOT) }),
    observeNamespaceObject: async (n) => ({ name: n, uid: NS_UID }),
    observeNamespace: async (n, id) => ({ ok: true, namespace: n, id }),
    readMemAvailableKib: async () => 16_000_000, readMemAvailableKibSync: () => 16_000_000, readOtherReservedMiB: async () => 0,
    observeCluster: async () => ({ ok: true, nodes: NODES.map(bigNode), pods: [] }),
    verifyImage: () => proof(),
    observeApiOptional: async () => ({ ok: true, deployment: dep0(0, { generation: 1, uid: DEP_UID, labels: { app: 'api-foundation', 'offscreen.dev/slot': SLOT, 'offscreen.dev/owner': 'offscreen-dev' } }), pods: [] }),
    casApi: () => trace.push('cas'),
    ...over,
  };
  return { api, result, trace, sha };
}

test('handoff succeeds only with exact custody: frozen env, baseline generation, valid continuity, no record change', async () => {
  await withJournalAsync(async (w) => {
    const h = handoffWorld(w);
    const before = JSON.stringify(readApiFoundationRecord(w.root, SLOT));
    const r = await prepareApiHandoff({ api: h.api, result: h.result, slotId: SLOT, namespace: NS });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.generation, 1);
    assert.equal(r.continuity.state, 'valid');
    assert.equal(r.session.deploymentUid, DEP_UID);
    assert.equal(r.tiltEnv.OFFSCREEN_DEV_API_FOUNDATION_MANIFEST_SHA256, h.sha);
    assert.equal(readFileSync(r.manifestPath, 'utf8'), h.result.manifest.json);
    assert.equal(JSON.stringify(readApiFoundationRecord(w.root, SLOT)), before);
    // same immutable warm handoff again is also valid (idempotent frozen manifest)
    const again = await prepareApiHandoff({ api: h.api, result: h.result, slotId: SLOT, namespace: NS });
    assert.equal(again.ok, true, JSON.stringify(again));
  });
});
async function withJournalAsync(fn) { const w = journalWorld(); try { return await fn(w); } finally { w.cleanup(); } }

test('failed second handoff (changed world) refuses without spawn-ready result and without touching the record', async () => {
  await withJournalAsync(async (w) => {
    const h = handoffWorld(w);
    assert.equal((await prepareApiHandoff({ api: h.api, result: h.result, slotId: SLOT, namespace: NS })).ok, true);
    const before = JSON.stringify(readApiFoundationRecord(w.root, SLOT));
    const cases = {
      'api-foundation-namespace': { observeNamespaceObject: async (n) => ({ name: n, uid: OTHER() }) },
      'api-foundation-image': { verifyImage: () => ({ ...proof(), digest: `sha256:${'f'.repeat(64)}` }) },
      'api-foundation-retained': { observeApiOptional: async () => ({ ok: true, deployment: dep0(1, { generation: 1 }), pods: [] }) },
      'api-foundation-lock': { lockHeld: () => false },
    };
    for (const [id, over] of Object.entries(cases)) {
      const r = await prepareApiHandoff({ api: { ...h.api, ...over }, result: h.result, slotId: SLOT, namespace: NS });
      assert.equal(r.ok, false, id);
      assert.equal(r.id, id);
      assert.equal(r.tiltEnv, undefined);
    }
    // wrong Deployment UID, extra Pod, missing nodes in proof, no verifier
    const uidBad = await prepareApiHandoff({ api: { ...h.api, observeApiOptional: async () => ({ ok: true, deployment: dep0(0, { uid: OTHER(), generation: 1 }), pods: [] }) }, result: h.result, slotId: SLOT, namespace: NS });
    assert.equal(uidBad.id, 'api-foundation-retained');
    const podBad = await prepareApiHandoff({ api: { ...h.api, observeApiOptional: async () => ({ ok: true, deployment: dep0(0, { generation: 1 }), pods: [ownedPod] }) }, result: h.result, slotId: SLOT, namespace: NS });
    assert.equal(podBad.ok, false);
    const partial = proof(); delete partial.nodes[NODES[1]];
    assert.equal((await prepareApiHandoff({ api: { ...h.api, verifyImage: () => partial }, result: h.result, slotId: SLOT, namespace: NS })).id, 'api-foundation-image');
    assert.equal((await prepareApiHandoff({ api: { ...h.api, verifyImage: undefined }, result: h.result, slotId: SLOT, namespace: NS })).id, 'api-foundation-image');
    assert.equal((await prepareApiHandoff({ api: { ...h.api, verifyImage: () => { throw new Error('x'); } }, result: h.result, slotId: SLOT, namespace: NS })).id, 'api-foundation-image');
    assert.equal(JSON.stringify(readApiFoundationRecord(w.root, SLOT)), before);
  });
});

test('handoff refuses a missing journal, a result that differs from the durable record, and a missing Worker', async () => {
  await withJournalAsync(async (w) => {
    const h = handoffWorld(w);
    const tampered = { ...h.result, record: { ...h.result.record, desiredReplicas: 3 } };
    assert.equal((await prepareApiHandoff({ api: h.api, result: tampered, slotId: SLOT, namespace: NS })).id, 'api-foundation-custody');
    const noWorker = { ...h.api, readRoleRecords: () => ({ agentWorker: null, apiFoundation: readApiFoundationRecord(w.root, SLOT) }) };
    assert.equal((await prepareApiHandoff({ api: noWorker, result: h.result, slotId: SLOT, namespace: NS })).id, 'api-foundation-custody');
    rmSync(w.path);
    assert.equal((await prepareApiHandoff({ api: h.api, result: h.result, slotId: SLOT, namespace: NS })).id, 'api-journal');
  });
});
