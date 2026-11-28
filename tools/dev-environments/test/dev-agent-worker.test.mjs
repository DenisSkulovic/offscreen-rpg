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
    processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null, ...extra,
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
    snap.environmentsById['dev-1'].resourceUids = { namespace: 'uid-1', deployment: DEP_UID };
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
      assert.deepEqual(snap.environmentsById['dev-1'].resourceUids, { namespace: 'uid-1' });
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
const ownerRef = (kind, uid) => [{ kind, uid, controller: true }];

function frozen(replicas = 1) {
  const b = binding({ bundleSha256: 'e'.repeat(64) });
  const doc = renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 3100 } }, {
    agentWorker: { ref: b.ref, bundleSha256: b.bundleSha256, namespaceId: TEMPORAL_ID, replicas, memoryProfile: 'lean' },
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
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ ready: true, image: `docker.io/library/${REF}`, imageID: `docker.io/library/x@${IMAGE_ID}` }] },
  });
  const observation = {
    ok: true,
    deployment: {
      metadata: { uid: DEP_UID, namespace: NS, generation: 2, annotations: { 'deployment.kubernetes.io/revision': '1' } },
      spec: { replicas: 2, template: { spec: { containers: [container()] } } },
      status: { observedGeneration: 2, replicas: 2, updatedReplicas: 2, readyReplicas: 2, availableReplicas: 2 },
    },
    replicaSets: [{ metadata: { uid: RS_UID, ownerReferences: ownerRef('Deployment', DEP_UID), annotations: { 'deployment.kubernetes.io/revision': '1' } } }],
    pods: [pod(0), pod(1)],
  };
  return { record: r, observation: over(observation) ?? observation, pod };
}
const classify = (over = (o) => o, record) => {
  const w = world(over);
  return classifyAgentWorker({ record: record ?? w.record, observation: w.observation, namespace: NS, session: { generation: 1 }, resolveImageIds: () => [IMAGE_ID] });
};

test('T04 observation: exact two-replica ready, then each negative classification', () => {
  assert.deepEqual(classify().state, 'ready');
  assert.equal(classify().ok, true);
  assert.deepEqual(classify().podUids, POD_UIDS);
  assert.match(classify((o) => { o.deployment.metadata.uid = DEP_UID.replace('3', '9'); }).reasons.join(), /uid-mismatch/);
  assert.match(classify((o) => { o.deployment.status.observedGeneration = 1; }).reasons.join(), /generation-pending/);
  const gen = classifyAgentWorker({ ...world(), record: world().record, observation: world().observation, namespace: NS, session: { generation: 5 }, resolveImageIds: () => [IMAGE_ID] });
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
function handoffFixture(over = {}) {
  const m = frozen();
  const record = rec('activation-pending', { binding: m.binding, manifestSha256: m.sha256, desiredReplicas: 1 });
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
