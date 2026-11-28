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
