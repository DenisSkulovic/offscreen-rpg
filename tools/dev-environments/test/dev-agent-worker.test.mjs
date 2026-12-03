import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  AgentWorkerError,
  assertAgentWorkerTransition,
  validateAgentWorkerRecord,
  validateAgentWorkerReceiptBinding,
} from '../src/domain/dev-agent-worker.mjs';
import {
  acquireSlotOperationLock,
  compareAndWriteAgentWorker,
  isAllocatorRefusal,
  readAgentWorkerRecord,
  readExistingRegistryV2,
  registryFilePath,
  validateRegistryV1,
  validateRegistryV2,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CONFIG = `sha256:${'c'.repeat(64)}`;
const MANIFEST = `sha256:${'d'.repeat(64)}`;
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];

function binding(overrides = {}) {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:agent-${FP}`, fingerprint: FP, digest: DIGEST, bundleSha256: 'e'.repeat(64), nodes, ...overrides };
}

function rec(phase, overrides = {}) {
  const base = {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: null,
    createAttemptId: ATTEMPT, phase, binding: null, desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: null,
  };
  const known = { binding: binding(), deploymentUid: DEP_UID, manifestSha256: 'f'.repeat(64) };
  const byPhase = {
    'prepare-pending': {},
    'create-pending': { binding: binding() },
    parked: { ...known, desiredReplicas: 0 },
    'activation-pending': known,
    active: known,
    'park-incomplete': known,
  };
  return { ...base, ...byPhase[phase], ...overrides };
}

function throwsId(fn, id) {
  assert.throws(fn, (e) => (e instanceof AgentWorkerError || isAllocatorRefusal(e)) && e.id === id, `expected ${id}`);
}

function ownerRecord(n, extra = {}) {
  return {
    slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
    ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
    processIdentity: null, resourceUids: { namespace: `0000000${n}-0000-4000-8000-000000000000` }, lease: null, ...extra,
  };
}

function withRegistry(fn, { unattached = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-agent-worker-'));
  try {
    const snapshot = {
      version: 2, nextSequence: 4,
      environmentsById: { 'dev-1': ownerRecord(1), 'dev-2': ownerRecord(2) },
      defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' },
    };
    if (unattached) snapshot.environmentsById['dev-3'] = { ...ownerRecord(3), worktreePath: null, resourceUids: {} };
    writeRegistry(root, snapshot);
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function withLock(root, slotId, fn) {
  const slotLock = acquireSlotOperationLock({ registryRoot: root, slotId, tryOnly: true });
  try { return fn(slotLock); } finally { slotLock.release(); }
}

test('record validation accepts every phase shape and rejects malformed ones', () => {
  for (const phase of ['prepare-pending', 'create-pending', 'parked', 'activation-pending', 'active', 'park-incomplete']) {
    validateAgentWorkerRecord(rec(phase));
  }
  validateAgentWorkerRecord(rec('prepare-pending', { deploymentUid: DEP_UID, binding: binding(), manifestSha256: 'f'.repeat(64) }));
  validateAgentWorkerRecord(rec('park-incomplete', { deploymentUid: null, desiredReplicas: 2 }));
  validateAgentWorkerRecord(rec('park-incomplete', { desiredReplicas: 0 }));
  const bad = [
    { extra: 1 }, { version: 2 }, { phase: 'weird' }, { namespaceUid: 'nope' }, { createAttemptId: TEMPORAL_ID.replace('4222', '1222') },
    { memoryProfile: 'huge' }, { desiredReplicas: 3 }, { manifestSha256: 'ABC' },
  ];
  for (const o of bad) throwsId(() => validateAgentWorkerRecord(rec('active', o)), 'agent-worker-invalid');
  const missing = rec('active'); delete missing.binding;
  throwsId(() => validateAgentWorkerRecord(missing), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(null), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('parked', { desiredReplicas: 1 })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('parked', { deploymentUid: null })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('active', { desiredReplicas: 0 })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('active', { manifestSha256: null })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('create-pending', { deploymentUid: DEP_UID })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('create-pending', { binding: null })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('prepare-pending', { binding: binding() })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('park-incomplete', { deploymentUid: null, binding: null })), 'agent-worker-invalid');
});

test('binding requires every node target to equal the receipt digest even when configId matches', () => {
  const frozen = validateAgentWorkerReceiptBinding(binding(), { admittedNodes: NODES });
  assert.ok(Object.isFrozen(frozen) && Object.isFrozen(frozen.nodes));
  const differing = binding();
  differing.nodes[NODES[1]] = { configId: CONFIG, manifestDigest: MANIFEST, targetDigest: `sha256:${'9'.repeat(64)}` };
  throwsId(() => validateAgentWorkerReceiptBinding(differing), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerRecord(rec('active', { binding: differing })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerReceiptBinding(binding(), { admittedNodes: [NODES[0]] }), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerReceiptBinding(binding({ ref: `offscreen-dev-workspace:agent-${'1'.repeat(64)}` })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerReceiptBinding(binding({ extra: true })), 'agent-worker-invalid');
  throwsId(() => validateAgentWorkerReceiptBinding(binding({ nodes: {} })), 'agent-worker-invalid');
  const shortNode = binding(); delete shortNode.nodes[NODES[0]].manifestDigest;
  throwsId(() => validateAgentWorkerReceiptBinding(shortNode), 'agent-worker-invalid');
});

test('pure transitions: first admission, create, acknowledgment, activate, park, reactivate', () => {
  const T = assertAgentWorkerTransition;
  T(null, rec('prepare-pending'));
  T(rec('prepare-pending'), rec('create-pending'));
  T(rec('create-pending'), rec('activation-pending'));
  T(rec('create-pending'), rec('parked', { manifestSha256: null }));
  T(rec('activation-pending'), rec('active'));
  T(rec('active'), rec('park-incomplete'));
  T(rec('park-incomplete'), rec('parked'));
  T(rec('parked'), rec('prepare-pending', { desiredReplicas: 2, deploymentUid: DEP_UID, binding: binding(), manifestSha256: 'f'.repeat(64) }));
  throwsId(() => T(rec('parked'), rec('prepare-pending', { desiredReplicas: 2 })), 'agent-worker-transition');
  T(rec('prepare-pending', { deploymentUid: DEP_UID, binding: binding(), manifestSha256: 'f'.repeat(64), desiredReplicas: 2 }), rec('activation-pending', { desiredReplicas: 2 }));
  T(rec('active'), rec('active'));
  // restore only with proof
  throwsId(() => T(rec('prepare-pending'), null), 'agent-worker-transition');
  T(rec('prepare-pending'), null, { noUnknownMutation: true });
  const priorPrepare = rec('prepare-pending', { deploymentUid: DEP_UID, binding: binding(), manifestSha256: 'f'.repeat(64) });
  throwsId(() => T(priorPrepare, rec('parked')), 'agent-worker-transition');
  T(priorPrepare, rec('parked'), { noUnknownMutation: true });
});

test('pure transitions refuse stale identity, replacement, ambiguity and shortcuts', () => {
  const T = assertAgentWorkerTransition;
  throwsId(() => T(null, rec('create-pending')), 'agent-worker-transition');
  throwsId(() => T(null, rec('active')), 'agent-worker-transition');
  throwsId(() => T(rec('prepare-pending'), rec('active')), 'agent-worker-transition');
  throwsId(() => T(rec('active'), rec('parked')), 'agent-worker-transition');
  throwsId(() => T(rec('active'), null, { noUnknownMutation: true }), 'agent-worker-transition');
  throwsId(() => T(rec('parked'), rec('active')), 'agent-worker-transition');
  throwsId(() => T(rec('park-incomplete'), rec('active')), 'agent-worker-transition');
  throwsId(() => T(rec('active'), rec('active', { deploymentUid: NS_UID })), 'agent-worker-transition');
  throwsId(() => T(rec('active'), rec('active', { createAttemptId: ATTEMPT.replace('4444', '4555') })), 'agent-worker-transition');
  throwsId(() => T(rec('active'), rec('active', { namespaceUid: DEP_UID })), 'agent-worker-transition');
  throwsId(() => T(rec('active'), rec('active', { binding: binding({ bundleSha256: '0'.repeat(64) }) })), 'agent-worker-transition');
  throwsId(() => T(rec('parked'), rec('prepare-pending', { binding: binding({ bundleSha256: '0'.repeat(64) }), deploymentUid: DEP_UID })), 'agent-worker-transition');
  // pending ambiguity: unresolved create is never cleared, replaced or advanced
  const pending = rec('create-pending');
  throwsId(() => T(pending, null, { noUnknownMutation: true }), 'agent-worker-pending');
  throwsId(() => T(pending, rec('create-pending', { desiredReplicas: 2 })), 'agent-worker-pending');
  const unknown = rec('park-incomplete', { deploymentUid: null });
  throwsId(() => T(unknown, rec('parked')), 'agent-worker-pending');
  throwsId(() => T(unknown, rec('park-incomplete', { deploymentUid: DEP_UID })), 'agent-worker-pending');
  T(unknown, unknown);
  // second create for a known deployment
  throwsId(() => T(rec('prepare-pending', { deploymentUid: DEP_UID, binding: binding() }), rec('create-pending')), 'agent-worker-transition');
});

test('registry validation: absent allowed, strict record required, unattached/v1/UID-map refused', () => {
  withRegistry((root) => {
    const snap = readExistingRegistryV2(root);
    validateRegistryV2(snap);
    snap.environmentsById['dev-1'].agentWorker = rec('active');
    validateRegistryV2(snap);
    snap.environmentsById['dev-1'].agentWorker = { ...rec('active'), extra: 1 };
    throwsId(() => validateRegistryV2(snap), 'agent-worker-invalid');
    snap.environmentsById['dev-1'].agentWorker = null;
    throwsId(() => validateRegistryV2(snap), 'agent-worker-invalid');
    snap.environmentsById['dev-1'].agentWorker = rec('active');
    snap.environmentsById['dev-1'].resourceUids = { namespace: '00000001-0000-4000-8000-000000000000', deployment: DEP_UID };
    throwsId(() => validateRegistryV2(snap), 'agent-worker-invalid');
    snap.environmentsById['dev-1'].resourceUids = { 'agent-worker': 'x' };
    throwsId(() => validateRegistryV2(snap), 'agent-worker-invalid');
  });
  withRegistry((root) => {
    const snap = readExistingRegistryV2(root);
    snap.environmentsById['dev-3'].agentWorker = rec('prepare-pending');
    throwsId(() => validateRegistryV2(snap), 'agent-worker-unattached');
  }, { unattached: true });
  const v1 = { version: 1, nextSequence: 2, ownersByWorktree: { '/canonical/checkout-1': { ...ownerRecord(1), agentWorker: rec('prepare-pending') } } };
  throwsId(() => validateRegistryV1(v1), 'agent-worker-v1');
});

test('compare-and-write persists pending before create and exact acknowledgment after', () => {
  withRegistry((root) => {
    withLock(root, 'dev-1', (slotLock) => {
      const write = (expected, next, extra = {}) => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock, expected, next, ...extra });
      write(null, rec('prepare-pending'));
      assert.deepEqual(readAgentWorkerRecord(root, 'dev-1'), rec('prepare-pending'));
      write(rec('prepare-pending'), rec('create-pending'));
      assert.equal(readAgentWorkerRecord(root, 'dev-1').deploymentUid, null); // durable before any create
      write(rec('create-pending'), rec('activation-pending'));
      assert.equal(readAgentWorkerRecord(root, 'dev-1').deploymentUid, DEP_UID);
      write(rec('activation-pending'), rec('active'));
      write(rec('active'), rec('park-incomplete'));
      write(rec('park-incomplete'), rec('parked'));
      assert.equal(readAgentWorkerRecord(root, 'dev-1').phase, 'parked');
      const snap = readExistingRegistryV2(root);
      assert.deepEqual(snap.environmentsById['dev-1'].resourceUids, { namespace: '00000001-0000-4000-8000-000000000000' });
      assert.equal(Object.hasOwn(snap.environmentsById['dev-2'], 'agentWorker'), false);
    });
  });
});

test('refusals leave the durable record unchanged: v1 registry, unattached, stale, pending, bad lock', () => {
  withRegistry((root) => {
    withLock(root, 'dev-1', (slotLock) => {
      const base = { registryRoot: root, slotId: 'dev-1', slotLock };
      compareAndWriteAgentWorker({ ...base, expected: null, next: rec('prepare-pending') });
      const attempt = (o, id) => { const before = readFileSync(registryFilePath(root), 'utf8'); throwsId(() => compareAndWriteAgentWorker({ ...base, ...o }), id); assert.equal(readFileSync(registryFilePath(root), 'utf8'), before); };
      attempt({ expected: null, next: rec('prepare-pending') }, 'agent-worker-stale');
      attempt({ expected: rec('prepare-pending', { desiredReplicas: 2 }), next: rec('create-pending', { desiredReplicas: 2 }) }, 'agent-worker-stale');
      attempt({ expected: rec('prepare-pending'), next: rec('create-pending', { createAttemptId: '55555555-5555-4555-8555-555555555555' }) }, 'agent-worker-transition');
      attempt({ expected: rec('prepare-pending'), next: rec('active') }, 'agent-worker-transition');
      attempt({ expected: rec('prepare-pending'), next: null }, 'agent-worker-transition');
      attempt({ expected: { bogus: 1 }, next: rec('create-pending') }, 'agent-worker-invalid');
      // pending ambiguity
      compareAndWriteAgentWorker({ ...base, expected: rec('prepare-pending'), next: rec('create-pending') });
      const pendingBytes = readFileSync(registryFilePath(root), 'utf8');
      throwsId(() => compareAndWriteAgentWorker({ ...base, expected: rec('create-pending'), next: null, noUnknownMutation: true }), 'agent-worker-pending');
      assert.equal(readFileSync(registryFilePath(root), 'utf8'), pendingBytes);
      // stale UID after ack
      compareAndWriteAgentWorker({ ...base, expected: rec('create-pending'), next: rec('activation-pending') });
      attempt({ expected: rec('activation-pending', { deploymentUid: NS_UID }), next: rec('active', { deploymentUid: NS_UID }) }, 'agent-worker-stale');
    });
    // lock handle problems
    const slotLock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-2', tryOnly: true });
    throwsId(() => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock, expected: null, next: rec('prepare-pending') }), 'agent-worker-slot-lock');
    slotLock.release();
    throwsId(() => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock, expected: null, next: rec('prepare-pending') }), 'agent-worker-slot-lock');
    throwsId(() => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock: undefined, expected: null, next: rec('prepare-pending') }), 'agent-worker-slot-lock');
  });
});

test('unattached reservation and v1 registry refuse opt-in without mutation', () => {
  withRegistry((root) => {
    withLock(root, 'dev-3', (slotLock) => {
      const before = readFileSync(registryFilePath(root), 'utf8');
      throwsId(() => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-3', slotLock, expected: null, next: rec('prepare-pending') }), 'agent-worker-unattached');
      assert.equal(readFileSync(registryFilePath(root), 'utf8'), before);
    });
  }, { unattached: true });
  withRegistry((root) => {
    writeFileSync(registryFilePath(root), `${JSON.stringify({ version: 1, nextSequence: 2, ownersByWorktree: { '/canonical/checkout-1': ownerRecord(1) } })}\n`);
    withLock(root, 'dev-1', (slotLock) => {
      const before = readFileSync(registryFilePath(root), 'utf8');
      assert.throws(() => compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock, expected: null, next: rec('prepare-pending') }), (e) => isAllocatorRefusal(e) && e.id === 'registry-version');
      assert.equal(readFileSync(registryFilePath(root), 'utf8'), before);
    });
  });
});

test('cross-slot update preservation: a sibling write between lock and update is kept', () => {
  withRegistry((root) => {
    withLock(root, 'dev-1', (lock1) => {
      withLock(root, 'dev-2', (lock2) => {
        compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock: lock2, expected: null, next: rec('prepare-pending', { desiredReplicas: 2 }) });
      });
      // dev-1's caller read its record earlier (absent); the sibling changed the file since.
      compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: lock1, expected: null, next: rec('prepare-pending') });
    });
    assert.equal(readAgentWorkerRecord(root, 'dev-2').desiredReplicas, 2);
    assert.equal(readAgentWorkerRecord(root, 'dev-1').desiredReplicas, 1);
    const snap = readExistingRegistryV2(root);
    assert.equal(snap.environmentsById['dev-1'].namespace, 'offscreen-dev-1');
    assert.deepEqual(snap.defaultEnvironmentByCheckout, { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' });
  });
});

// ---- T04: frozen handoff, renderer verification, observation ---------------
import { createHash } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import {
  AGENT_TILT_ENV,
  renderTiltDeploymentDocuments,
} from '../src/rendering/dev-slot-app-graph.mjs';
import {
  buildAgentTiltEnv,
  classifyAgentWorker,
  prepareAgentHandoff,
} from '../src/application/dev-agent-observation.mjs';
import { freezeAgentManifest } from '../src/application/dev-agent-startup.mjs';
import { createRequire } from 'node:module';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';

const SLOT = 'dev-1';
const NS = 'offscreen-dev-1';
const RS_UID = '55555555-5555-4555-8555-555555555555';
const POD_UIDS = ['66666666-6666-4666-8666-666666666661', '66666666-6666-4666-8666-666666666662'];
const sha = (t) => createHash('sha256').update(t).digest('hex');
const REF = binding().ref;
const IMAGE_ID = `sha256:${'c'.repeat(64)}`;
const goodProof = () => ({ ref: REF, fingerprint: FP, digest: DIGEST, nodes: structuredClone(binding().nodes) });
const ownerRef = (kind, uid) => [{ kind, uid, controller: true }];

function frozen(replicas = 1, memoryProfile = 'lean') {
  const b = binding({ bundleSha256: 'e'.repeat(64) });
  const doc = renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 3100 } }, {
    agentWorker: { ref: b.ref, bundleSha256: b.bundleSha256, namespaceId: TEMPORAL_ID, replicas, memoryProfile },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'agent-worker');
  const json = JSON.stringify(doc);
  return { json, sha256: sha(json), binding: b };
}
function tmpRoot() {
  return mkdtempSync(join(tmpdir(), 't04-'));
}
function tiltBinding(b, replicas = 1) {
  return { bundleSha256: b.bundleSha256, deploymentUid: DEP_UID, memoryProfile: 'lean', namespace: NS, namespaceId: TEMPORAL_ID, namespaceUid: NS_UID, ref: b.ref, replicas, slotId: SLOT };
}
function tiltEnvFor(root, m, replicas = 1) {
  const dir = join(root, 'agent-worker');
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${SLOT}.json`);
  writeFileSync(path, m.json, { mode: 0o600 });
  return {
    OFFSCREEN_DEV_SLOT: SLOT, OFFSCREEN_DEV_NAMESPACE: NS, OFFSCREEN_DEV_GAME_PORT: '3100',
    [AGENT_TILT_ENV.binding]: JSON.stringify(tiltBinding(m.binding, replicas)),
    [AGENT_TILT_ENV.manifest]: path,
    [AGENT_TILT_ENV.manifestSha256]: m.sha256,
  };
}
const names = (docs) => docs.map((d) => d.metadata.name).join();

test('T04 renderer: default six; retired agent binding env refuses activation render', () => {
  const root = tmpRoot();
  const base = { OFFSCREEN_DEV_SLOT: SLOT, OFFSCREEN_DEV_NAMESPACE: NS, OFFSCREEN_DEV_GAME_PORT: '3100' };
  assert.equal(renderTiltDeploymentDocuments(base).length, 3);
  const env = tiltEnvFor(root, frozen());
  assert.throws(() => renderTiltDeploymentDocuments(env), (e) => e?.id === 'agent-worker-retired');
  assert.equal(statSync(env[AGENT_TILT_ENV.manifest]).mode & 0o777, 0o600);
});

test('T04 renderer refuses stale hash, edited bytes, foreign slot, partial env and bad binding', () => {
  const root = tmpRoot();
  const m = frozen();
  const env = tiltEnvFor(root, m);
  const refuses = (e) => assert.throws(() => renderTiltDeploymentDocuments(e), (err) => err?.id === 'agent-worker-retired');
  refuses({ ...env, [AGENT_TILT_ENV.manifestSha256]: 'a'.repeat(64) });
  refuses({ ...env, [AGENT_TILT_ENV.manifest]: undefined });
  refuses({ ...env, [AGENT_TILT_ENV.binding]: JSON.stringify({ ...tiltBinding(m.binding), slotId: 'dev-2' }) });
  refuses({ ...env, [AGENT_TILT_ENV.binding]: JSON.stringify({ ...tiltBinding(m.binding), replicas: 0 }) });
  refuses({ ...env, [AGENT_TILT_ENV.binding]: JSON.stringify({ ...tiltBinding(m.binding), ref: `offscreen-dev-workspace:agent-${'1'.repeat(64)}` }) });
  refuses({ ...env, [AGENT_TILT_ENV.binding]: '{' });
  writeFileSync(env[AGENT_TILT_ENV.manifest], m.json.replace('"replicas":1', '"replicas":2'), { mode: 0o600 });
  refuses(env);
});

test('T04 buildAgentTiltEnv scrubs ambient optional fields and sets exact owner values', () => {
  const ambient = { [AGENT_TILT_ENV.binding]: 'x', [AGENT_TILT_ENV.manifest]: 'y', [AGENT_TILT_ENV.manifestSha256]: 'z', KEEP: '1' };
  assert.deepEqual(buildAgentTiltEnv(ambient, null), { KEEP: '1' });
  const out = buildAgentTiltEnv(ambient, { tiltBinding: { a: 1 }, manifestPath: '/p', manifestSha256: 'h' });
  assert.equal(out[AGENT_TILT_ENV.binding], '{"a":1}');
  assert.equal(out.KEEP, '1');
});

// observation fixture
function world(over = (o) => o) {
  const r = rec('active', { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 2 });
  const container = (extra = {}) => ({
    name: 'agent-worker', image: REF,
    env: [
      { name: 'OFFSCREEN_AGENT_NAMESPACE', value: NS },
      { name: 'OFFSCREEN_AGENT_NAMESPACE_ID', value: TEMPORAL_ID },
      { name: 'OFFSCREEN_AGENT_BUNDLE_SHA256', value: binding().bundleSha256 },
    ], ...extra,
  });
  const pod = (i) => ({
    metadata: { uid: POD_UIDS[i], ownerReferences: ownerRef('ReplicaSet', RS_UID) },
    spec: { nodeName: NODES[0], containers: [container()] },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'agent-worker', containerID: `containerd://c${i}`, restartCount: 0, ready: true, image: `docker.io/library/${REF}`, imageID: `docker.io/library/x@${IMAGE_ID}` }] },
  });
  const observation = {
    ok: true,
    namespaceObject: { name: NS, uid: NS_UID },
    deployment: {
      metadata: { uid: DEP_UID, namespace: NS, generation: 2, annotations: { 'deployment.kubernetes.io/revision': '1' } },
      spec: { replicas: 2, template: { spec: { containers: [container()] } } },
      status: { observedGeneration: 2, replicas: 2, updatedReplicas: 2, readyReplicas: 2, availableReplicas: 2 },
    },
    replicaSets: [{ metadata: { uid: RS_UID, ownerReferences: ownerRef('Deployment', DEP_UID), annotations: { 'deployment.kubernetes.io/revision': '1' } }, spec: { replicas: 2, template: { spec: { containers: [container()] } } } }],
    pods: [pod(0), pod(1)],
  };
  return { record: r, observation: over(observation) ?? observation, pod };
}
const classify = (over = (o) => o, record) => {
  const w = world(over);
  return classifyAgentWorker({ record: record ?? w.record, observation: w.observation, namespace: NS, session: { generation: 2 }, manifest: world().observation.deployment, imageProof: goodProof() });
};

test('T04 observation: exact two-replica ready, then each negative classification', () => {
  assert.deepEqual(classify().state, 'ready');
  assert.equal(classify().ok, true);
  assert.deepEqual(classify().podUids, POD_UIDS);
  assert.match(classify((o) => { o.deployment.metadata.uid = DEP_UID.replace('3', '9'); }).reasons.join(), /uid-mismatch/);
  assert.match(classify((o) => { o.deployment.status.observedGeneration = 1; }).reasons.join(), /generation-pending/);
  const gen = classifyAgentWorker({ ...world(), record: world().record, observation: world().observation, namespace: NS, session: { generation: 5 }, manifest: world().observation.deployment, imageProof: goodProof() });
  assert.match(gen.reasons.join(), /generation-mismatch/);
  assert.equal(classify((o) => { o.deployment.spec.template.spec.containers[0].image = 'offscreen-dev-workspace:agent-' + '1'.repeat(64); }).state, 'stale');
  assert.equal(classify((o) => { o.pods[0].status.containerStatuses[0].imageID = `x@sha256:${'9'.repeat(64)}`; }).state, 'stale');
  assert.match(classify((o) => { o.deployment.status.replicas = 3; }).reasons.join(), /extra-replica/);
  assert.match(classify((o) => { o.pods.push({ ...o.pods[0], metadata: { ...o.pods[0].metadata, uid: '77777777-7777-4777-8777-777777777777' } }); }).reasons.join(), /extra-pods/);
  assert.match(classify((o) => { o.pods.pop(); }).reasons.join(), /pods-missing/);
  assert.match(classify((o) => { o.pods[1].metadata.ownerReferences = ownerRef('ReplicaSet', '88888888-8888-4888-8888-888888888888'); }).reasons.join(), /foreign-pods/);
  assert.equal(classify((o) => { o.pods[1].status.conditions = [{ type: 'Ready', status: 'False' }]; }).state, 'pending');
  assert.equal(classify((o) => { o.replicaSets = []; }).state, 'mismatch');
  assert.equal(classify((o) => { o.ok = false; }).state, 'unknown');
  assert.equal(classify((o) => { o.pods[0].spec.nodeName = 'foreign-node'; }).state, 'mismatch');
});

test('T04 observation: parked at zero is classified, not required, never Ready-gated', () => {
  const parked = rec('parked');
  const zero = { ok: true, deployment: { metadata: { uid: DEP_UID }, spec: { replicas: 0 }, status: {} }, replicaSets: [], pods: [] };
  const c = classifyAgentWorker({ record: parked, observation: zero, namespace: NS });
  assert.deepEqual([c.state, c.required, c.ok], ['parked', false, true]);
  const up = classifyAgentWorker({ record: parked, observation: { ...zero, deployment: { ...zero.deployment, spec: { replicas: 1 } } }, namespace: NS });
  assert.equal(up.state, 'parked-violation');
  assert.equal(classifyAgentWorker({ record: undefined, observation: null, namespace: NS }).state, 'not-selected');
  assert.equal(classifyAgentWorker({ record: rec('park-incomplete'), observation: zero, namespace: NS }).state, 'custody-pending');
});

// handoff
function handoffFixture(over = {}, memoryProfile = 'lean') {
  const m = frozen(1, memoryProfile);
  const record = rec('activation-pending', { binding: m.binding, manifestSha256: m.sha256, desiredReplicas: 1, memoryProfile });
  const log = [];
  const agent = {
    lockHeld: () => true,
    readMemAvailableKib: async () => 16_000_000,
    readOtherReservedMiB: async () => 0,
    observeCluster: async () => ({ ok: true, nodes: [{ metadata: { name: NODES[0] }, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '4', memory: '8Gi', pods: '100' } } }], pods: [] }),
    observeOptional: async () => ({ ok: true, deployment: { metadata: { name: 'agent-worker', uid: DEP_UID, namespace: NS, generation: 1, labels: { 'offscreen.dev/slot': SLOT } }, spec: { replicas: 0 } }, pods: [] }),
    observeNamespace: async (n, id) => { log.push('strict'); return { ok: true, namespace: n, id }; },
    ...over,
  };
  const root = tmpRoot();
  return {
    log, root, record, m,
    run: () => prepareAgentHandoff({
      agent, slotId: SLOT, namespace: NS, registryRoot: root, sessionRoot: root,
      result: { record, deploymentUid: DEP_UID, manifest: { json: m.json, sha256: m.sha256 } },
      readRecord: () => record,
    }),
  };
}

test('T04 handoff: exact custody, frozen private manifest, strict refresh last', async () => {
  const f = handoffFixture();
  const h = await f.run();
  assert.equal(h.ok, true);
  assert.equal(h.generation, 1);
  assert.equal(h.session.deploymentUid, DEP_UID);
  assert.equal(statSync(h.manifestPath).mode & 0o777, 0o600);
  assert.equal(sha(readFileSync(h.manifestPath, 'utf8')), record_sha(h));
  assert.deepEqual(f.log, ['strict']);
});
const record_sha = (h) => h.manifestSha256;

const memOf = (doc) => doc.spec.template.spec.containers[0].resources;

test('retained-profile: parked profile re-admission transitions retain the selected profile', () => {
  const T = assertAgentWorkerTransition;
  const known = { deploymentUid: DEP_UID, binding: binding(), manifestSha256: 'f'.repeat(64) };
  for (const [from, to] of [['lean', 'fallback'], ['fallback', 'lean']]) {
    const parked = rec('parked', { ...known, desiredReplicas: 0, memoryProfile: from });
    const pending = rec('prepare-pending', { ...known, desiredReplicas: 1, memoryProfile: to });
    T(parked, pending);
    const ack = rec('activation-pending', { ...known, desiredReplicas: 1, memoryProfile: to });
    T(pending, ack);
    T(ack, rec('active', { ...known, desiredReplicas: 1, memoryProfile: to }));
    T(rec('active', { ...known, memoryProfile: to }), rec('park-incomplete', { ...known, memoryProfile: to }));
    // Pending/active/park-incomplete never substitute a different profile.
    throwsId(() => T(pending, rec('activation-pending', { ...known, desiredReplicas: 1, memoryProfile: from })), 'agent-worker-transition');
    throwsId(() => T(ack, rec('active', { ...known, desiredReplicas: 1, memoryProfile: from })), 'agent-worker-transition');
    throwsId(() => T(ack, rec('park-incomplete', { ...known, desiredReplicas: 1, memoryProfile: from })), 'agent-worker-transition');
    throwsId(() => T(rec('active', { ...known, memoryProfile: to }), rec('park-incomplete', { ...known, memoryProfile: from })), 'agent-worker-transition');
    throwsId(() => T(pending, rec('park-incomplete', { ...known, desiredReplicas: 1, memoryProfile: from })), 'agent-worker-transition');
    // Identity stays immutable under a profile change.
    throwsId(() => T(parked, rec('prepare-pending', { ...known, deploymentUid: ATTEMPT, memoryProfile: to })), 'agent-worker-transition');
    throwsId(() => T(parked, rec('prepare-pending', { ...known, createAttemptId: ATTEMPT.replace('4444', '4555'), memoryProfile: to })), 'agent-worker-transition');
    throwsId(() => T(parked, rec('prepare-pending', { ...known, binding: binding({ bundleSha256: '0'.repeat(64) }), memoryProfile: to })), 'agent-worker-transition');
    throwsId(() => T(parked, rec('active', { ...known, memoryProfile: to })), 'agent-worker-transition');
    // Only proven no-unknown-mutation may restore the exact predecessor, old profile included.
    throwsId(() => T(pending, parked), 'agent-worker-transition');
    T(pending, parked, { noUnknownMutation: true });
  }
});

test('retained-profile: handoff accepts the matching fallback manifest and refuses a stale lean one', async () => {
  const fb = handoffFixture({}, 'fallback');
  assert.deepEqual(memOf(JSON.parse(fb.m.json)), { limits: { cpu: '500m', memory: '768Mi' }, requests: { cpu: '100m', memory: '384Mi' } });
  const h = await fb.run();
  assert.equal(h.ok, true);
  assert.equal(h.tiltBinding.memoryProfile, 'fallback');
  assert.equal(h.session.memoryProfile, 'fallback');
  assert.deepEqual(memOf(h.manifestDocument), { limits: { cpu: '500m', memory: '768Mi' }, requests: { cpu: '100m', memory: '384Mi' } });
  const lean = await handoffFixture({}, 'lean').run();
  assert.deepEqual(memOf(lean.manifestDocument), { limits: { cpu: '500m', memory: '512Mi' }, requests: { cpu: '100m', memory: '256Mi' } });
  // Stale manifest: the record says fallback but the frozen bytes are the old lean template.
  const stale = frozen(1, 'lean');
  const f = handoffFixture({}, 'fallback');
  const refused = await prepareAgentHandoff({
    agent: { lockHeld: () => true }, slotId: SLOT, namespace: NS, registryRoot: f.root, sessionRoot: f.root,
    result: { record: f.record, deploymentUid: DEP_UID, manifest: { json: stale.json, sha256: stale.sha256 } },
    readRecord: () => f.record,
  });
  assert.equal(refused.id, 'agent-worker-custody');
  // Fallback capacity governs the pre-handoff check: 4700 MiB clears lean but not fallback.
  const tight = (p) => handoffFixture({ readMemAvailableKib: async () => 4700 * 1024 }, p);
  assert.equal((await tight('lean').run()).ok, true);
  assert.equal((await tight('fallback').run()).id, 'capacity-host');
});

test('T04 handoff refusals: strict refresh failure, drifted record, capacity, wrong UID, lost lock', async () => {
  const failing = handoffFixture({ observeNamespace: async () => ({ ok: false, reason: 'not-registered' }) });
  const r = await failing.run();
  assert.equal(r.ok, false);
  assert.equal(r.id, 'agent-namespace');
  const f = handoffFixture();
  const stale = await prepareAgentHandoff({
    agent: { lockHeld: () => true }, slotId: SLOT, namespace: NS, registryRoot: f.root, sessionRoot: f.root,
    result: { record: f.record, deploymentUid: DEP_UID, manifest: { json: f.m.json, sha256: f.m.sha256 } },
    readRecord: () => ({ ...f.record, manifestSha256: 'a'.repeat(64) }),
  });
  assert.equal(stale.id, 'agent-worker-custody');
  assert.equal((await handoffFixture({ readMemAvailableKib: async () => 1000 }).run()).id, 'capacity-host');
  const wrong = await handoffFixture({ observeOptional: async () => ({ ok: true, deployment: { metadata: { name: 'agent-worker', uid: ATTEMPT, generation: 1, labels: { 'offscreen.dev/slot': SLOT } }, spec: { replicas: 0 } }, pods: [] }) }).run();
  assert.equal(wrong.id, 'agent-worker-retained');
  assert.equal((await handoffFixture({ lockHeld: () => false }).run()).id, 'agent-worker-lock');
});

// ---- T05: rollback, stop and durable park -----------------------------------
import {
  desiredLeftoverRoles,
  environmentSessionRoot,
  parkSelectedEnvironment,
  readEnvironmentSession,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { buildAgentParkInputs } from '../src/application/dev-agent-park.mjs';
import { planAgentPath } from '../src/application/dev-agent-startup.mjs';
import {
  rollbackFailedOwnedStartup,
  runDevEnvironmentStop,
  scaleDevSlotWorkloads,
} from '../src/application/dev-lifecycle.mjs';


/** Raw inventory seam: the recorded namespace exists and holds no D08 object. */
function emptyNamespaceRun(args) {
  const n = args.includes('namespace') ? args[args.indexOf('namespace') + 1] : null;
  if (n === null) return { status: 0, stdout: JSON.stringify({ kind: 'List', items: [] }) };
  const d = n.replace('offscreen-dev-', '');
  return {
    status: 0,
    stdout: JSON.stringify({
      kind: 'Namespace',
      metadata: { name: n, uid: `0000000${d}-0000-4000-8000-000000000000`, labels: { 'offscreen.dev/slot': `dev-${d}` } },
    }),
  };
}

const ORDINARY = [
  'game-web',
  'game-api',
  'game-worker',
  'game-authority',
  'game-control',
  'game-executor',
  'game-relay',
];

function parkFixture({ phase = 'active', record, session = true, sessionExtra = {}, kube = {}, drainAfter = 2, patchStatus = 0, patchApplies = true } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-park-t05-'));
  const root = join(base, 'registry');
  mkdirSync(root);
  const snapshot = {
    version: 2, nextSequence: 4,
    environmentsById: { 'dev-1': ownerRecord(1) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1' },
  };
  writeRegistry(root, snapshot);
  const lock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-1', tryOnly: true });
  const initial = record === undefined ? rec(phase) : record;
  if (initial) compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: initial.phase === 'prepare-pending' || initial.deploymentUid === null && initial.phase === 'create-pending' ? rec('prepare-pending') : rec('prepare-pending') });
  // Drive the record to the requested initial state through legal steps.
  if (initial) {
    const path = { 'prepare-pending': [], 'create-pending': ['create-pending'], 'activation-pending': ['create-pending', 'activation-pending'], active: ['create-pending', 'activation-pending', 'active'], parked: ['create-pending', 'activation-pending', 'park-incomplete', 'parked'], 'park-incomplete': ['create-pending', 'activation-pending', 'park-incomplete'] }[initial.phase];
    let cur = rec('prepare-pending');
    for (const p of path) {
      const next = rec(p);
      compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: cur, next });
      cur = next;
    }
  }
  const owner = readExistingRegistryV2(root).environmentsById['dev-1'];
  const sessions = environmentSessionRoot(root);
  if (session) {
    writeEnvironmentSession(sessions, {
      slotId: 'dev-1', namespace: owner.namespace, checkoutPath: owner.worktreePath, gamePort: owner.ports.game, tiltPort: owner.ports.tilt,
      pid: 40, processStartTicks: '100', forwardPid: 41, forwardStartTicks: '100', consumerId: 'c', startedAt: '2026-11-29T00:00:00.000Z',
      ...(initial && ['active', 'activation-pending'].includes(initial.phase) ? { agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 1, generation: 1, memoryProfile: 'lean' } } : {}),
      ...sessionExtra,
    });
  }
  const log = [];
  const k = { uid: DEP_UID, rv: '77', replicas: initial?.phase === 'parked' ? 0 : 1, pods: initial?.phase === 'parked' ? 0 : 1, observes: 0, exists: true, nsUid: NS_UID, ...kube };
  let clock = 0;
  const running = new Set([40, 41]);
  const readRec = () => readAgentWorkerRecord(root, 'dev-1');
  const agentPark = {
    readNamespaceUid: () => k.nsUid,
    observe: () => {
      k.observes += 1;
      if (k.replicas === 0 && k.pods > 0 && k.observes > drainAfter + (k.patchedAt ?? 0)) k.pods = drainAfter < 0 ? k.pods : 0;
      return {
        ok: true,
        deployment: k.exists ? { metadata: { name: 'agent-worker', uid: k.uid, namespace: owner.namespace, resourceVersion: k.rv, labels: { 'offscreen.dev/slot': 'dev-1' } }, spec: { replicas: k.replicas } } : null,
        pods: Array.from({ length: k.pods }, (_, i) => ({ metadata: { uid: `p${i}` } })),
      };
    },
    patchReplicasZero: (_ns, ops) => {
      log.push({ patch: ops, phaseAtPatch: readRec()?.phase, signalsBefore: log.filter((e) => e.signal).length });
      if (patchApplies) { k.replicas = 0; k.patchedAt = k.observes; }
      return { status: patchStatus };
    },
    sleep: (ms) => { clock += ms; log.push('sleep'); },
    now: () => clock,
  };
  const park = (extra = {}) => parkSelectedEnvironment({ portOccupied: () => false,
    owner,
    sessionRoot: sessions,
    processDeps: { pidAlive: (pid) => running.has(pid), readStartTicks: () => '100' },
    signal: (pid) => { log.push({ signal: pid }); running.delete(pid); },
    scaleRole: (_ns, role) => log.push({ scale: role }),
    readDesiredReplicas: () => ({ ...Object.fromEntries(ORDINARY.map((r) => [r, 0])), ...(k.exists ? { 'agent-worker': k.replicas } : {}) }),
    ...buildAgentParkInputs({ registryRoot: root, owner, slotLock: lock, deps: { agentPark } }),
    ...extra,
  });
  return {
    root, lock, owner, sessions, log, k, park, running, agentPark, readRec,
    session: () => readEnvironmentSession(sessions, 'dev-1'),
    cleanup: () => { lock.release(); rmSync(base, { recursive: true, force: true }); },
  };
}
const patches = (f) => f.log.filter((e) => e.patch);

test('T05 normal park: writers first, guarded UID/resourceVersion zero, quiescence, then parked with record retained', () => {
  const f = parkFixture();
  try {
    const r = f.park();
    assert.equal(r.released, true);
    assert.equal(r.reason, 'parked');
    const [p] = patches(f);
    assert.deepEqual(p.patch, [
      { op: 'test', path: '/metadata/uid', value: DEP_UID },
      { op: 'test', path: '/metadata/resourceVersion', value: '77' },
      { op: 'replace', path: '/spec/replicas', value: 0 },
    ]);
    assert.equal(p.signalsBefore, 2); // Tilt and forwarder stopped before any mutation
    assert.equal(p.phaseAtPatch, 'park-incomplete'); // journaled before the patch
    assert.ok(f.log.includes('sleep')); // old Pod was terminating: quiescence waited
    const after = f.readRec();
    assert.equal(after.phase, 'parked');
    assert.equal(after.desiredReplicas, 0);
    assert.equal(after.deploymentUid, DEP_UID);
    assert.deepEqual(after.binding, binding());
    assert.equal(after.manifestSha256, 'f'.repeat(64));
    assert.equal(Object.hasOwn(f.session(), 'agentWorker'), false);
    // Repeated park: idempotent, no signal, no patch, record bytes unchanged.
    const before = readFileSync(registryFilePath(f.root), 'utf8');
    const n = f.log.length;
    const again = f.park();
    assert.equal(again.reason, 'already_parked');
    assert.equal(f.log.slice(n).filter((e) => e.patch || e.signal || e.scale).length, 0);
    assert.equal(readFileSync(registryFilePath(f.root), 'utf8'), before);
    // Default after park never activates: retained, zero, no manual scale route.
    const planned = planAgentPath(null, { agentWorker: f.readRec() });
    assert.equal(planned.mode, 'default-retained');
    assert.deepEqual(desiredLeftoverRoles({ ...Object.fromEntries(ORDINARY.map((x) => [x, 0])), 'agent-worker': 0 }, f.readRec()), []);
    assert.throws(() => scaleDevSlotWorkloads('offscreen-dev-1', () => ({ status: 0 }), ['agent-worker']), /unknown workloads/);
  } finally { f.cleanup(); }
});

test('T05 foreign UID replacement: no patch, record kept, never released', () => {
  const f = parkFixture({ kube: { uid: '99999999-9999-4999-8999-999999999999' } });
  try {
    const r = f.park();
    assert.equal(r.released, false);
    assert.equal(r.reason, 'agent_worker_uid_mismatch');
    assert.equal(patches(f).length, 0);
    assert.equal(f.readRec().phase, 'active');
    assert.equal(f.session().parkIncomplete, true);
    const wrongNs = parkFixture({ kube: { nsUid: '99999999-9999-4999-8999-999999999999' } });
    try { assert.equal(wrongNs.park().reason, 'agent_worker_namespace_mismatch'); assert.equal(patches(wrongNs).length, 0); } finally { wrongNs.cleanup(); }
    const lost = parkFixture({ kube: { exists: false } });
    try { const x = lost.park(); assert.equal(x.released, false); assert.equal(patches(lost).length, 0); } finally { lost.cleanup(); }
  } finally { f.cleanup(); }
});

test('T05 scale failure: one attempt, incomplete fence retained, no release; zero readback after uncertain patch proceeds', () => {
  const f = parkFixture({ patchStatus: 1, patchApplies: false });
  try {
    const r = f.park();
    assert.equal(r.released, false);
    assert.equal(r.reason, 'agent_worker_scale_failed');
    assert.equal(patches(f).length, 1);
    assert.equal(f.readRec().phase, 'park-incomplete');
    assert.equal(f.session().parkIncomplete, true);
  } finally { f.cleanup(); }
  const g = parkFixture({ patchStatus: 1, patchApplies: true });
  try {
    const r = g.park();
    assert.equal(patches(g).length, 1);
    assert.equal(r.released, true); // readback proved the exact UID at zero and quiescent
    assert.equal(g.readRec().phase, 'parked');
  } finally { g.cleanup(); }
});

test('T05 stale process, missing session and stale session selection mutate nothing', () => {
  const f = parkFixture();
  try {
    const r = f.park({ processDeps: { pidAlive: () => true, readStartTicks: () => '999' } });
    assert.equal(r.released, false);
    assert.equal(patches(f).length, 0);
    assert.equal(f.log.filter((e) => e.scale).length, 0);
  } finally { f.cleanup(); }
  const m = parkFixture({ session: false });
  try {
    const r = m.park();
    assert.equal(r.reason, 'missing_session');
    assert.equal(r.released, false);
    assert.equal(patches(m).length, 0);
    assert.equal(m.readRec().phase, 'active');
  } finally { m.cleanup(); }
  const s = parkFixture({ sessionExtra: { agentWorker: { binding: binding(), deploymentUid: ATTEMPT, desiredReplicas: 1, generation: 1, memoryProfile: 'lean' } } });
  try {
    const r = s.park();
    assert.equal(r.reason, 'agent_worker_session_mismatch');
    assert.equal(patches(s).length, 0);
    assert.equal(s.log.filter((e) => e.scale).length, 0);
    assert.equal(s.readRec().phase, 'active');
  } finally { s.cleanup(); }
});

test('T05 unknown create keeps the fence: no optional mutation, no release, record unchanged', () => {
  for (const phase of ['create-pending', 'prepare-pending']) {
    const f = parkFixture({ record: rec(phase), kube: { replicas: 0, pods: 0 } });
    try {
      const before = JSON.stringify(f.readRec());
      const r = f.park();
      assert.equal(r.released, false);
      assert.equal(r.reason, 'agent_worker_unconfirmed');
      assert.equal(patches(f).length, 0);
      assert.equal(JSON.stringify(f.readRec()), before);
      assert.equal(f.log.filter((e) => e.scale).length, 7); // known ordinary cleanup only
    } finally { f.cleanup(); }
  }
});

test('T05 nonzero or live pod: bounded quiescence refuses, parked drift never rewritten', () => {
  const f = parkFixture({ drainAfter: -1 });
  try {
    const r = f.park();
    assert.equal(r.released, false);
    assert.equal(r.reason, 'agent_worker_not_quiescent');
    assert.ok(f.log.filter((e) => e === 'sleep').length >= 59);
    assert.equal(f.readRec().phase, 'park-incomplete');
  } finally { f.cleanup(); }
  const live = parkFixture({ phase: 'parked', kube: { replicas: 0, pods: 1 }, drainAfter: -1, sessionExtra: { parked: true } });
  try {
    const r = live.park();
    assert.equal(r.released, false);
    assert.equal(live.readRec().phase, 'parked');
  } finally { live.cleanup(); }
  const nonzero = parkFixture({ phase: 'parked', kube: { replicas: 1, pods: 1 }, sessionExtra: { parked: true } });
  try {
    const r = nonzero.park();
    assert.equal(r.released, false);
    assert.equal(patches(nonzero).length, 0);
    assert.equal(nonzero.readRec().phase, 'parked');
  } finally { nonzero.cleanup(); }
});

test('T05 legacy path refuses an unexpected optional resource and unreadable records', () => {
  const f = parkFixture({ record: null });
  try {
    const r = f.park({ readDesiredReplicas: () => ({ ...Object.fromEntries(ORDINARY.map((x) => [x, 0])), 'agent-worker': 0 }) });
    assert.equal(r.released, false);
    assert.equal(r.reason, 'unexpected_optional_resource');
    assert.equal(patches(f).length, 0);
    assert.deepEqual(desiredLeftoverRoles(Object.fromEntries(ORDINARY.map((x) => [x, 0])), rec('parked')), ['agent-worker']);
    const bad = f.park({ agentWorkerReadError: 'agent_worker_record_unreadable' });
    assert.equal(bad.reason, 'agent_worker_record_unreadable');
  } finally { f.cleanup(); }
});

test('T05 rollback uses the selected current record: missing session, parked retained, active parks', () => {
  const logs = [];
  const base = (f, extra = {}) => ({
    worktree: mkdtempSync(join(tmpdir(), 'offscreen-wt-')), owner: f.owner, registryRoot: f.root, reason: 'test',
    signal: () => {}, pidAlive: () => false, readStartTicks: () => '100', scaleRole: () => {}, ownedProcessPoll: () => {},
    readDesiredReplicas: () => ({ ...Object.fromEntries(ORDINARY.map((x) => [x, 0])), 'agent-worker': f.k.replicas }),
    log: (l) => logs.push(l), slotLock: f.lock, agentPark: f.agentPark, portOccupied: () => false, d08Run: emptyNamespaceRun, ...extra,
  });
  const noSession = parkFixture({ session: false });
  try {
    const r = rollbackFailedOwnedStartup(base(noSession));
    assert.equal(r.ok, false);
    assert.equal(r.id, 'rollback-incomplete');
    assert.equal(patches(noSession).length, 0);
    assert.equal(noSession.readRec().phase, 'active');
  } finally { noSession.cleanup(); }
  const parked = parkFixture({ phase: 'parked', session: false, kube: { replicas: 0, pods: 0 } });
  try {
    const r = rollbackFailedOwnedStartup(base(parked));
    assert.equal(r.ok, true);
    assert.equal(patches(parked).length, 0);
    assert.equal(parked.readRec().phase, 'parked');
  } finally { parked.cleanup(); }
  const act = parkFixture({ phase: 'activation-pending' });
  try {
    const r = rollbackFailedOwnedStartup(base(act));
    assert.equal(r.ok, true);
    assert.equal(act.readRec().phase, 'parked');
    assert.equal(patches(act).length, 1);
  } finally { act.cleanup(); }
  const unknown = parkFixture({ record: rec('create-pending') });
  try {
    const r = rollbackFailedOwnedStartup(base(unknown));
    assert.equal(r.ok, false);
    assert.equal(patches(unknown).length, 0);
    assert.equal(unknown.readRec().phase, 'create-pending');
  } finally { unknown.cleanup(); }
});

test('T05 stop path parks under the slot lock handle and refuses unconfirmed custody', async () => {
  for (const [phase, code] of [['active', 0], ['create-pending', 1]]) {
    const f = parkFixture({ phase });
    f.lock.release();
    const errors = [];
    let exitCode = null;
    const base = join(f.root, '..');
    try {
      await runDevEnvironmentStop({ record: f.owner }, {
        registryRoot: f.root, signal: (pid) => { f.running.delete(pid); }, pidAlive: (pid) => f.running.has(pid), readStartTicks: () => '100',
        scaleRole: () => {}, ownedProcessPoll: () => {}, portOccupied: () => false, d08Run: emptyNamespaceRun,
        readDesiredReplicas: () => ({ ...Object.fromEntries(ORDINARY.map((x) => [x, 0])), 'agent-worker': f.k.replicas }),
        agentPark: f.agentPark, logError: (m) => errors.push(m), exit: (c) => { exitCode ??= c; },
      });
      assert.equal(exitCode, code, errors.join('|'));
      assert.equal(f.readRec().phase, code === 0 ? 'parked' : 'create-pending');
    } finally { rmSync(base, { recursive: true, force: true }); }
  }
});


// ---- DER-E1-02 T02: fresh artifact gate and exact client identity ----------
import {
  collectAgentWorkerObservation,
  evaluateAgentReadiness,
} from '../src/application/dev-agent-observation.mjs';
import { collectAgentWorkerStatusInput } from '../src/application/dev-agent-status.mjs';
import { sameIdentity } from '../src/application/dev-agent-identity.mjs';

const withProof = (mut, over = (o) => o, record) => {
  const proof = goodProof();
  mut?.(proof);
  const w = world(over);
  return classifyAgentWorker({
    record: record ?? w.record, observation: w.observation, namespace: NS, session: { generation: 2 },
    manifest: world().observation.deployment, imageProof: proof,
  });
};
const OTHER = `sha256:${'8'.repeat(64)}`;
const NO_RESOLVE = () => null;

test('T02 classifier is a pure consumer: missing proof is never ready and never defaults to tag identity', () => {
  const w = world();
  for (const imageProof of [undefined, null]) {
    const c = classifyAgentWorker({ record: w.record, observation: w.observation, namespace: NS, session: { generation: 2 }, manifest: world().observation.deployment, imageProof });
    assert.equal(c.state, 'pending');
    assert.equal(c.ok, false);
    assert.deepEqual(c.reasons, ['image-proof-missing']);
  }
  // legacy tag-derived ids are not an input any more
  const legacy = classifyAgentWorker({ record: w.record, observation: w.observation, namespace: NS, session: { generation: 2 }, manifest: world().observation.deployment, resolveImageIds: () => [IMAGE_ID] });
  assert.notEqual(legacy.state, 'ready');
  assert.equal(withProof().state, 'ready');
});

test('T02 proof must equal the binding: same config but different target, retargeting, missing and foreign nodes refuse', () => {
  const r = (mut) => withProof(mut);
  const sameConfigOtherTarget = r((p) => { p.nodes[NODES[1]].targetDigest = OTHER; });
  assert.equal(sameConfigOtherTarget.state, 'mismatch');
  assert.match(sameConfigOtherTarget.reasons.join(), /image-proof-mismatch/);
  assert.equal(r((p) => { p.digest = OTHER; }).state, 'mismatch');
  assert.equal(r((p) => { p.nodes[NODES[0]].manifestDigest = OTHER; }).state, 'mismatch');
  assert.equal(r((p) => { p.nodes[NODES[0]].configId = OTHER; }).state, 'mismatch');
  assert.equal(r((p) => { delete p.nodes[NODES[1]]; }).state, 'mismatch');
  assert.equal(r((p) => { p.nodes['foreign-node'] = p.nodes[NODES[0]]; }).state, 'mismatch');
  assert.equal(r((p) => { p.ref = `offscreen-dev-workspace:agent-${'1'.repeat(64)}`; }).state, 'mismatch');
  assert.equal(r((p) => { p.fingerprint = '1'.repeat(64); }).state, 'mismatch');
  assert.equal(r((p) => { p.nodes = {}; }).state, 'mismatch');
  // property order is irrelevant
  assert.equal(r((p) => { p.nodes = Object.fromEntries(Object.entries(p.nodes).reverse()); }).state, 'ready');
});

test('T02 pod and container identity: node, container name, image digest, containerID and restartCount', () => {
  const pod0 = (f) => (o) => f(o.pods[0]);
  assert.equal(withProof(null, pod0((p) => { p.spec.nodeName = 'foreign-node'; })).state, 'mismatch');
  // digest of any admitted tuple member is accepted; an unrelated digest is stale
  for (const id of [DIGEST, CONFIG, MANIFEST]) assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].imageID = `x@${id}`; })).state, 'ready');
  assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].imageID = `x@${OTHER}`; })).state, 'stale');
  assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].image = `offscreen-dev-workspace:agent-${'1'.repeat(64)}`; })).state, 'stale');
  assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].name = 'sidecar'; })).state, 'stale');
  assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses.push({ ...p.status.containerStatuses[0] }); })).state, 'stale');
  for (const bad of [-1, 1.5, '0', undefined, null]) {
    assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].restartCount = bad; })).state, 'stale', `restartCount ${bad}`);
  }
  for (const bad of ['', undefined, 7]) {
    assert.equal(withProof(null, pod0((p) => { p.status.containerStatuses[0].containerID = bad; })).state, 'stale', `containerID ${bad}`);
  }
  const ok = withProof();
  assert.deepEqual(ok.podIdentities.map((p) => [p.uid, p.node, p.restartCount]), POD_UIDS.map((u) => [u, NODES[0], 0]));
  // missing container status: pending only while activating, stale when active
  const noStatus = (o) => { o.pods[0].status.containerStatuses = []; };
  assert.equal(withProof(null, noStatus).state, 'stale');
  const pendingRec = rec('activation-pending', { desiredReplicas: 2 });
  const act = withProof(null, noStatus, pendingRec);
  assert.equal(act.state, 'pending');
  assert.match(act.reasons.join(), /container-status-pending/);
});

test('T02 Namespace UID drift or a missing Namespace refuses; generation drift refuses', () => {
  const drift = withProof(null, (o) => { o.namespaceObject.uid = '99999999-9999-4999-8999-999999999990'; });
  assert.equal(drift.state, 'mismatch');
  assert.match(drift.reasons.join(), /namespace-uid-mismatch/);
  assert.equal(withProof(null, (o) => { o.namespaceObject.name = 'other'; }).state, 'mismatch');
  for (const bad of [null, undefined, { name: NS }, { uid: NS_UID }, { name: NS, uid: '' }]) {
    assert.equal(withProof(null, (o) => { o.namespaceObject = bad; }).state, 'unknown');
  }
  const w = world();
  const gen = classifyAgentWorker({ record: w.record, observation: w.observation, namespace: NS, session: { generation: 1 }, manifest: world().observation.deployment, imageProof: goodProof() });
  assert.equal(gen.state, 'mismatch');
  assert.match(gen.reasons.join(), /generation-mismatch/);
});

test('T02 activation-pending stays valid after the observed generation advances; parked needs no image proof', () => {
  const pendingRec = rec('activation-pending', { desiredReplicas: 2 });
  const w = world();
  const c = classifyAgentWorker({ record: pendingRec, observation: w.observation, namespace: NS, session: { generation: 1 }, manifest: world().observation.deployment, imageProof: goodProof() });
  assert.equal(c.state, 'ready');
  assert.equal(c.generation, 2);
  const zero = { ok: true, deployment: { metadata: { uid: DEP_UID }, spec: { replicas: 0 }, status: {} }, replicaSets: [], pods: [] };
  const parked = classifyAgentWorker({ record: rec('parked'), observation: zero, namespace: NS });
  assert.deepEqual([parked.state, parked.ok], ['parked', true]);
  assert.equal(classifyAgentWorker({ record: undefined, observation: null, namespace: NS }).state, 'not-selected');
});

function kubectlFake(over = {}) {
  const w = world();
  const calls = [];
  const run = (args) => {
    calls.push(args);
    const ok = (o) => ({ status: 0, stdout: JSON.stringify(o) });
    const res = args[args.indexOf('get') + 1];
    if (res === 'namespace') return over.namespace ? over.namespace(args) : ok({ metadata: { name: NS, uid: NS_UID } });
    if (res === 'deployments') return ok({ items: [{ ...w.observation.deployment, metadata: { ...w.observation.deployment.metadata, name: 'agent-worker' } }] });
    if (res === 'replicasets') return ok({ items: w.observation.replicaSets });
    return ok({ items: w.observation.pods });
  };
  return { run, calls, w };
}

test('T02 observation reads the exact Namespace under the dev context and rejects missing or malformed', () => {
  const f = kubectlFake();
  const obs = collectAgentWorkerObservation({ namespace: NS, run: f.run, resolveRuntimeConfig: NO_RESOLVE });
  assert.deepEqual(obs.namespaceObject, { name: NS, uid: NS_UID });
  assert.deepEqual(f.calls.at(-1), ['--context', 'kind-offscreen-dev', 'get', 'namespace', NS, '-o', 'json']);
  assert.ok(f.calls.every((a) => a[0] === '--context' && a[1] === 'kind-offscreen-dev' && a.includes('get')), 'read-only gets only');
  for (const bad of [{ status: 1, stdout: '' }, { status: 0, stdout: 'nope' }, { status: 0, stdout: '{}' }, { status: 0, stdout: JSON.stringify({ metadata: { name: NS } }) }, { status: 0, stdout: JSON.stringify({ metadata: { uid: NS_UID } }) }]) {
    const g = kubectlFake({ namespace: () => bad });
    assert.equal(collectAgentWorkerObservation({ namespace: NS, run: g.run, resolveRuntimeConfig: NO_RESOLVE }).namespaceObject, null);
  }
});

test('T02 evaluateAgentReadiness: proof only when it is the sole missing item; exception is non-ready', () => {
  const f = kubectlFake();
  let calls = 0;
  const base = { record: f.w.record, namespace: NS, run: f.run, resolveRuntimeConfig: NO_RESOLVE, session: { generation: 2 }, manifest: { ...world().observation.deployment, metadata: { ...world().observation.deployment.metadata, name: 'agent-worker' } } };
  const ready = evaluateAgentReadiness({ ...base, verifyImage: (b) => { calls += 1; assert.equal(b, f.w.record.binding); return goodProof(); } });
  assert.equal(ready.state, 'ready');
  assert.equal(calls, 1);
  // not otherwise ready: no proof is requested
  calls = 0;
  const notReady = evaluateAgentReadiness({ ...base, session: { generation: 1 }, verifyImage: () => { calls += 1; return goodProof(); } });
  assert.equal(notReady.state, 'mismatch');
  const podNotReady = kubectlFake();
  podNotReady.w.observation.pods[1].status.conditions = [{ type: 'Ready', status: 'False' }];
  const waiting = evaluateAgentReadiness({ ...base, run: podNotReady.run, verifyImage: () => { calls += 1; return goodProof(); } });
  assert.equal(waiting.state, 'pending');
  assert.equal(calls, 0, 'no proof per waiting iteration');
  // exceptions and wrong proofs are never ready
  const thrown = evaluateAgentReadiness({ ...base, verifyImage: () => { throw new Error('docker down'); } });
  assert.deepEqual([thrown.state, thrown.ok, thrown.reasons], ['pending', false, ['image-proof-missing']]);
  const wrong = evaluateAgentReadiness({ ...base, verifyImage: () => { const p = goodProof(); p.nodes[NODES[0]].targetDigest = OTHER; return p; } });
  assert.equal(wrong.state, 'mismatch');
});

test('T02 status input: one fresh verification per active status; parked and failures carry none', () => {
  const f = kubectlFake();
  let calls = 0;
  const mk = (record, extra = {}) => collectAgentWorkerStatusInput({
    owner: { slotId: SLOT, namespace: NS }, registryRoot: '/r', sessionRoot: '/s', session: null, run: f.run,
    readRecord: () => record, collect: () => ({ ...f.w.observation }), loadManifest: () => null, ...extra,
  });
  const active = mk(f.w.record, { verifyImage: () => { calls += 1; return goodProof(); } });
  assert.equal(calls, 1);
  assert.deepEqual(active.imageProof, goodProof());
  const failed = mk(f.w.record, { verifyImage: () => { throw new Error('nope'); } });
  assert.equal(failed.imageProof, null);
  const parked = mk(rec('parked'), { verifyImage: () => { calls += 1; return goodProof(); } });
  assert.equal(parked.imageProof, null);
  const unobserved = mk(f.w.record, { collect: () => ({ ok: false }), verifyImage: () => { calls += 1; return goodProof(); } });
  assert.equal(unobserved.imageProof, null);
  assert.equal(calls, 1, 'no verification for parked or unobserved status');
});

const baseIdentity = () => ({
  slotId: 'dev-1', namespace: NS, podName: 'p', podUid: POD_UIDS[0], deploymentUid: DEP_UID, sessionGeneration: 2, deploymentGeneration: 2,
  bindingDigest: DIGEST, bindingFingerprint: FP, bindingNodes: 'n', namespaceUid: NS_UID, selectedNode: NODES[0], containerId: 'containerd://c0', restartCount: 0,
  incarnation: { slotId: 'dev-1', namespace: NS, checkoutPath: '/c', gamePort: 1, tiltPort: 2, pid: 3, processStartTicks: '4', startedAt: 'x' },
});

test('T02 sameIdentity covers the 01 tuple and the 02 artifact and container tuple', () => {
  assert.equal(sameIdentity(baseIdentity(), baseIdentity()), true);
  const mutations = {
    slotId: 'dev-2', namespace: 'x', podName: 'q', podUid: POD_UIDS[1], deploymentUid: POD_UIDS[1], sessionGeneration: 3, deploymentGeneration: 3,
    bindingDigest: OTHER, bindingFingerprint: '1'.repeat(64), bindingNodes: 'm', namespaceUid: DEP_UID, selectedNode: NODES[1],
    containerId: 'containerd://c9', restartCount: 1,
  };
  for (const [k, v] of Object.entries(mutations)) assert.equal(sameIdentity(baseIdentity(), { ...baseIdentity(), [k]: v }), false, k);
  const inc = baseIdentity();
  inc.incarnation.pid = 9;
  assert.equal(sameIdentity(baseIdentity(), inc), false);
});


/** Complete raw D08 inventory for an ordinary owner: namespace present, no D08 role objects. */
function ordinaryD08Inventory(uid) {
  return (owner) => ({
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: owner.namespace, uid, labels: { 'offscreen.dev/slot': owner.slotId } } },
    items: [],
  });
}
