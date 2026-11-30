import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { admitAgentWorker, assessAgentCapacity, planAgentPath, sumOtherReservedMiB } from '../src/application/dev-agent-startup.mjs';
import {
  acquireSlotOperationLock,
  compareAndWriteAgentWorker,
  readAgentWorkerRecord,
  readExistingRegistryV2,
  registryFilePath,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const MIB = 1024; // KiB
const FLOOR = 4 * 1024 * MIB; // 4 GiB in KiB
const LEAN_LIMIT = 512;

function pendingRec(overrides = {}) {
  return {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: null,
    createAttemptId: ATTEMPT, phase: 'prepare-pending', binding: null, desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: null,
    ...overrides,
  };
}

function ownerRecord(n) {
  return {
    slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
    ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
    processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null,
  };
}

async function withRegistry(fn) {
  const root = mkdtempSync(join(tmpdir(), 'offscreen-agent-capacity-'));
  try {
    writeRegistry(root, {
      version: 2, nextSequence: 4,
      environmentsById: { 'dev-1': ownerRecord(1), 'dev-2': ownerRecord(2), 'dev-3': ownerRecord(3) },
      defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2', '/canonical/checkout-3': 'dev-3' },
    });
    return await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const readBytes = (root) => readFileSync(registryFilePath(root), 'utf8');
const node = { metadata: { name: 'n1' }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '8', memory: '32Gi', pods: '110' } } };

/** Fake dependency set over a REAL temp registry; no cluster or process access. */
function makeAgent(root, slotId, opts = {}) {
  const lock = acquireSlotOperationLock({ registryRoot: root, slotId, tryOnly: true });
  const calls = { builds: 0, admitSeen: [], observeCluster: 0 };
  const agent = {
    lockHeld: () => lock.isHeld(),
    newId: () => ATTEMPT,
    observeOptional: async () => ({ ok: true, deployment: null, pods: [] }),
    observeNamespace: async () => ({ ok: true, namespace: `offscreen-dev-${slotId.slice(-1)}`, id: TEMPORAL_ID }),
    observeCluster: async () => {
      calls.observeCluster += 1;
      await opts.onObserveCluster?.(calls.observeCluster);
      return { ok: true, nodes: [node], pods: [] };
    },
    // Deliberately stale pre-check view: other reservations unseen.
    readOtherReservedMiB: async () => 0,
    readMemAvailableKib: async () => (typeof opts.mem === 'function' ? opts.mem() : opts.mem),
    readMemAvailableKibSync: opts.syncMem === undefined ? () => (typeof opts.mem === 'function' ? opts.mem() : opts.mem) : opts.syncMem,
    cas: (args) => {
      calls.admitSeen.push(typeof args.admit);
      return compareAndWriteAgentWorker({ registryRoot: root, slotId, slotLock: lock, ...args });
    },
    buildArtifact: async () => {
      calls.builds += 1;
      throw Object.assign(new Error('stop after build'), { id: 'stop-here' });
    },
  };
  const ctx = {
    record: { slotId, namespace: `offscreen-dev-${slotId.slice(-1)}` },
    projected: { namespaceUid: NS_UID },
    temporal: { id: TEMPORAL_ID, namespace: `offscreen-dev-${slotId.slice(-1)}` },
  };
  const plan = { mode: 'select', selection: { replicas: 1, memoryProfile: 'lean' }, retained: null };
  return { agent, ctx, plan, calls, release: () => lock.release() };
}

const roomForOne = FLOOR + 700 * MIB; // needs floor+512 for one, floor+1024 for two

test('two slots racing for headroom that fits one: exactly one commits prepare-pending, other refuses with no write and no build', async () => {
  await withRegistry(async (root) => {
    const a = makeAgent(root, 'dev-1', { mem: roomForOne });
    const b = makeAgent(root, 'dev-2', { mem: roomForOne });
    try {
      const [ra, rb] = await Promise.all([admitAgentWorker(a.plan, a.ctx, a.agent), admitAgentWorker(b.plan, b.ctx, b.agent)]);
      const ids = [ra, rb].map((r) => r.refusals[0].id).sort();
      // Winner proceeds to build (which the fake stops); loser is refused by the atomic predicate.
      assert.deepEqual(ids, ['agent-artifact', 'agent-worker-capacity']);
      assert.equal(a.calls.builds + b.calls.builds, 1);
      const phases = ['dev-1', 'dev-2'].map((s) => readAgentWorkerRecord(root, s)?.phase ?? null).sort();
      assert.deepEqual(phases, [null, 'prepare-pending']);
      assert.deepEqual(a.calls.admitSeen.concat(b.calls.admitSeen).filter((x) => x !== 'function'), []);
    } finally { a.release(); b.release(); }
  });
});

test('a sibling reservation added after the pre-check and before the CAS is counted from the same snapshot', async () => {
  await withRegistry(async (root) => {
    const a = makeAgent(root, 'dev-1', {
      mem: roomForOne,
      onObserveCluster: () => {
        // Sibling reserves after dev-1's stale pre-check view, before dev-1's CAS.
        const l = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-2', tryOnly: true });
        try { compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock: l, expected: null, next: pendingRec() }); } finally { l.release(); }
      },
    });
    try {
      const r = await admitAgentWorker(a.plan, a.ctx, a.agent);
      assert.equal(r.refusals[0].id, 'agent-worker-capacity');
      assert.equal(a.calls.builds, 0);
      assert.equal(readAgentWorkerRecord(root, 'dev-1'), null);
      assert.equal(readAgentWorkerRecord(root, 'dev-2').phase, 'prepare-pending');
    } finally { a.release(); }
  });
});

test('unknown or unreadable MemAvailable writes no reservation and builds nothing', async () => {
  for (const mem of [0, Number.NaN, undefined]) {
    await withRegistry(async (root) => {
      const a = makeAgent(root, 'dev-1', { mem: FLOOR * 4 }); // pre-check passes
      a.agent.readMemAvailableKibSync = () => mem; // atomic read is unknown
      const before = readBytes(root);
      try {
        const r = await admitAgentWorker(a.plan, a.ctx, a.agent);
        assert.equal(r.refusals[0].id, 'agent-worker-capacity');
        assert.match(r.refusals[0].detail, /capacity-unknown/);
        assert.equal(a.calls.builds, 0);
        assert.equal(readBytes(root), before);
      } finally { a.release(); }
    });
  }
  // A throwing or asynchronous sync reader is also unknown.
  for (const syncMem of [() => { throw new Error('EACCES'); }, async () => FLOOR * 4]) {
    await withRegistry(async (root) => {
      const a = makeAgent(root, 'dev-1', { mem: FLOOR * 4, syncMem });
      const before = readBytes(root);
      try {
        const r = await admitAgentWorker(a.plan, a.ctx, a.agent);
        assert.equal(r.refusals[0].id, 'agent-worker-capacity');
        assert.equal(a.calls.builds, 0);
        assert.equal(readBytes(root), before);
      } finally { a.release(); }
    });
  }
});

test('failed host admission (pre-check) builds nothing and writes nothing; siblings preserved byte-for-byte', async () => {
  await withRegistry(async (root) => {
    const sibLock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-2', tryOnly: true });
    compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock: sibLock, expected: null, next: pendingRec() });
    sibLock.release();
    const a = makeAgent(root, 'dev-1', { mem: FLOOR }); // below floor + 512
    const before = readBytes(root);
    const siblingBefore = JSON.stringify(readExistingRegistryV2(root).environmentsById['dev-2']);
    try {
      const r = await admitAgentWorker(a.plan, a.ctx, a.agent);
      assert.equal(r.refusals[0].id, 'capacity-host');
      assert.equal(a.calls.builds, 0);
      assert.equal(readBytes(root), before);
      assert.equal(JSON.stringify(readExistingRegistryV2(root).environmentsById['dev-2']), siblingBefore);
    } finally { a.release(); }
  });
});

test('winning admission preserves sibling records and unrelated registry fields', async () => {
  await withRegistry(async (root) => {
    const before = readExistingRegistryV2(root);
    const a = makeAgent(root, 'dev-1', { mem: roomForOne });
    try {
      await admitAgentWorker(a.plan, a.ctx, a.agent);
      const after = readExistingRegistryV2(root);
      assert.deepEqual(after.environmentsById['dev-2'], before.environmentsById['dev-2']);
      assert.deepEqual(after.environmentsById['dev-3'], before.environmentsById['dev-3']);
      assert.deepEqual(after.defaultEnvironmentByCheckout, before.defaultEnvironmentByCheckout);
      assert.equal(after.environmentsById['dev-1'].agentWorker.phase, 'prepare-pending');
    } finally { a.release(); }
  });
});

test('post-reservation recheck still exists: a pressure drop after the journal rolls back and does not build', async () => {
  await withRegistry(async (root) => {
    let asyncReads = 0;
    const a = makeAgent(root, 'dev-1', { mem: roomForOne });
    a.agent.readMemAvailableKib = async () => (++asyncReads === 1 ? roomForOne : FLOOR);
    try {
      const r = await admitAgentWorker(a.plan, a.ctx, a.agent);
      assert.equal(r.refusals[0].id, 'capacity-host');
      assert.equal(asyncReads, 2);
      assert.equal(a.calls.builds, 0);
      assert.equal(readAgentWorkerRecord(root, 'dev-1'), null);
    } finally { a.release(); }
  });
});

test('registry hook: refusal leaves bytes unchanged; async hook refused; hook sees a fresh private snapshot and runs after the stale check', async () => {
  await withRegistry((root) => {
    const lock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-1', tryOnly: true });
    try {
      const base = { registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: pendingRec() };
      const before = readBytes(root);
      const refuses = (admit, detail) => {
        assert.throws(() => compareAndWriteAgentWorker({ ...base, admit }), (e) => e.id === 'agent-worker-capacity' && (detail === undefined || e.message === detail));
        assert.equal(readBytes(root), before);
      };
      refuses(() => ({ ok: false, detail: 'nope' }), 'nope');
      refuses(() => undefined);
      refuses(() => { throw new Error('boom'); });
      refuses(async () => ({ ok: true }), 'admission predicate must be synchronous');
      // Stale expected record: the predicate is never consulted.
      let called = false;
      assert.throws(() => compareAndWriteAgentWorker({ ...base, expected: pendingRec(), next: null, noUnknownMutation: true, admit: () => { called = true; return { ok: true }; } }), (e) => e.id === 'agent-worker-stale');
      assert.equal(called, false);
      // Passing predicate receives the current snapshot; mutating it does not leak into the write.
      let seen;
      compareAndWriteAgentWorker({ ...base, admit: (snap, ctx) => { seen = { slotId: ctx.slotId, ids: Object.keys(snap.environmentsById) }; delete snap.environmentsById['dev-2']; return { ok: true }; } });
      assert.deepEqual(seen, { slotId: 'dev-1', ids: ['dev-1', 'dev-2', 'dev-3'] });
      assert.ok(readExistingRegistryV2(root).environmentsById['dev-2']);
      assert.equal(readAgentWorkerRecord(root, 'dev-1').phase, 'prepare-pending');
    } finally { lock.release(); }
  });
});

test('default-slot and hook-less callers behave identically', async () => {
  assert.deepEqual(planAgentPath(null, {}), { mode: 'none' });
  await withRegistry((root) => {
    const lock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-1', tryOnly: true });
    try {
      compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: lock, expected: null, next: pendingRec() });
      assert.equal(readAgentWorkerRecord(root, 'dev-1').phase, 'prepare-pending');
    } finally { lock.release(); }
  });
});

test('sumOtherReservedMiB excludes the selected slot and counts only pending phases', () => {
  const env = (phase, replicas, profile) => ({ agentWorker: { phase, desiredReplicas: replicas, memoryProfile: profile } });
  const snap = { environmentsById: {
    a: env('prepare-pending', 1, 'lean'), b: env('create-pending', 2, 'fallback'), c: env('activation-pending', 1, 'lean'),
    d: env('active', 2, 'lean'), e: env('parked', 0, 'lean'), f: {}, self: env('prepare-pending', 2, 'fallback'),
  } };
  assert.equal(sumOtherReservedMiB(snap, 'self'), 512 + 2 * 768 + 512);
});

test('retained-profile: capacity is judged for the requested profile on host and nodes', () => {
  const node = (memory) => ({ metadata: { name: 'n1' }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], allocatable: { cpu: '4', memory, pods: '110' } } });
  const cluster = (memory) => ({ ok: true, nodes: [node(memory)], pods: [] });
  const base = { otherReservedMiB: 0, replicas: 1 };
  const host = FLOOR + 700 * MIB; // fits lean (512) but not fallback (768)
  assert.equal(assessAgentCapacity({ ...base, memAvailableKib: host, memoryProfile: 'lean', cluster: cluster('8Gi') }).ok, true);
  assert.equal(assessAgentCapacity({ ...base, memAvailableKib: host, memoryProfile: 'fallback', cluster: cluster('8Gi') }).id, 'capacity-host');
  assert.equal(assessAgentCapacity({ ...base, memAvailableKib: FLOOR * 4, memoryProfile: 'lean', cluster: cluster('300Mi') }).ok, true);
  assert.equal(assessAgentCapacity({ ...base, memAvailableKib: FLOOR * 4, memoryProfile: 'fallback', cluster: cluster('300Mi') }).id, 'capacity-nodes');
});

// ---- API-E1-13 T04: competing slots with an API role, both orders (CAPACITY section 2) ----
import { buildCombinedAdmit, checkCapacity } from '../src/application/dev-agent-startup.mjs';

const API_JOURNAL = { device: '1', inode: '2', records: 1, bytes: 100, sha256: 'a'.repeat(64) };
const apiPending = (replicas, phase = 'prepare-pending') => ({
  version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: null, createAttemptId: ATTEMPT,
  phase, binding: null, workerBinding: null, desiredReplicas: replicas, manifestSha256: null, journal: { ...API_JOURNAL },
});
function seedPaired(root, slot, apiReplicas) {
  const snap = readExistingRegistryV2(root);
  snap.environmentsById[slot].agentWorker = pendingRec();
  snap.environmentsById[slot].apiFoundation = apiPending(apiReplicas);
  writeRegistry(root, snap);
}
const roomFor1400 = FLOOR + 1400 * MIB;

test('order A: paired (Worker 512 + 3 API 768) holds first; Worker-only loser refused, no build, registry bytes identical', async () => {
  await withRegistry(async (root) => {
    seedPaired(root, 'dev-2', 3);
    const loser = makeAgent(root, 'dev-1', { mem: roomFor1400 });
    const before = readBytes(root);
    try {
      const r = await admitAgentWorker(loser.plan, loser.ctx, loser.agent);
      assert.equal(r.refusals[0].id, 'agent-worker-capacity');
      assert.equal(loser.calls.builds, 0);
      assert.equal(readBytes(root), before);
      assert.equal(sumOtherReservedMiB(readExistingRegistryV2(root), 'dev-1'), 512 + 768);
      // Worker-only sums alone (512+512=1024) would have admitted: the API amount is decisive.
    } finally { loser.release(); }
  });
});

test('order B: Worker-only holds first; the paired admission closure refuses on the same locked snapshot, registry unchanged', async () => {
  await withRegistry(async (root) => {
    const sibLock = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-2', tryOnly: true });
    compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-2', slotLock: sibLock, expected: null, next: pendingRec() });
    sibLock.release();
    const before = readBytes(root);
    const snap = readExistingRegistryV2(root);
    const agent = { readMemAvailableKibSync: () => roomFor1400 };
    const paired = buildCombinedAdmit(agent, 'dev-1', { replicas: 1, memoryProfile: 'lean' }, { apiReplicas: 3 });
    assert.equal(paired(snap).ok, false); // 512 + 1280 > 1400
    const workerOnly = buildCombinedAdmit(agent, 'dev-1', { replicas: 1, memoryProfile: 'lean' });
    assert.equal(workerOnly(snap).ok, true); // 512 + 512 fits: Worker-only external shape unchanged
    const ample = buildCombinedAdmit({ readMemAvailableKibSync: () => FLOOR + 1792 * MIB }, 'dev-1', { replicas: 1, memoryProfile: 'lean' }, { apiReplicas: 3 });
    assert.equal(ample(snap).ok, true);
    assert.equal(readBytes(root), before);
  });
});

test('sumOtherReservedMiB counts API pending phases only, excludes self, malformed API is unknown', () => {
  const env = (phase, replicas) => ({ apiFoundation: { phase, desiredReplicas: replicas } });
  const snap = { environmentsById: { a: env('prepare-pending', 3), b: env('create-pending', 1), c: env('activation-pending', 1), d: env('active', 3), e: env('parked', 0), self: env('prepare-pending', 3) } };
  assert.equal(sumOtherReservedMiB(snap, 'self'), 768 + 256 + 256);
  assert.ok(Number.isNaN(sumOtherReservedMiB({ environmentsById: { a: { apiFoundation: { phase: 'prepare-pending', desiredReplicas: -1 } } } }, 'x')));
  assert.ok(Number.isNaN(sumOtherReservedMiB({ environmentsById: { a: { apiFoundation: 'x' } } }, 'x')));
});

test('checkCapacity: Worker-only default shape unchanged; API replicas add 256MiB each and refuse when unreadable', async () => {
  const mk = (mem) => ({ readMemAvailableKib: async () => mem, readOtherReservedMiB: async () => 0, observeCluster: async () => ({ ok: true, nodes: [node], pods: [] }) });
  const sel = { replicas: 1, memoryProfile: 'lean' };
  assert.equal((await checkCapacity(mk(FLOOR + 600 * MIB), sel)).ok, true);
  assert.equal((await checkCapacity(mk(FLOOR + 600 * MIB), sel, { apiReplicas: 3 })).ok, false);
  assert.equal((await checkCapacity(mk(FLOOR + 1300 * MIB), sel, { apiReplicas: 3 })).ok, true);
  assert.equal((await checkCapacity(mk(FLOOR + 5000 * MIB), sel, { apiReplicas: 2 })).ok, false);
});
