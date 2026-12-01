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

test('T04 renderer: default six; verified frozen manifest adds only the agent', () => {
  const root = tmpRoot();
  const base = { OFFSCREEN_DEV_SLOT: SLOT, OFFSCREEN_DEV_NAMESPACE: NS, OFFSCREEN_DEV_GAME_PORT: '3100' };
  assert.equal(renderTiltDeploymentDocuments(base).length, 6);
  const env = tiltEnvFor(root, frozen());
  const docs = renderTiltDeploymentDocuments(env);
  assert.equal(names(docs), 'game-web,game-api,game-authority,game-control,game-executor,game-relay,agent-worker');
  assert.equal(docs[6].spec.template.spec.containers[0].image, REF);
  assert.equal(statSync(env[AGENT_TILT_ENV.manifest]).mode & 0o777, 0o600);
});

test('T04 renderer refuses stale hash, edited bytes, foreign slot, partial env and bad binding', () => {
  const root = tmpRoot();
  const m = frozen();
  const env = tiltEnvFor(root, m);
  const refuses = (e) => assert.throws(() => renderTiltDeploymentDocuments(e), /agent-worker|agent-binding|manifest|binding/i);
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

const SIX = ['game-web', 'game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay'];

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
    readDesiredReplicas: () => ({ ...Object.fromEntries(SIX.map((r) => [r, 0])), ...(k.exists ? { 'agent-worker': k.replicas } : {}) }),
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
    assert.deepEqual(desiredLeftoverRoles({ ...Object.fromEntries(SIX.map((x) => [x, 0])), 'agent-worker': 0 }, f.readRec()), []);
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
      assert.equal(f.log.filter((e) => e.scale).length, 6); // known legacy cleanup only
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
    const r = f.park({ readDesiredReplicas: () => ({ ...Object.fromEntries(SIX.map((x) => [x, 0])), 'agent-worker': 0 }) });
    assert.equal(r.released, false);
    assert.equal(r.reason, 'unexpected_optional_resource');
    assert.equal(patches(f).length, 0);
    assert.deepEqual(desiredLeftoverRoles(Object.fromEntries(SIX.map((x) => [x, 0])), rec('parked')), ['agent-worker']);
    const bad = f.park({ agentWorkerReadError: 'agent_worker_record_unreadable' });
    assert.equal(bad.reason, 'agent_worker_record_unreadable');
  } finally { f.cleanup(); }
});

test('T05 rollback uses the selected current record: missing session, parked retained, active parks', () => {
  const logs = [];
  const base = (f, extra = {}) => ({
    worktree: mkdtempSync(join(tmpdir(), 'offscreen-wt-')), owner: f.owner, registryRoot: f.root, reason: 'test',
    signal: () => {}, pidAlive: () => false, readStartTicks: () => '100', scaleRole: () => {}, ownedProcessPoll: () => {},
    readDesiredReplicas: () => ({ ...Object.fromEntries(SIX.map((x) => [x, 0])), 'agent-worker': f.k.replicas }),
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
        readDesiredReplicas: () => ({ ...Object.fromEntries(SIX.map((x) => [x, 0])), 'agent-worker': f.k.replicas }),
        agentPark: f.agentPark, logError: (m) => errors.push(m), exit: (c) => { exitCode ??= c; },
      });
      assert.equal(exitCode, code, errors.join('|'));
      assert.equal(f.readRec().phase, code === 0 ? 'parked' : 'create-pending');
    } finally { rmSync(base, { recursive: true, force: true }); }
  }
});

// ---- T06: operator exec route, explicit lock handle custody -------------------
import { EventEmitter } from 'node:events';
import * as fsx from 'node:fs';
import {
  buildAgentExecArgs,
  readBoundedStdin,
  runAgentCommand,
  validateClientArgs,
  withOwnedAgentExec,
} from '../src/application/dev-agent-client.mjs';
import { runDevAgentCommandCli } from '../src/cli/dev-tilt.mjs';

const U4 = '99999999-9999-4999-8999-999999999999';
const RUN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T6_CHECKOUT = '/canonical/checkout-1';

function fakeChild({ closeOnKill = true } = {}) {
  const c = new EventEmitter();
  c.pid = 900;
  c.killed = [];
  c.stdin = { chunks: [], ended: false, end(d, cb) { if (d !== undefined) this.chunks.push(String(d)); this.ended = true; if (cb) cb(); }, on() {} };
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.kill = (sig) => { c.killed.push(sig); if (closeOnKill) c.emit('close', null, sig); return true; };
  c.finish = (stdout, code = 0) => { if (stdout) c.stdout.emit('data', Buffer.from(stdout)); c.emit('close', code, null); };
  return c;
}
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function execFixture({ spawnImpl, observe, lease = true, session = true, timeouts } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-exec-t06-'));
  const root = join(base, 'registry');
  mkdirSync(root);
  const owner1 = ownerRecord(1, lease ? { lease: { pid: 40, startTimeJiffies: 100, acquiredAt: '2026-11-29T00:00:00.000Z' } } : {});
  writeRegistry(root, {
    version: 2, nextSequence: 4,
    environmentsById: { 'dev-1': owner1, 'dev-2': ownerRecord(2) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' },
  });
  const wl = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-1', tryOnly: true });
  let cur = null;
  for (const p of ['prepare-pending', 'create-pending', 'activation-pending', 'active']) {
    const next = rec(p, { desiredReplicas: 2 });
    compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: wl, expected: cur, next });
    cur = next;
  }
  wl.release();
  if (session) {
    writeEnvironmentSession(environmentSessionRoot(root), {
      slotId: 'dev-1', namespace: NS, checkoutPath: T6_CHECKOUT, gamePort: 13104, tiltPort: 13106,
      pid: 40, processStartTicks: '100', forwardPid: 41, forwardStartTicks: '100', consumerId: 'c', startedAt: '2026-11-29T00:00:00.000Z',
      agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 2, generation: 2, memoryProfile: 'lean' },
    });
  }
  const w = world();
  w.observation.pods[0].metadata.name = 'agent-worker-x-b';
  w.observation.pods[1].metadata.name = 'agent-worker-x-a';
  const f = { root, base, obs: w.observation, spawns: [], children: [], releases: 0, real: null, events: [], w };
  f.deps = {
    checkout: T6_CHECKOUT,
    observe: observe ?? (() => structuredClone(f.obs)),
    verifyImage: () => goodProof(),
    loadManifest: () => structuredClone(w.observation.deployment),
    processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
    readD08Inventory: ordinaryD08Inventory(NS_UID),
    timeouts: { normalMs: 2000, proofMs: 2000, settleMs: 30, killGraceMs: 30, ...(timeouts ?? {}) },
    acquireLock: (o) => {
      const h = acquireSlotOperationLock(o);
      f.real = h;
      return { isHeld: () => h.isHeld(), release() { f.releases += 1; h.release(); } };
    },
    spawn: spawnImpl ?? ((cmd, args, opts) => {
      const c = fakeChild();
      f.spawns.push({ cmd, args, opts });
      f.children.push(c);
      f.events.push('spawn');
      return c;
    }),
  };
  f.cleanup = () => { f.real?.release(); rmSync(base, { recursive: true, force: true }); };
  return f;
}
const run = (f, hooks = {}, input = {}) => withOwnedAgentExec({ registryRoot: f.root, slotId: 'dev-1', mode: 'normal', clientArgs: ['submit', U4], ...input }, hooks, f.deps);
const OK_LINE = JSON.stringify({ classification: 'completed', workflowId: 'w' });
const refusalId = (id) => (e) => e.id === id;

test('T06 lock handle is held across the deferred child, close, final observation and finalize; released once after', async () => {
  const f = execFixture();
  try {
    let finalizeSeen;
    const pending = run(f, {
      beforeSpawn: () => { f.events.push('before'); },
      exchange: (child) => { f.events.push('exchange'); child.stdin.end('secret payload'); },
      finalize: async (info) => { f.events.push('finalize'); finalizeSeen = info; await tick(20); f.events.push('finalized'); },
    });
    let settled = false;
    pending.then(() => { settled = true; }, () => { settled = true; });
    await tick(20);
    assert.equal(f.spawns.length, 1);
    assert.equal(settled, false);
    assert.equal(f.real.isHeld(), true);
    // attempted same-slot park/reconfiguration while pending refuses; sibling unaffected
    assert.throws(() => acquireSlotOperationLock({ registryRoot: f.root, slotId: 'dev-1', tryOnly: true }), refusalId('slot-operation-busy'));
    const sib = acquireSlotOperationLock({ registryRoot: f.root, slotId: 'dev-2', tryOnly: true });
    sib.release();
    assert.equal(f.releases, 0);
    // child error event alone is not close
    f.children[0].emit('error', new Error('boom'));
    await tick(20);
    assert.equal(f.real.isHeld(), true);
    assert.equal(f.releases, 0);
    f.children[0].finish(OK_LINE, 0);
    await tick(10);
    assert.equal(f.real.isHeld(), true, 'held while finalize is still pending');
    const result = await pending;
    assert.equal(f.releases, 1);
    assert.equal(f.real.isHeld(), false);
    assert.deepEqual(f.events, ['before', 'spawn', 'exchange', 'finalize', 'finalized']);
    assert.equal(finalizeSeen.identity.podName, 'agent-worker-x-a');
    assert.equal(finalizeSeen.finalIdentity.podUid, POD_UIDS[1]);
    assert.equal(result.uncertain, true, 'child error event keeps the result uncertain');
    // lock is acquirable again only after settlement
    acquireSlotOperationLock({ registryRoot: f.root, slotId: 'dev-1', tryOnly: true }).release();
  } finally { f.cleanup(); }
});

test('T06 success: fixed kubectl argv, scrubbed env, lexicographically first verified pod, no payload on argv', async () => {
  const f = execFixture();
  const saved = process.env.SECRET_TOKEN;
  process.env.SECRET_TOKEN = 'hidden-credential';
  try {
    const p = run(f, { exchange: (c) => c.stdin.end('PAYLOAD-TEXT') });
    await tick(20);
    f.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(r.uncertain, false);
    assert.equal(r.classification.classification, 'completed');
    const s = f.spawns[0];
    assert.equal(s.cmd, 'kubectl');
    assert.deepEqual(s.args, ['--context', 'kind-offscreen-dev', '-n', NS, 'exec', '-i', 'agent-worker-x-a', '-c', 'agent-worker', '--', 'node', '/app/apps/agent-worker/dist/client/main.js', 'submit', U4]);
    assert.equal(s.opts.shell, false);
    assert.equal(JSON.stringify(s.args).includes('PAYLOAD'), false);
    assert.equal(Object.keys(s.opts.env).every((k) => ['PATH', 'HOME', 'KUBECONFIG'].includes(k)), true);
    assert.equal(JSON.stringify(s.opts).includes('hidden-credential'), false);
    assert.equal(s.args.includes('-t') || s.args.includes('-it') || s.args.includes('--tty'), false);
    assert.equal(f.children[0].stdin.chunks.join(''), 'PAYLOAD-TEXT');
    assert.equal(f.releases, 1);
  } finally {
    if (saved === undefined) delete process.env.SECRET_TOKEN; else process.env.SECRET_TOKEN = saved;
    f.cleanup();
  }
});

test('T06 failed exchange: terminates, awaits close, final observation and finalize run, released once', async () => {
  const f = execFixture();
  try {
    let fin;
    const p = run(f, { exchange: () => { throw new Error('transport callback failure'); }, finalize: (i) => { fin = i; } });
    const r = await p;
    assert.deepEqual(f.children[0].killed, ['SIGTERM']);
    assert.ok(fin, 'finalize ran for the started attempt');
    assert.equal(r.uncertain, true);
    assert.equal(r.classification.classification, 'transport-uncertain');
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
});

test('T06 failed spawn and beforeSpawn failure: failed spawn finalized; beforeSpawn failure means zero execs', async () => {
  const f = execFixture({ spawnImpl: () => { throw new Error('ENOENT'); } });
  try {
    let fin = 0;
    const r = await run(f, { finalize: () => { fin += 1; } });
    assert.equal(r.uncertain, true);
    assert.equal(r.classification.code, 'agent-exec-spawn-failed');
    assert.equal(fin, 1);
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
  const g = execFixture();
  try {
    let fin = 0;
    await assert.rejects(run(g, { beforeSpawn: () => { throw new Error('journal'); }, finalize: () => { fin += 1; } }), /journal/);
    assert.equal(g.spawns.length, 0);
    assert.equal(fin, 0);
    assert.equal(g.releases, 1);
    // a pod replaced while beforeSpawn ran also means zero execs
    const h = execFixture();
    try {
      await assert.rejects(run(h, { beforeSpawn: () => { h.obs.pods[1].metadata.uid = '77777777-7777-4777-8777-777777777771'; } }));
      assert.equal(h.spawns.length, 0);
      assert.equal(h.releases, 1);
    } finally { h.cleanup(); }
  } finally { g.cleanup(); }
});

test('T06 timeout terminates and awaits close; an unsettled child never releases the lock', async () => {
  const f = execFixture({ timeouts: { normalMs: 25 } });
  try {
    const p = run(f, {});
    const r = await p;
    assert.deepEqual(f.children[0].killed, ['SIGTERM']);
    assert.equal(r.reasons.includes('timeout'), true);
    assert.equal(r.uncertain, true);
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
  const stuck = execFixture({
    timeouts: { normalMs: 15 },
    spawnImpl: (cmd, args, opts) => { const c = fakeChild({ closeOnKill: false }); stuck.spawns.push({ cmd, args, opts }); stuck.children.push(c); return c; },
  });
  try {
    await assert.rejects(run(stuck, {}), refusalId('agent-exec-unsettled'));
    assert.deepEqual(stuck.children[0].killed, ['SIGTERM', 'SIGKILL']);
    assert.equal(stuck.releases, 0);
    assert.equal(stuck.real.isHeld(), true);
  } finally { stuck.cleanup(); }
});

test('T06 identity lost or replaced after exec, unknown output, finalize failure are uncertainty, never success', async () => {
  const replaced = execFixture();
  try {
    const p = run(replaced, {});
    await tick(15);
    replaced.obs.pods[1].metadata.uid = '77777777-7777-4777-8777-777777777772';
    replaced.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(r.finalIdentity, null);
    assert.equal(r.uncertain, true);
    assert.equal(r.classification.code, 'agent-exec-identity-lost');
  } finally { replaced.cleanup(); }
  for (const [out, code] of [['not json', 0], ['', 0], [OK_LINE, 1], [JSON.stringify({ classification: 'invented' }), 0], [`${OK_LINE}\n${OK_LINE}`, 0]]) {
    const f = execFixture();
    try {
      const p = run(f, {});
      await tick(15);
      f.children[0].finish(out, code);
      const r = await p;
      assert.equal(r.classification.classification, 'unknown', out);
      assert.equal(r.uncertain, true);
    } finally { f.cleanup(); }
  }
  const g = execFixture();
  try {
    const p = run(g, { finalize: () => { throw new Error('journal write'); } });
    await tick(15);
    g.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(r.uncertain, true);
    assert.equal(r.classification.code, 'agent-exec-finalize-failed');
    assert.equal(g.releases, 1);
  } finally { g.cleanup(); }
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

test('D08 exec fence: unknown, orphan or enabled-marked inventory with absent D08 metadata refuses agent-exec-d08, no spawn', async () => {
  for (const [key, inv] of Object.entries(BAD_D08_INVENTORIES)) {
    const f = execFixture();
    try {
      f.deps.readD08Inventory = inv;
      await assert.rejects(run(f, { beforeSpawn: () => assert.fail('journal must not run') }), (e) => e.id === 'agent-exec-d08', key);
      assert.equal(f.spawns.length, 0, key);
    } finally { f.cleanup(); }
  }
  const ok = execFixture();
  try {
    const r = run(ok);
    ok.children.length || await new Promise((res) => setTimeout(res, 15));
    ok.children[0]?.finish?.(OK_LINE, 0);
    await r;
    assert.equal(ok.spawns.length, 1, 'ordinary valid optional role still allowed');
  } finally { ok.cleanup(); }
});

test('T06 refusals before any exec: wrong lease, missing session, unready, stale, foreign pod, foreign checkout, busy lock', async () => {
  const cases = {
    'agent-exec-lease': (f) => { f.deps.processDeps = { pidAlive: () => true, readStartTicks: () => '999' }; },
    'agent-exec-not-ready': (f) => { f.obs.pods[0].status.conditions = [{ type: 'Ready', status: 'False' }]; },
    'agent-exec-not-ready#stale': (f) => { f.obs.deployment.spec.template.spec.containers[0].image = `offscreen-dev-workspace:agent-${'1'.repeat(64)}`; },
    'agent-exec-not-ready#foreign': (f) => { f.obs.pods[1].metadata.ownerReferences = ownerRef('ReplicaSet', '88888888-8888-4888-8888-888888888888'); },
    'agent-exec-not-ready#incompatible-generation': (f) => { f.deps.readSession = (root, slot) => ({ ...readEnvironmentSession(root, slot), agentWorker: { ...readEnvironmentSession(root, slot).agentWorker, generation: 9 } }); },
    'foreign-checkout': (f) => { f.deps.checkout = '/canonical/checkout-2'; },
  };
  for (const [key, mutate] of Object.entries(cases)) {
    const id = key.split('#')[0];
    const f = execFixture();
    try {
      mutate(f);
      await assert.rejects(run(f, { beforeSpawn: () => assert.fail('journal must not run') }), (e) => e.id === id || /session/.test(e.id), key);
      assert.equal(f.spawns.length, 0, key);
      assert.equal(f.releases, 1, key);
    } finally { f.cleanup(); }
  }
  const noSession = execFixture({ session: false });
  try {
    await assert.rejects(run(noSession), refusalId('agent-exec-session'));
    assert.equal(noSession.spawns.length, 0);
  } finally { noSession.cleanup(); }
  const legacyConflict = execFixture();
  try {
    const o = readExistingRegistryV2(legacyConflict.root).environmentsById['dev-1'];
    writeRegistry(legacyConflict.root, { version: 2, nextSequence: 4, environmentsById: { 'dev-1': { ...o, lease: { ...o.lease, pid: 77 } }, 'dev-2': ownerRecord(2) }, defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' } });
    await assert.rejects(run(legacyConflict), refusalId('agent-exec-lease'));
    assert.equal(legacyConflict.spawns.length, 0);
  } finally { legacyConflict.cleanup(); }
  const pending = execFixture();
  try {
    const sroot = environmentSessionRoot(pending.root);
    writeFileSync(join(sroot, 'dev-1.json'), JSON.stringify({ ...readEnvironmentSession(sroot, 'dev-1'), pendingSpawn: null }));
    await assert.rejects(run(pending), (e) => /session/.test(e.id));
    assert.equal(pending.spawns.length, 0);
  } finally { pending.cleanup(); }
  const preMoved = execFixture();
  try {
    let t = '100';
    preMoved.deps.processDeps = { pidAlive: () => true, readStartTicks: () => t };
    await assert.rejects(run(preMoved, { beforeSpawn: () => { t = '101'; } }));
    assert.equal(preMoved.spawns.length, 0, 'same PID, changed ticks before spawn: no spawn');
  } finally { preMoved.cleanup(); }
  const postMoved = execFixture();
  try {
    let t = '100';
    postMoved.deps.processDeps = { pidAlive: () => true, readStartTicks: () => t };
    const p = run(postMoved, {});
    await tick(15);
    t = '101';
    postMoved.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(r.uncertain, true, 'same PID, changed ticks after close: uncertain');
    assert.equal(postMoved.spawns.length, 1);
  } finally { postMoved.cleanup(); }
  const nullLease = execFixture({ lease: false });
  try {
    const p = run(nullLease, {});
    await tick(15);
    assert.equal(nullLease.spawns.length, 1);
    nullLease.children[0].finish(OK_LINE, 0);
    await p;
    assert.equal(nullLease.spawns.length, 1);
  } finally { nullLease.cleanup(); }
  const busy = execFixture();
  try {
    const held = acquireSlotOperationLock({ registryRoot: busy.root, slotId: 'dev-1', tryOnly: true });
    try {
      await assert.rejects(run(busy), refusalId('slot-operation-busy'));
      assert.equal(busy.spawns.length, 0);
    } finally { held.release(); }
  } finally { busy.cleanup(); }
});

test('T06 modes: normal accepts only validated 03 argv; proof accepts no argv and uses the fixed proof executable', async () => {
  for (const bad of [undefined, [], ['submit'], ['submit', 'not-a-uuid'], ['submit', U4, 'extra'], ['get', U4], ['get', U4, 'free text'], ['sh', '-c', 'x'], ['submit', RUN.replace('4aaa', '1aaa')]]) {
    assert.throws(() => validateClientArgs(bad), refusalId('agent-exec-args'), JSON.stringify(bad));
  }
  assert.deepEqual(validateClientArgs(['get', U4, RUN]), ['get', U4, RUN]);
  const f = execFixture();
  try {
    await assert.rejects(run(f, {}, { mode: 'proof', clientArgs: ['submit', U4] }), refusalId('agent-exec-args'));
    await assert.rejects(run(f, {}, { mode: 'shell' }), refusalId('agent-exec-mode'));
    await assert.rejects(run(f, {}, { clientArgs: ['rm', '-rf'] }), refusalId('agent-exec-args'));
    assert.equal(f.spawns.length, 0);
    const p = run(f, { exchange: (c) => c.stdin.end() }, { mode: 'proof', clientArgs: undefined });
    await tick(20);
    f.children[0].finish(OK_LINE, 0);
    await p;
    assert.deepEqual(f.spawns[0].args.slice(-3), ['--', 'node', '/app/apps/agent-worker/dist/client/proof.js']);
    assert.equal(f.spawns[0].args.includes('-t'), false);
  } finally { f.cleanup(); }
  assert.equal(buildAgentExecArgs({ namespace: NS, podName: 'p' }, 'proof', []).join(' '), `--context kind-offscreen-dev -n ${NS} exec -i p -c agent-worker -- node /app/apps/agent-worker/dist/client/proof.js`);
});

test('T06 proof mode timeout is 90s plus bounded settlement by default', async () => {
  const mod = await import('../src/application/dev-agent-client.mjs');
  assert.equal(mod.NORMAL_TIMEOUT_MS, 50_000);
  assert.equal(mod.PROOF_TIMEOUT_MS, 90_000);
  assert.ok(mod.SETTLE_MS > 0 && mod.SETTLE_MS <= 30_000);
});

test('T06 operator command: bounded stdin, identity receipt before exec, no raw payload retained, one JSON line', async () => {
  const f = execFixture();
  try {
    const receipt = join(environmentSessionRoot(f.root), 'agent-worker-receipts', 'dev-1.jsonl');
    let receiptBeforeSpawn = null;
    f.deps.spawn = (cmd, args, opts) => {
      receiptBeforeSpawn = fsx.existsSync(receipt) ? fsx.readFileSync(receipt, 'utf8') : null;
      const c = fakeChild();
      f.spawns.push({ cmd, args, opts });
      f.children.push(c);
      return c;
    };
    const lines = [];
    async function* stdin() { yield Buffer.from('the private mission text'); }
    const pending = runDevAgentCommandCli(
      { command: 'agent-submit', instance: 'dev-1', agentArgs: { uuid: U4, runUuid: null } },
      { registryRoot: f.root, checkout: T6_CHECKOUT, stdin: stdin(), log: (l) => lines.push(l), deps: f.deps },
    );
    await tick(40);
    assert.match(receiptBeforeSpawn ?? '', /"phase":"intent"/);
    assert.equal(f.children[0].stdin.chunks.join(''), 'the private mission text');
    f.children[0].finish(OK_LINE, 0);
    assert.equal(await pending, 0);
    assert.deepEqual(lines, [OK_LINE]);
    const text = fsx.readFileSync(receipt, 'utf8');
    assert.equal(text.includes('private mission text'), false);
    assert.equal(text.includes(U4), true);
    assert.equal(text.split('\n').filter(Boolean).length, 2);
    assert.equal(fsx.statSync(receipt).mode & 0o777, 0o600);
    assert.equal(f.releases, 1);
    // get: no stdin, run uuid forwarded, nonzero for an unknown classification
    const g = [];
    const p2 = runDevAgentCommandCli(
      { command: 'agent-get', instance: 'dev-1', agentArgs: { uuid: U4, runUuid: RUN } },
      { registryRoot: f.root, checkout: T6_CHECKOUT, log: (l) => g.push(l), deps: f.deps },
    );
    await tick(40);
    assert.deepEqual(f.spawns[1].args.slice(-3), ['get', U4, RUN]);
    f.children[1].finish('garbage', 0);
    assert.equal(await p2, 1);
    assert.match(g[0], /"classification":"unknown"/);
  } finally { f.cleanup(); }
});

test('T06 oversized or invalid stdin refuses before any lock or exec; empty submit refused', async () => {
  async function* big() { yield Buffer.alloc(16 * 1024 + 1, 97); }
  await assert.rejects(readBoundedStdin(big()), refusalId('agent-stdin-too-large'));
  async function* units() { yield 'x'.repeat(4097); }
  await assert.rejects(readBoundedStdin(units()), refusalId('agent-stdin-too-large'));
  async function* bad() { yield Buffer.from([0xff, 0xfe]); }
  await assert.rejects(readBoundedStdin(bad()), refusalId('agent-stdin-invalid'));
  async function* none() { }
  const f = execFixture();
  try {
    await assert.rejects(
      runDevAgentCommandCli({ command: 'agent-submit', instance: 'dev-1', agentArgs: { uuid: U4, runUuid: null } }, { registryRoot: f.root, checkout: T6_CHECKOUT, stdin: none(), deps: f.deps }),
      refusalId('agent-stdin-invalid'),
    );
    assert.equal(f.spawns.length, 0);
    assert.equal(f.releases, 0, 'no lock was ever taken');
  } finally { f.cleanup(); }
});

// ---- DER-E1-02 T02: fresh artifact gate and exact client identity ----------
import {
  collectAgentWorkerObservation,
  evaluateAgentReadiness,
} from '../src/application/dev-agent-observation.mjs';
import { collectAgentWorkerStatusInput } from '../src/application/dev-agent-status.mjs';
import { sameIdentity } from '../src/application/dev-agent-client.mjs';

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

test('T02 exec: fresh proof before hook, before spawn and after close; identity carries the 02 tuple', async () => {
  const f = execFixture();
  try {
    const seen = [];
    f.deps.verifyImage = () => { seen.push(f.events.slice().join('>')); return goodProof(); };
    const p = run(f, { beforeSpawn: () => { f.events.push('hook'); } });
    await tick(20);
    f.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(seen.length, 3);
    assert.deepEqual(seen, ['', 'hook', 'hook>spawn']);
    assert.equal(r.uncertain, false);
    assert.equal(r.identity.namespaceUid, NS_UID);
    assert.equal(r.identity.selectedNode, NODES[0]);
    assert.equal(r.identity.containerId, 'containerd://c1');
    assert.equal(r.identity.restartCount, 0);
    assert.equal(r.identity.bindingDigest, DIGEST);
  } finally { f.cleanup(); }
});

test('T02 exec refuses without a spawn on missing, throwing or mismatched proof and on Namespace UID drift', async () => {
  const cases = {
    throws: (f) => { f.deps.verifyImage = () => { throw new Error('docker down'); }; },
    retargeted: (f) => { f.deps.verifyImage = () => { const p = goodProof(); p.nodes[NODES[1]].targetDigest = OTHER; return p; }; },
    nullProof: (f) => { f.deps.verifyImage = () => null; },
    namespaceUid: (f) => { f.obs.namespaceObject.uid = '99999999-9999-4999-8999-999999999990'; },
    namespaceMissing: (f) => { f.obs.namespaceObject = null; },
    podOnWrongNode: (f) => { f.obs.pods[0].spec.nodeName = 'foreign-node'; },
    wrongContainer: (f) => { f.obs.pods[0].status.containerStatuses[0].name = 'other'; },
    changedImage: (f) => { f.obs.pods[1].status.containerStatuses[0].imageID = `x@${OTHER}`; },
    noContainerId: (f) => { f.obs.pods[0].status.containerStatuses[0].containerID = ''; },
    badRestart: (f) => { f.obs.pods[0].status.containerStatuses[0].restartCount = -1; },
    generationDrift: (f) => { f.obs.deployment.metadata.generation = 3; },
  };
  for (const [name, arrange] of Object.entries(cases)) {
    const f = execFixture();
    try {
      arrange(f);
      await assert.rejects(run(f), refusalId('agent-exec-not-ready'), name);
      assert.equal(f.spawns.length, 0, name);
      assert.equal(f.releases, 1, name);
    } finally { f.cleanup(); }
  }
});

test('T02 exec: container or artifact change between verifications refuses before spawn', async () => {
  for (const change of [
    (f) => { f.obs.pods[0].status.containerStatuses[0].containerID = 'containerd://replaced'; f.obs.pods[1].status.containerStatuses[0].containerID = 'containerd://replaced2'; },
    (f) => { f.obs.pods[0].status.containerStatuses[0].restartCount = 1; f.obs.pods[1].status.containerStatuses[0].restartCount = 1; },
  ]) {
    const f = execFixture();
    try {
      await assert.rejects(run(f, { beforeSpawn: () => change(f) }), refusalId('agent-exec-pod'));
      assert.equal(f.spawns.length, 0);
    } finally { f.cleanup(); }
  }
});

test('T02 exec: unknown after spawn is never success (post-close proof failure, container change, Namespace drift)', async () => {
  const afterClose = {
    proofThrows: (f) => { let n = 0; f.deps.verifyImage = () => { n += 1; if (n >= 3) throw new Error('docker down'); return goodProof(); }; },
    containerChanged: (f) => { f.children.onClose = () => { f.obs.pods.forEach((p) => { p.status.containerStatuses[0].restartCount = 2; }); }; },
    namespaceDrift: (f) => { f.children.onClose = () => { f.obs.namespaceObject.uid = '99999999-9999-4999-8999-999999999990'; }; },
  };
  for (const [name, arrange] of Object.entries(afterClose)) {
    const f = execFixture();
    try {
      arrange(f);
      const p = run(f, {});
      await tick(20);
      f.children.onClose?.();
      f.children[0].finish(OK_LINE, 0);
      const r = await p;
      assert.equal(f.spawns.length, 1, name);
      assert.equal(r.uncertain, true, name);
      assert.equal(r.finalIdentity, null, name);
      assert.equal(r.classification.classification, 'transport-uncertain', name);
      assert.equal(f.releases, 1, name);
    } finally { f.cleanup(); }
  }
});

// ---- DER-E1 native image equivalence: runtime-digest evidence through the shared observation ----
const WRAPPER = `sha256:${'9'.repeat(64)}`;
const wrapperImageId = `docker.io/library/import-2026-11-30@${WRAPPER}`;
const wrapperWorld = (over = (o) => o) => world((o) => { for (const p of o.pods) p.status.containerStatuses[0].imageID = wrapperImageId; return over(o) ?? o; });
function kubeFromObs(obs) {
  return (args) => {
    const ok = (o) => ({ status: 0, stdout: JSON.stringify(o) });
    const res = args[args.indexOf('get') + 1];
    if (res === 'namespace') return ok({ metadata: { name: NS, uid: NS_UID } });
    if (res === 'deployments') return ok({ items: [{ ...obs.deployment, metadata: { ...obs.deployment.metadata, name: 'agent-worker' } }] });
    if (res === 'replicasets') return ok({ items: obs.replicaSets });
    return ok({ items: obs.pods });
  };
}
const resolver = (answer = CONFIG) => {
  const calls = [];
  const fn = ({ node, digest }) => { calls.push({ node, digest }); if (answer instanceof Error) throw answer; return answer; };
  fn.calls = calls;
  return fn;
};
const collectWith = (w, res) => collectAgentWorkerObservation({ namespace: NS, run: kubeFromObs(w.observation), resolveRuntimeConfig: res });
const namedManifest = () => { const d = world().observation.deployment; return { ...d, metadata: { ...d.metadata, name: 'agent-worker' } }; };
const classifyObs = (w, observation, imageProof = goodProof()) => classifyAgentWorker({
  record: w.record, observation, namespace: NS, session: { generation: 2 }, manifest: namedManifest(), imageProof,
});

test('native equivalence: a hash-resolved wrapper with the admitted config is ready, one read per node/digest, evidence is bound', () => {
  const w = wrapperWorld();
  const res = resolver();
  const obs = collectWith(w, res);
  assert.deepEqual(res.calls, [{ node: NODES[0], digest: WRAPPER }], 'identical node/digest read once per observation');
  assert.equal(obs.runtimeImageEvidence.length, 2);
  assert.deepEqual(obs.runtimeImageEvidence[0], { podUid: POD_UIDS[0], node: NODES[0], containerId: 'containerd://c0', restartCount: 0, observedDigest: WRAPPER, platformConfig: CONFIG });
  const c = classifyObs(w, obs);
  assert.equal(c.state, 'ready');
  assert.deepEqual(c.reasons, []);
  collectWith(w, res);
  assert.equal(res.calls.length, 2, 'no cross-observation cache');
  // the classifier alone, without evidence, never accepts the wrapper
  assert.equal(classifyObs(w, { ...w.observation, deployment: { ...w.observation.deployment, metadata: { ...w.observation.deployment.metadata, name: 'agent-worker' } } }).state, 'stale');
});

test('native equivalence: different config, unresolved, malformed or throwing evidence stays non-ready', () => {
  for (const answer of [OTHER, null, 'garbage', {}, new Error('content unreadable')]) {
    const w = wrapperWorld();
    const c = classifyObs(w, collectWith(w, resolver(answer)));
    assert.equal(c.state, 'stale', String(answer));
    assert.equal(c.ok, false);
    assert.match(c.reasons.join(), /image-identity/);
  }
});

test('native equivalence: tampered, missing, duplicated or foreign evidence is refused', () => {
  const tamper = (mut) => {
    const w = wrapperWorld();
    const obs = collectWith(w, resolver());
    mut(obs.runtimeImageEvidence);
    return classifyObs(w, obs);
  };
  assert.equal(tamper(() => {}).state, 'ready');
  assert.equal(tamper((e) => { e[0].podUid = '77777777-7777-4777-8777-777777777777'; }).state, 'stale');
  assert.equal(tamper((e) => { e[0].node = NODES[1]; }).state, 'stale');
  assert.equal(tamper((e) => { e[0].containerId = 'containerd://other'; }).state, 'stale');
  assert.equal(tamper((e) => { e[1].restartCount = 1; }).state, 'stale');
  assert.equal(tamper((e) => { e[0].observedDigest = OTHER; }).state, 'stale');
  assert.equal(tamper((e) => { e[0].platformConfig = OTHER; }).state, 'stale');
  assert.equal(tamper((e) => { e[0].platformConfig = 'x'; }).state, 'stale');
  assert.equal(tamper((e) => { e.splice(1, 1); }).state, 'stale');
  assert.equal(tamper((e) => { e.push({ ...e[0] }); }).state, 'stale');
  assert.equal(tamper((e) => { e.length = 0; }).state, 'stale');
  // evidence missing entirely or not an array
  const w = wrapperWorld();
  const obs = collectWith(w, resolver());
  assert.equal(classifyObs(w, { ...obs, runtimeImageEvidence: 'nope' }).state, 'stale');
  assert.equal(classifyObs(w, { ...obs, runtimeImageEvidence: undefined }).state, 'stale');
  // a pod that moved after collection (container restarted) no longer matches
  const moved = wrapperWorld();
  const movedObs = collectWith(moved, resolver());
  movedObs.pods[0].status.containerStatuses[0].restartCount = 3;
  assert.equal(classifyObs(moved, movedObs).state, 'stale');
});

test('native equivalence: a foreign node is never admitted even with matching evidence', () => {
  const w = wrapperWorld((o) => { o.pods[0].spec.nodeName = 'foreign-node'; });
  const res = resolver();
  const c = classifyObs(w, collectWith(w, res));
  assert.equal(c.state, 'mismatch');
  assert.match(c.reasons.join(), /node-not-admitted/);
});

test('native equivalence: readiness advances only with fresh image proof; the proof is still requested once and may refuse', () => {
  const w = wrapperWorld();
  const run = kubeFromObs(w.observation);
  const manifest = namedManifest();
  const base = { record: w.record, namespace: NS, run, session: { generation: 2 }, manifest };
  let proofs = 0;
  const ready = evaluateAgentReadiness({ ...base, resolveRuntimeConfig: resolver(), verifyImage: () => { proofs += 1; return goodProof(); } });
  assert.deepEqual([ready.state, proofs], ['ready', 1]);
  assert.equal(classifyObs(w, collectWith(w, resolver()), null).state, 'pending');
  assert.deepEqual(classifyObs(w, collectWith(w, resolver()), null).reasons, ['image-proof-missing']);
  const thrown = evaluateAgentReadiness({ ...base, resolveRuntimeConfig: resolver(), verifyImage: () => { throw new Error('docker'); } });
  assert.deepEqual([thrown.state, thrown.ok], ['pending', false]);
  const wrong = evaluateAgentReadiness({ ...base, resolveRuntimeConfig: resolver(), verifyImage: () => { const p = goodProof(); p.nodes[NODES[0]].configId = OTHER; return p; } });
  assert.equal(wrong.state, 'mismatch');
  // without equivalent evidence the proof is not even requested
  proofs = 0;
  const stale = evaluateAgentReadiness({ ...base, resolveRuntimeConfig: resolver(OTHER), verifyImage: () => { proofs += 1; return goodProof(); } });
  assert.deepEqual([stale.state, proofs], ['stale', 0]);
});

test('native equivalence: direct target/manifest/config digests stay accepted, unrelated digests refused', () => {
  for (const digest of [DIGEST, MANIFEST, CONFIG]) {
    const w = world((o) => { for (const p of o.pods) p.status.containerStatuses[0].imageID = `docker.io/library/x@${digest}`; });
    const res = resolver(null);
    assert.equal(classifyObs(w, collectWith(w, res)).state, 'ready', digest);
  }
  const w = world((o) => { for (const p of o.pods) p.status.containerStatuses[0].imageID = `docker.io/library/x@${OTHER}`; });
  assert.equal(classifyObs(w, collectWith(w, resolver(null))).state, 'stale');
  // the exact admitted reference is still required even with equivalent evidence
  const wrongRef = wrapperWorld((o) => { o.pods[0].status.containerStatuses[0].image = 'docker.io/library/other:tag'; });
  assert.equal(classifyObs(wrongRef, collectWith(wrongRef, resolver())).state, 'stale');
});

test('native equivalence: the status consumer carries the evidence through the shared observation', () => {
  const w = wrapperWorld();
  const manifest = namedManifest();
  const input = collectAgentWorkerStatusInput({
    owner: { slotId: SLOT, namespace: NS }, registryRoot: '/r', sessionRoot: '/s', session: null, run: kubeFromObs(w.observation),
    readRecord: () => w.record, loadManifest: () => manifest, verifyImage: () => goodProof(),
    collect: (a) => collectAgentWorkerObservation({ ...a, resolveRuntimeConfig: resolver() }),
  });
  assert.equal(input.observation.runtimeImageEvidence.length, 2);
  assert.equal(classifyAgentWorker({ ...input, namespace: NS, session: { generation: 2 } }).state, 'ready');
});

test('native equivalence: owned exec pre-spawn fence accepts equivalent evidence and refuses without it', async () => {
  const build = (answer) => {
    let fx;
    const f = execFixture({ observe: ({ namespace }) => collectAgentWorkerObservation({ namespace, run: kubeFromObs(fx.obs), resolveRuntimeConfig: resolver(answer) }) });
    fx = f;
    f.deps.loadManifest = () => namedManifest();
    for (const p of f.obs.pods) p.status.containerStatuses[0].imageID = wrapperImageId;
    return f;
  };
  const good = build(CONFIG);
  try {
    const p = run(good, { exchange: (c) => c.stdin.end('PAYLOAD') });
    await tick(20);
    good.children[0].finish(OK_LINE, 0);
    const r = await p;
    assert.equal(r.uncertain, false, 'post-exec fence also accepted the same evidence');
  } finally { good.cleanup(); }
  const bad = build(OTHER);
  try {
    await assert.rejects(() => run(bad), refusalId('agent-exec-not-ready'));
    assert.equal(bad.spawns.length, 0);
  } finally { bad.cleanup(); }
});

// ---- API-E1-12 T03: exclusive API lane fencing on the owned exec route ---------

const API_PHASES = ['prepare-pending', 'create-pending', 'parked', 'activation-pending', 'active', 'park-incomplete'];
const API_DEP_UID = '77777777-7777-4777-8777-777777777777';
const API_PROOF = '/app/apps/agent-worker/dist/client/proof.js';
const API_NORMAL = '/app/apps/agent-worker/dist/client/main.js';
const H_MISSION = '90000000-0000-4000-8000-000000000001';
const H_RUN = '91000000-0000-4000-8000-000000000001';
const HISTORY = { missionId: H_MISSION, temporalRunId: H_RUN };

function apiRecordFor(phase) {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST, targetDigest: DIGEST };
  const wb = binding();
  const record = {
    version: 1, phase, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: API_DEP_UID, createAttemptId: ATTEMPT,
    desiredReplicas: 1,
    binding: { ref: `offscreen-dev-workspace:api-foundation-${'1'.repeat(64)}`, fingerprint: '1'.repeat(64), digest: DIGEST, nodes },
    workerBinding: { deploymentUid: DEP_UID, ref: wb.ref, digest: wb.digest, bundleSha256: wb.bundleSha256, temporalNamespaceId: TEMPORAL_ID },
    manifestSha256: '8'.repeat(64),
    journal: { device: '64769', inode: '1234', records: 1, bytes: 200, sha256: 'a'.repeat(64) },
  };
  if (phase === 'prepare-pending') Object.assign(record, { deploymentUid: null, binding: null, workerBinding: null, manifestSha256: null });
  if (phase === 'create-pending') Object.assign(record, { deploymentUid: null, manifestSha256: null });
  if (phase === 'parked') record.desiredReplicas = 0;
  return record;
}

/** Direct registry write (test-only) of the retained apiFoundation field; undefined removes it. */
function setApiRecord(root, value) {
  const snapshot = JSON.parse(readFileSync(registryFilePath(root), 'utf8'));
  if (value === undefined) delete snapshot.environmentsById['dev-1'].apiFoundation;
  else snapshot.environmentsById['dev-1'].apiFoundation = value;
  writeRegistry(root, snapshot);
}
function apiFixture(phase) {
  const f = execFixture();
  if (phase) setApiRecord(f.root, apiRecordFor(phase));
  return f;
}
const tailOf = (f, n = 6) => f.spawns[0].args.slice(-n);
async function finishRun(f, input, hooks = {}) {
  const p = run(f, hooks, input);
  await tick(20);
  f.children[0].finish(OK_LINE, 0);
  return p;
}

test('API-E1-12 T03 fixtures: every phase record validates against the Worker record', () => {
  const f = execFixture();
  try {
    for (const phase of API_PHASES) setApiRecord(f.root, apiRecordFor(phase));
    assert.equal(readExistingRegistryV2(f.root).environmentsById['dev-1'].apiFoundation.phase, 'park-incomplete');
  } finally { f.cleanup(); }
});

test('API-E1-12 T03 every API phase refuses normal submit and unrestricted proof before beforeSpawn, intent or spawn', async () => {
  for (const phase of API_PHASES) {
    const f = apiFixture(phase);
    try {
      let hooks = 0;
      const h = { beforeSpawn: () => { hooks += 1; }, exchange: () => { hooks += 1; } };
      await assert.rejects(run(f, h, { clientArgs: ['submit', U4] }), refusalId('agent-exec-api-lane'), `${phase} submit`);
      await assert.rejects(run(f, h, { mode: 'proof', clientArgs: undefined }), refusalId('agent-exec-api-lane'), `${phase} proof`);
      await assert.rejects(run(f, h, { mode: 'proof', clientArgs: [] }), refusalId('agent-exec-api-lane'), `${phase} proof []`);
      assert.equal(hooks, 0, `${phase} no hook`);
      assert.equal(f.spawns.length, 0, `${phase} no spawn`);
      assert.equal(f.releases, 3, `${phase} lock released on each refusal`);
    } finally { f.cleanup(); }
  }
});

test('API-E1-12 T03 every API phase permits normal get/reconcile and fixed history-only with exact argv and no extra args', async () => {
  for (const phase of API_PHASES) {
    const get = apiFixture(phase);
    try {
      const r = await finishRun(get, { clientArgs: ['get', U4, RUN] });
      assert.equal(r.uncertain, false, `${phase} get`);
      assert.equal(r.identity.apiLane, true);
      assert.deepEqual(tailOf(get, 6), ['--', 'node', API_NORMAL, 'get', U4, RUN], `${phase} get argv`);
    } finally { get.cleanup(); }
    const rec2 = apiFixture(phase);
    try {
      const r = await finishRun(rec2, { clientArgs: ['reconcile', U4] });
      assert.equal(r.uncertain, false, `${phase} reconcile`);
      assert.deepEqual(tailOf(rec2, 5), ['--', 'node', API_NORMAL, 'reconcile', U4]);
    } finally { rec2.cleanup(); }
    const hist = apiFixture(phase);
    try {
      const r = await finishRun(hist, { mode: 'proof', clientArgs: undefined, historyOnly: HISTORY });
      assert.equal(r.uncertain, false, `${phase} history`);
      assert.equal(r.identity.apiLane, true);
      assert.deepEqual(tailOf(hist, 6), ['--', 'node', API_PROOF, '--history-only', H_MISSION, H_RUN], `${phase} history argv`);
      assert.equal(hist.spawns.length, 1);
      assert.equal(hist.spawns[0].args.includes('-t'), false);
    } finally { hist.cleanup(); }
  }
  assert.deepEqual(
    buildAgentExecArgs({ namespace: NS, podName: 'p', apiLane: true }, 'proof', [], HISTORY).slice(-6),
    ['--', 'node', API_PROOF, '--history-only', H_MISSION, H_RUN],
  );
});

test('API-E1-12 T03 history-only identity enforcement: UUIDv4 mission, canonical run, proof-only, no arbitrary args', async () => {
  const f = apiFixture('active');
  try {
    for (const bad of [
      'x', 1, true, { missionId: H_MISSION }, { temporalRunId: H_RUN }, { missionId: 'nope', temporalRunId: H_RUN },
      { missionId: H_MISSION, temporalRunId: 'nope' }, { missionId: 'A0000000-0000-4000-8000-00000000000A', temporalRunId: H_RUN }, { missionId: 7, temporalRunId: H_RUN },
    ]) {
      await assert.rejects(run(f, {}, { mode: 'proof', clientArgs: undefined, historyOnly: bad }), refusalId('agent-exec-args'), JSON.stringify(bad));
    }
    // history-only is a proof-mode discriminator; normal mode never accepts it
    await assert.rejects(run(f, {}, { clientArgs: ['get', U4, RUN], historyOnly: HISTORY }), refusalId('agent-exec-args'));
    // proof mode never accepts arbitrary arguments, history-only or not
    await assert.rejects(run(f, {}, { mode: 'proof', clientArgs: ['--history-only', H_MISSION, H_RUN], historyOnly: HISTORY }), refusalId('agent-exec-args'));
    await assert.rejects(run(f, {}, { mode: 'proof', clientArgs: ['x'], historyOnly: HISTORY }), refusalId('agent-exec-args'));
    assert.equal(f.spawns.length, 0);
    // a canonical but non-v4 mission is never spawned on an API lane
    await assert.rejects(
      run(f, {}, { mode: 'proof', clientArgs: undefined, historyOnly: { missionId: '90000000-0000-1000-8000-000000000001', temporalRunId: H_RUN } }),
      refusalId('agent-exec-api-lane'),
    );
    assert.equal(f.spawns.length, 0);
  } finally { f.cleanup(); }
  assert.throws(() => buildAgentExecArgs({ namespace: NS, podName: 'p', apiLane: true }, 'proof', []), refusalId('agent-exec-api-lane'));
  assert.throws(() => buildAgentExecArgs({ namespace: NS, podName: 'p', apiLane: true }, 'proof', [], { missionId: 'x', temporalRunId: H_RUN }), refusalId('agent-exec-api-lane'));
});

test('API-E1-12 T03 invalid, corrupt or unreadable apiFoundation record refuses every mode including get and history', async () => {
  const good = apiRecordFor('active');
  const bads = [
    ['explicit null', null], ['array', []], ['string', 'active'], ['empty object', {}],
    ['extra key', { ...good, extra: 1 }], ['version 2', { ...good, version: 2 }], ['unknown phase', { ...good, phase: 'running' }],
    ['missing journal', (() => { const r = { ...good }; delete r.journal; return r; })()], ['bad namespace uid', { ...good, namespaceUid: 'x' }],
  ];
  for (const [name, value] of bads) {
    const f = execFixture();
    try {
      setApiRecord(f.root, value);
      let hooks = 0;
      const h = { beforeSpawn: () => { hooks += 1; } };
      for (const input of [
        { clientArgs: ['get', U4, RUN] }, { clientArgs: ['reconcile', U4] }, { clientArgs: ['submit', U4] },
        { mode: 'proof', clientArgs: undefined, historyOnly: HISTORY }, { mode: 'proof', clientArgs: undefined },
      ]) {
        await assert.rejects(run(f, h, input), refusalId('agent-exec-api-record'), `${name} ${JSON.stringify(input)}`);
      }
      assert.equal(hooks, 0, name);
      assert.equal(f.spawns.length, 0, name);
    } finally { f.cleanup(); }
  }
  const f = apiFixture('active');
  try {
    fsx.writeFileSync(registryFilePath(f.root), '{ not json');
    await assert.rejects(run(f, {}, { clientArgs: ['get', U4, RUN] }), refusalId('agent-exec-api-record'));
    assert.equal(f.spawns.length, 0);
  } finally { f.cleanup(); }
});

test('API-E1-12 T03 record is re-read at all three identity points', async () => {
  // 1. appears between the first read and spawn (inside beforeSpawn): ordinary submit and proof refuse, no spawn
  for (const [label, input] of [['submit', { clientArgs: ['submit', U4] }], ['proof', { mode: 'proof', clientArgs: undefined }]]) {
    const f = execFixture();
    try {
      await assert.rejects(run(f, { beforeSpawn: () => setApiRecord(f.root, apiRecordFor('parked')) }, input), refusalId('agent-exec-api-lane'), label);
      assert.equal(f.spawns.length, 0, label);
      assert.equal(f.releases, 1);
    } finally { f.cleanup(); }
  }
  // 1b. appears before spawn for an otherwise-permitted verb: the lane identity changed, no spawn
  {
    const f = execFixture();
    try {
      await assert.rejects(run(f, { beforeSpawn: () => setApiRecord(f.root, apiRecordFor('active')) }, { clientArgs: ['get', U4, RUN] }), refusalId('agent-exec-pod'));
      assert.equal(f.spawns.length, 0);
    } finally { f.cleanup(); }
  }
  // 2. an API record that becomes invalid or vanishes before spawn refuses, no spawn
  for (const [label, next, id] of [['corrupted', { version: 9 }, 'agent-exec-api-record'], ['removed', undefined, 'agent-exec-pod']]) {
    const f = apiFixture('active');
    try {
      await assert.rejects(
        run(f, { beforeSpawn: () => setApiRecord(f.root, next) }, { mode: 'proof', clientArgs: undefined, historyOnly: HISTORY }),
        refusalId(id), label,
      );
      assert.equal(f.spawns.length, 0, label);
    } finally { f.cleanup(); }
  }
  // 3. final identity: changed or invalid after spawn is transport-uncertain, never success
  for (const [label, fixturePhase, next, reason] of [
    ['removed', 'active', undefined, 'final-identity-changed'],
    ['corrupted', 'active', { version: 9 }, 'final-identity-unverified'],
    ['appeared', null, apiRecordFor('active'), 'final-identity-changed'],
  ]) {
    const f = apiFixture(fixturePhase);
    try {
      const input = fixturePhase ? { mode: 'proof', clientArgs: undefined, historyOnly: HISTORY } : { clientArgs: ['get', U4, RUN] };
      const r = await finishRun(f, input, { exchange: (c) => { setApiRecord(f.root, next); c.stdin.end(); } });
      assert.equal(f.spawns.length, 1, label);
      assert.equal(r.uncertain, true, label);
      assert.equal(r.finalIdentity, null, label);
      assert.ok(r.reasons.includes(reason), `${label}: ${r.reasons}`);
      assert.equal(r.classification.classification, 'transport-uncertain', label);
      assert.equal(r.classification.code, 'agent-exec-identity-lost', label);
      assert.equal(f.releases, 1);
    } finally { f.cleanup(); }
  }
});

test('API-E1-12 T03 no injected hook, dep or input property can bypass the lane or make proof mode read-only by name', async () => {
  const f = apiFixture('active');
  try {
    f.deps.readApiFoundationRecord = () => null;
    f.deps.assertApiLane = () => false;
    f.deps.apiFoundation = null;
    f.deps.historyOnly = HISTORY;
    f.deps.readOnly = true;
    f.deps.mode = 'history';
    const hooks = { readOnly: true, historyOnly: HISTORY, isHistoryOnly: () => true, beforeSpawn: () => { throw new Error('must not run'); } };
    await assert.rejects(run(f, hooks, { mode: 'proof', clientArgs: undefined, readOnly: true, proofMode: 'history', exec: 'history' }), refusalId('agent-exec-api-lane'));
    await assert.rejects(run(f, hooks, { clientArgs: ['submit', U4], readOnly: true, apiLane: false }), refusalId('agent-exec-api-lane'));
    await assert.rejects(run(f, hooks, { mode: 'history', clientArgs: undefined, historyOnly: HISTORY }), refusalId('agent-exec-mode'));
    await assert.rejects(run(f, hooks, { mode: 'proof', clientArgs: undefined, historyOnly: true }), refusalId('agent-exec-args'));
    assert.equal(f.spawns.length, 0);
  } finally { f.cleanup(); }
});

test('API-E1-12 T03 ordinary Worker slot (no record) keeps old behavior: submit passes, plain proof argv even with a supplied history identity', async () => {
  const submit = execFixture();
  try {
    const r = await finishRun(submit, { clientArgs: ['submit', U4] }, { exchange: (c) => c.stdin.end('x') });
    assert.equal(r.uncertain, false);
    assert.equal(r.identity.apiLane, false);
    assert.deepEqual(tailOf(submit, 4), ['node', API_NORMAL, 'submit', U4]);
  } finally { submit.cleanup(); }
  for (const input of [{ mode: 'proof', clientArgs: undefined }, { mode: 'proof', clientArgs: undefined, historyOnly: HISTORY }]) {
    const f = execFixture();
    try {
      const r = await finishRun(f, input, { exchange: (c) => c.stdin.end() });
      assert.equal(r.uncertain, false);
      assert.equal(r.identity.apiLane, false);
      assert.deepEqual(f.spawns[0].args.slice(-3), ['--', 'node', API_PROOF], 'byte-identical plain proof argv');
      assert.equal(f.spawns[0].args.includes('--history-only'), false);
    } finally { f.cleanup(); }
  }
  assert.equal(
    buildAgentExecArgs({ namespace: NS, podName: 'p', apiLane: false }, 'proof', [], HISTORY).join(' '),
    `--context kind-offscreen-dev -n ${NS} exec -i p -c agent-worker -- node ${API_PROOF}`,
  );
});

// DEFECT evidence (source not edited by T03): withOwnedAgentExec validates historyOnly.missionId only as a canonical UUID,
// so a non-v4 mission passes input validation and beforeSpawn (the session journals its intent) and is refused only later
// in buildAgentExecArgs. The contract requires UUIDv4 mission enforcement before intent. Remove `todo` once fixed.
test('API-E1-12 T03 non-v4 history mission is refused before beforeSpawn/intent', async () => {
  const f = apiFixture('active');
  try {
    let hooks = 0;
    await assert.rejects(
      run(f, { beforeSpawn: () => { hooks += 1; } }, { mode: 'proof', clientArgs: undefined, historyOnly: { missionId: '90000000-0000-1000-8000-000000000001', temporalRunId: H_RUN } }),
      (e) => e.id === 'agent-exec-args' || e.id === 'agent-exec-api-lane',
    );
    assert.equal(hooks, 0, 'beforeSpawn must not run for a non-v4 mission');
  } finally { f.cleanup(); }
});

/** Complete raw D08 inventory for an ordinary owner: namespace present, no D08 role objects. */
function ordinaryD08Inventory(uid) {
  return (owner) => ({
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: owner.namespace, uid, labels: { 'offscreen.dev/slot': owner.slotId } } },
    items: [],
  });
}
