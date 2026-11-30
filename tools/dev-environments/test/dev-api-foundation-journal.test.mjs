// API-E1-15 T03: journal fault fixtures (JOURNAL-CUSTODY sections 1-3).
// Disposable temp dirs, ACTUAL journal files, a real v2 registry with an
// attached slot and a real slot lock, an independent second open, and injected
// fs / registry-CAS faults. Offline: no cluster, no network, no child workload.
// No assertion here repairs, truncates or adopts anything: every refusal case
// also proves the tampered bytes (and the registry bytes) are left untouched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  closeSync,
  constants as fsConstants,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import * as realFs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  API_JOURNAL_COMPLETED_TEXT,
  API_JOURNAL_MAX_BYTES,
  API_JOURNAL_MAX_RECORD_BYTES,
  API_JOURNAL_MAX_RECORDS,
  apiJournalFreeze,
  apiJournalPath,
  appendCommitted,
  canStartNewApiMission,
  closeApiJournal,
  computeApiJournalCheckpoint,
  encodeApiJournalHeader,
  initializeFreshApiJournal,
  normalizeApiJournalRecord,
  openApiJournal,
  revalidateApiJournal,
  verifyApiJournal,
} from '../src/application/dev-api-foundation-journal.mjs';
import {
  acquireSlotOperationLock,
  readApiFoundationRecord,
  readExistingRegistryV2,
  registryFilePath,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const POD = '99999999-9999-4999-8999-999999999999';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const MAN = `sha256:${'d'.repeat(64)}`;
const AGENT_FP = 'e'.repeat(64);
const AGENT_DIGEST = `sha256:${'f'.repeat(64)}`;
const BUNDLE = '9'.repeat(64);
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const SLOT = 'dev-1';
const AT = '2026-11-30T10:00:00.000Z';
const SCOPE = { slotId: SLOT, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID };
const COMPLETED = { status: 'completed', text: API_JOURNAL_COMPLETED_TEXT, steps: 1, toolCalls: 0 };

// ------------------------------------------------------------------ fixtures

function binding() {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:api-foundation-${FP}`, fingerprint: FP, digest: DIGEST, nodes };
}
const workerBinding = () => ({
  deploymentUid: WORKER_UID,
  ref: `offscreen-dev-workspace:agent-${AGENT_FP}`,
  digest: AGENT_DIGEST,
  bundleSha256: BUNDLE,
  temporalNamespaceId: TEMPORAL_ID,
});
function agentRecord() {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CFG, manifestDigest: MAN, targetDigest: AGENT_DIGEST };
  return {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: WORKER_UID,
    createAttemptId: ATTEMPT, phase: 'active',
    binding: { ref: `offscreen-dev-workspace:agent-${AGENT_FP}`, fingerprint: AGENT_FP, digest: AGENT_DIGEST, bundleSha256: BUNDLE, nodes },
    desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: 'f'.repeat(64),
  };
}
const ownerRecord = (n, extra = {}) => ({
  slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
  ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
  processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null, ...extra,
});
const activeRecord = (journal) => ({
  version: 1, phase: 'active', namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: DEP_UID,
  createAttemptId: ATTEMPT, desiredReplicas: 1, binding: binding(), workerBinding: workerBinding(),
  manifestSha256: '8'.repeat(64), journal,
});

function seed(root, apiFoundation) {
  const dev1 = ownerRecord(1, { agentWorker: agentRecord() });
  if (apiFoundation) dev1.apiFoundation = apiFoundation;
  writeRegistry(root, {
    version: 2, nextSequence: 3,
    environmentsById: { 'dev-1': dev1, 'dev-2': ownerRecord(2) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' },
  });
}

/**
 * A real journal context: temp base, registry, slot lock, a freshly
 * initialized header-only journal bound by an active API record.
 */
function makeCtx() {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-journal-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  seed(root, null);
  const ctx = { base, root, handles: [], lock: null };
  ctx.acquire = () => {
    ctx.lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
    return ctx.lock;
  };
  ctx.releaseLock = () => { ctx.lock?.release(); ctx.lock = null; };
  ctx.acquire();
  const init = initializeFreshApiJournal({
    registryRoot: root, slotId: SLOT, slotLock: ctx.lock, namespaceUid: NS_UID,
    temporalNamespaceId: TEMPORAL_ID, createAttemptId: ATTEMPT,
  });
  seed(root, activeRecord(init.journal));
  ctx.path = apiJournalPath(root, SLOT);
  ctx.open = (extra = {}) => {
    const h = openApiJournal({ registryRoot: root, slotId: SLOT, slotLock: ctx.lock, ...extra });
    ctx.handles.push(h);
    return h;
  };
  ctx.fileBytes = () => readFileSync(ctx.path);
  ctx.regBytes = () => readFileSync(registryFilePath(root));
  ctx.api = () => readApiFoundationRecord(root, SLOT);
  /** Replace the registry checkpoint to match the given file bytes (real stat). */
  ctx.rebind = (bytes) => {
    const st = lstatSync(ctx.path, { bigint: true });
    const cp = computeApiJournalCheckpoint(st, bytes, bytes.toString('utf8').split('\n').length - 1);
    const snap = readExistingRegistryV2(root);
    snap.environmentsById[SLOT].apiFoundation.journal = cp;
    writeRegistry(root, snap);
  };
  ctx.cleanup = () => {
    for (const h of ctx.handles) closeApiJournal(h);
    ctx.releaseLock();
    try { chmodSync(join(base, 'dev-environment-sessions', 'api-foundation-receipts'), 0o700); } catch { /* absent */ }
    rmSync(base, { recursive: true, force: true });
  };
  return ctx;
}

function withCtx(fn) {
  const ctx = makeCtx();
  try {
    return fn(ctx);
  } finally {
    ctx.cleanup();
  }
}

const idOf = (e) => e?.id;
function refuses(fn, ...ids) {
  assert.throws(fn, (e) => {
    assert.ok(ids.includes(idOf(e)), `expected one of ${ids.join('|')}, got ${idOf(e)}: ${e?.message}`);
    return true;
  });
}

// record builders (n = next record number)
const nextN = (h) => h.fold.recordCount;
function intent(h, over = {}) {
  const missionId = randomUUID();
  return {
    v: 1, n: nextN(h), type: 'intent', opId: randomUUID(), missionId, workflowId: `agent-core-e1-${missionId}`,
    input: 'synthetic hello', slotId: SLOT, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID,
    apiDeploymentUid: DEP_UID, apiImageDigest: DIGEST, workerBinding: workerBinding(), podUid: POD, at: AT, ...over,
  };
}
const settle = (h, type, opId, extra) => ({ v: 1, n: nextN(h), type, opId, at: AT, ...extra });
const ack = (h, opId, runId) => settle(h, 'ack', opId, { runId });
const terminal = (h, opId, runId, state = 'completed') =>
  state === 'completed'
    ? settle(h, 'observation', opId, { runId, state, outcome: COMPLETED })
    : settle(h, 'observation', opId, { runId, state, code: `workflow-${state}` });
const running = (h, opId, runId) => settle(h, 'observation', opId, { runId, state: 'running' });

/** Append gated on commit: `dispatch` runs only if the append returned. */
function commitThenDispatch(h, rec, dispatch, options) {
  const out = appendCommitted(h, rec, options);
  dispatch();
  return out;
}

/** Wrap fs with overrides; everything else is the real node:fs. */
const fsWith = (over) => new Proxy(realFs, { get: (t, k) => (k in over ? over[k] : t[k]) });

/** Make the next registry publication fail for real (temp path is a directory). */
const regTmp = (root) => `${registryFilePath(root)}.tmp-${process.pid}`;

/** Resolve an intent into the unknown state, then return {h, i}. */
function intentOnly(ctx) {
  const h = ctx.open();
  const i = intent(h);
  appendCommitted(h, i);
  return { h, i };
}
function ackedOp(ctx, runId = randomUUID()) {
  const h = ctx.open();
  const i = intent(h);
  appendCommitted(h, i);
  appendCommitted(h, ack(h, i.opId, runId));
  return { h, i, runId };
}

/** Assert a refused-open leaves both authorities untouched (no repair). */
function assertOpenRefusedNoRepair(ctx, ids) {
  const file = ctx.fileBytes();
  const reg = ctx.regBytes();
  const inode = statSync(ctx.path, { bigint: true }).ino;
  refuses(() => ctx.open(), ...ids);
  assert.ok(ctx.fileBytes().equals(file), 'journal bytes untouched (no repair)');
  assert.ok(ctx.regBytes().equals(reg), 'registry bytes untouched (no adoption)');
  assert.equal(statSync(ctx.path, { bigint: true }).ino, inode);
  // A refused open must not leave a process claim behind: a later valid-state open is possible.
}

// ====================================================================== 1. init

test('init: fresh header-only journal, mode 0600 in a 0700 dir, exact canonical header, verified checkpoint', () => {
  withCtx((ctx) => {
    const st = statSync(ctx.path);
    assert.equal(st.mode & 0o777, 0o600);
    assert.equal(statSync(join(ctx.path, '..')).mode & 0o777, 0o700);
    const header = encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT });
    assert.ok(ctx.fileBytes().equals(header));
    const v = verifyApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock });
    assert.equal(v.checkpoint.records, 1);
    assert.equal(v.fold.recordCount, 1);
    assert.equal(canStartNewApiMission(v.fold), true);
    assert.deepEqual(v.record.journal, v.checkpoint);
  });
});

test('init: crash before prepare CAS reuses only the exact valid header-only file (same inode and attempt id)', () => {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-journal-init-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  seed(root, null);
  const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
  try {
    const args = { registryRoot: root, slotId: SLOT, slotLock: lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID };
    const first = initializeFreshApiJournal(args);
    const again = initializeFreshApiJournal({ ...args, createAttemptId: randomUUID() });
    assert.equal(again.createAttemptId, first.createAttemptId, 'existing header attempt id wins');
    assert.deepEqual(again.journal, first.journal);
  } finally {
    lock.release();
    rmSync(base, { recursive: true, force: true });
  }
});

test('init: zero-byte, partial, non-header, conflicting-header or longer files refuse and are never overwritten', () => {
  const header = encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT });
  const other = encodeApiJournalHeader({ ...SCOPE, namespaceUid: DEP_UID, createAttemptId: ATTEMPT });
  const cases = {
    zero: Buffer.alloc(0),
    partial: header.subarray(0, header.length - 1),
    junk: Buffer.from('not json\n'),
    conflict: other,
    longer: Buffer.concat([header, Buffer.from('{"v":1,"n":1,"type":"x"}\n')]),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    const base = mkdtempSync(join(tmpdir(), 'offscreen-api-journal-init-'));
    const root = join(base, 'registry');
    mkdirSync(root, { mode: 0o700 });
    seed(root, null);
    const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
    try {
      const path = apiJournalPath(root, SLOT);
      mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
      writeFileSync(path, bytes, { mode: 0o600 });
      refuses(
        () => initializeFreshApiJournal({ registryRoot: root, slotId: SLOT, slotLock: lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, createAttemptId: ATTEMPT }),
        'api-journal-conflict', 'api-journal-empty', 'api-journal-header', 'api-journal-partial', 'api-journal-record', 'api-journal-fold',
      );
      assert.ok(readFileSync(path).equals(bytes), `${name}: never overwritten`);
    } finally {
      lock.release();
      rmSync(base, { recursive: true, force: true });
    }
  }
});

test('init: forbidden once any API record exists; refused without the held slot lock; header write/fsync failure surfaces', () => {
  withCtx((ctx) => {
    refuses(
      () => initializeFreshApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID }),
      'api-journal-initialize-forbidden',
    );
    const rel = ctx.lock;
    ctx.releaseLock();
    refuses(() => initializeFreshApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: rel, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID }), 'api-journal-slot-lock');
    refuses(() => openApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: rel }), 'api-journal-slot-lock');
  });
  for (const fault of ['writeSync', 'fsyncSync']) {
    const base = mkdtempSync(join(tmpdir(), 'offscreen-api-journal-init-'));
    const root = join(base, 'registry');
    mkdirSync(root, { mode: 0o700 });
    seed(root, null);
    const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
    try {
      const fs = fsWith({ [fault]: () => { throw new Error(`injected ${fault}`); } });
      // writeSync/fsync(file) faults surface as a typed refusal; the parent-directory fsync
      // inside the directory-chain publication currently escapes untyped (reported as drift).
      assert.throws(
        () => initializeFreshApiJournal({ registryRoot: root, slotId: SLOT, slotLock: lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, fs }),
        (e) => (fault === 'writeSync' ? idOf(e) === 'api-journal-create' : /injected fsyncSync/.test(String(e?.message)) || idOf(e) === 'api-journal-create'),
      );
      assert.equal(readApiFoundationRecord(root, SLOT), null, 'no registry binding on failure');
    } finally {
      lock.release();
      rmSync(base, { recursive: true, force: true });
    }
  }
});

// ============================================================ 2. valid fold

test('valid intent -> ack -> observation -> reconcile fold; checkpoint is the exact prefix and threads forward', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    const dispatched = [];
    const i = intent(h);
    const r1 = commitThenDispatch(h, i, () => dispatched.push('start'));
    assert.equal(r1.appended, true);
    assert.equal(r1.checkpoint.records, 2);
    assert.equal(apiJournalFreeze(h.fold.state).unsettled, 1);
    const runId = randomUUID();
    const r2 = appendCommitted(h, ack(h, i.opId, runId));
    assert.equal(r2.checkpoint.records, 3);
    assert.equal(canStartNewApiMission(h.fold), true, 'known running ack does not freeze');
    // running observations never consume journal capacity and never write
    const beforeBytes = ctx.fileBytes();
    const r3 = appendCommitted(h, running(h, i.opId, runId));
    assert.equal(r3.appended, false);
    assert.ok(ctx.fileBytes().equals(beforeBytes));
    const r4 = appendCommitted(h, terminal(h, i.opId, runId));
    assert.equal(r4.appended, true);
    assert.equal(r4.checkpoint.records, 4);
    // identical terminal returned read-only
    const r5 = appendCommitted(h, terminal(h, i.opId, runId));
    assert.equal(r5.appended, false);
    assert.equal(r5.checkpoint.records, 4);
    assert.deepEqual(h.record.journal, h.checkpoint);
    assert.deepEqual(ctx.api().journal, h.checkpoint);
    closeApiJournal(h);
    // independent second open reproduces the identical fold and checkpoint
    const h2 = ctx.open();
    assert.deepEqual(h2.checkpoint, r5.checkpoint);
    assert.equal(h2.fold.recordCount, 4);
    assert.equal(canStartNewApiMission(h2.fold), true);
    assert.deepEqual(dispatched, ['start']);
  });
});

test('terminal states: each non-completed state needs its exact code; denied outcome; conflicting terminal refuses', () => {
  withCtx((ctx) => {
    const { h, i, runId } = ackedOp(ctx);
    const bad = terminal(h, i.opId, runId, 'failed');
    bad.code = 'workflow-cancelled';
    refuses(() => appendCommitted(h, bad), 'api-journal-record-invalid');
    appendCommitted(h, terminal(h, i.opId, runId, 'failed'));
    // conflicting terminal refuses and writes nothing
    const before = ctx.fileBytes();
    refuses(() => appendCommitted(h, terminal(h, i.opId, runId, 'completed')), 'api-journal-observation-conflict');
    refuses(() => appendCommitted(h, terminal(h, i.opId, runId, 'timed-out')), 'api-journal-observation-conflict');
    refuses(() => appendCommitted(h, running(h, i.opId, runId)), 'api-journal-observation-conflict');
    assert.ok(ctx.fileBytes().equals(before));
    assert.equal(h.poisoned, false);
    const i2 = intent(h);
    appendCommitted(h, i2);
    const r2 = randomUUID();
    appendCommitted(h, ack(h, i2.opId, r2));
    appendCommitted(h, settle(h, 'observation', i2.opId, { runId: r2, state: 'denied', outcome: { status: 'denied', code: 'policy-denied', steps: 0, toolCalls: 0 } }));
    assert.equal(h.fold.state.ops.get(i2.opId).terminal.state, 'denied');
  });
});

// ================================================ 3. lost response / crash intent

test('crash/lost response after committed intent: reopened journal is frozen, no new start, ack by reconcile still possible', () => {
  withCtx((ctx) => {
    const { h, i } = intentOnly(ctx);
    closeApiJournal(h); // crash before dispatch / lost response
    const h2 = ctx.open();
    assert.equal(apiJournalFreeze(h2.fold.state).unsettled, 1);
    assert.equal(canStartNewApiMission(h2.fold), false);
    const before = ctx.fileBytes();
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-frozen');
    // zero-effect evidence cannot be claimed by a different process/session
    refuses(() => appendCommitted(h2, settle(h2, 'not-dispatched', i.opId, { code: 'never-sent' })), 'api-journal-frozen');
    refuses(() => appendCommitted(h2, settle(h2, 'refused', i.opId, { code: 'not-ready' })), 'api-journal-frozen');
    assert.ok(ctx.fileBytes().equals(before), 'refusals wrote nothing');
    const runId = randomUUID();
    appendCommitted(h2, ack(h2, i.opId, runId)); // reconcile ack of the original op
    assert.equal(canStartNewApiMission(h2.fold), true);
    assert.equal(h2.fold.state.ops.get(i.opId).runId, runId);
  });
});

test('unknown then recovered ack: unknown freezes, 404/unavailable/mismatch cannot resolve it, only a verified ack can', () => {
  withCtx((ctx) => {
    const { h, i } = intentOnly(ctx);
    appendCommitted(h, settle(h, 'unknown', i.opId, { code: 'response-lost' }));
    assert.equal(canStartNewApiMission(h.fold), false);
    assert.equal(apiJournalFreeze(h.fold.state).unknown, 1);
    const before = ctx.fileBytes();
    // not-found/unavailable/mismatch are modelled as the only things a caller could try to write:
    for (const rec of [
      settle(h, 'not-dispatched', i.opId, { code: 'not-found' }),
      settle(h, 'refused', i.opId, { code: 'not-ready' }),
      settle(h, 'unknown', i.opId, { code: 'again' }),
      terminal(h, i.opId, randomUUID()),
    ]) refuses(() => appendCommitted(h, rec), 'api-journal-frozen', 'api-journal-fold');
    assert.ok(ctx.fileBytes().equals(before));
    closeApiJournal(h);
    const h2 = ctx.open(); // fresh open: still frozen
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-fold', 'api-journal-frozen');
    const runId = randomUUID();
    appendCommitted(h2, ack(h2, i.opId, runId));
    assert.equal(canStartNewApiMission(h2.fold), true);
  });
});

test('known pre-effect refusal/not-dispatched only from the same session; refused codes are a closed set', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    const a = intent(h);
    appendCommitted(h, a);
    refuses(() => appendCommitted(h, settle(h, 'refused', a.opId, { code: 'expired' })), 'api-journal-record-invalid');
    appendCommitted(h, settle(h, 'refused', a.opId, { code: 'admission-busy' }));
    assert.equal(canStartNewApiMission(h.fold), true);
    const b = intent(h);
    appendCommitted(h, b);
    appendCommitted(h, settle(h, 'not-dispatched', b.opId, { code: 'spawn-failed' }));
    assert.equal(canStartNewApiMission(h.fold), true);
    // A settled refused op can never be re-settled or acked.
    refuses(() => appendCommitted(h, ack(h, a.opId, randomUUID())), 'api-journal-fold');
  });
});

test('no reuse of a known mission/op UUID after terminal or refused; a Run binds one op only', () => {
  withCtx((ctx) => {
    const { h, i, runId } = ackedOp(ctx);
    appendCommitted(h, terminal(h, i.opId, runId));
    const before = ctx.fileBytes();
    refuses(() => appendCommitted(h, intent(h, { missionId: i.missionId, workflowId: i.workflowId })), 'api-journal-fold');
    refuses(() => appendCommitted(h, intent(h, { opId: i.opId })), 'api-journal-fold');
    // refused op: mission UUID likewise burned
    const r = intent(h);
    appendCommitted(h, r);
    appendCommitted(h, settle(h, 'refused', r.opId, { code: 'not-ready' }));
    refuses(() => appendCommitted(h, intent(h, { missionId: r.missionId, workflowId: r.workflowId })), 'api-journal-fold');
    // an opId may not double as a mission id either
    const x = intent(h);
    refuses(() => appendCommitted(h, { ...x, missionId: r.opId, workflowId: `agent-core-e1-${r.opId}` }), 'api-journal-fold');
    // a Run already bound to one op cannot be bound to another
    const j = intent(h);
    appendCommitted(h, j);
    refuses(() => appendCommitted(h, ack(h, j.opId, runId)), 'api-journal-fold');
    assert.ok(ctx.fileBytes().length > before.length, 'only the legitimate intent was appended');
    assert.equal(h.poisoned, false);
  });
});

// =================================================== 4. wrong tuple/UUID/ID/Run

test('wrong tuple, UUID, derived workflow id, input and role binding refuse before any write (not poisoned)', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    const bytes = ctx.fileBytes();
    const reg = ctx.regBytes();
    const m = randomUUID();
    const cases = [
      ['wrong slotId', { slotId: 'dev-2' }, 'api-journal-record-invalid'],
      ['wrong namespaceUid', { namespaceUid: DEP_UID }, 'api-journal-record-invalid'],
      ['wrong temporal id', { temporalNamespaceId: DEP_UID }, 'api-journal-record-invalid'],
      ['non-v4 missionId', { missionId: '00000000-0000-1000-8000-000000000000', workflowId: 'agent-core-e1-00000000-0000-1000-8000-000000000000' }, 'api-journal-record-invalid'],
      ['uppercase opId', { opId: randomUUID().toUpperCase() }, 'api-journal-record-invalid'],
      ['derived workflow id mismatch', { missionId: m, workflowId: `agent-core-e1-${randomUUID()}` }, 'api-journal-record-invalid'],
      ['blank input', { input: '   ' }, 'api-journal-record-invalid'],
      ['oversize input', { input: 'x'.repeat(4097) }, 'api-journal-record-invalid'],
      ['lone surrogate input', { input: 'a\ud800' }, 'api-journal-record-invalid'],
      ['extra key', { extra: 1 }, 'api-journal-record-invalid'],
      ['worker binding namespace', { workerBinding: { ...workerBinding(), temporalNamespaceId: DEP_UID } }, 'api-journal-record-invalid'],
      ['bad digest', { apiImageDigest: 'sha256:xyz' }, 'api-journal-record-invalid'],
      ['different api deployment', { apiDeploymentUid: WORKER_UID }, 'api-journal-role-binding'],
      ['different api digest', { apiImageDigest: `sha256:${'1'.repeat(64)}` }, 'api-journal-role-binding'],
      ['different worker binding', { workerBinding: { ...workerBinding(), digest: DIGEST } }, 'api-journal-role-binding'],
      ['non-contiguous n', { n: 7 }, 'api-journal-fold'],
      ['bad timestamp', { at: '2026-11-30 10:00:00' }, 'api-journal-record-invalid'],
    ];
    for (const [name, over, id] of cases) {
      refuses(() => appendCommitted(h, intent(h, over)), id);
      assert.ok(ctx.fileBytes().equals(bytes), `${name}: bytes unchanged`);
      assert.ok(ctx.regBytes().equals(reg), `${name}: registry unchanged`);
      assert.equal(h.poisoned, false, `${name}: validation failure is not uncertainty`);
    }
    // Non-active phase cannot take intents (role binding).
    const snap = readExistingRegistryV2(ctx.root);
    snap.environmentsById[SLOT].apiFoundation = { ...snap.environmentsById[SLOT].apiFoundation, phase: 'activation-pending' };
    writeRegistry(ctx.root, snap);
    closeApiJournal(h);
    const h2 = ctx.open();
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-role-binding');
  });
});

test('wrong known Run: ack on a known Run, observation of another Run, unknown op and typed shape errors all refuse', () => {
  withCtx((ctx) => {
    const { h, i, runId } = ackedOp(ctx);
    const before = ctx.fileBytes();
    refuses(() => appendCommitted(h, ack(h, i.opId, randomUUID())), 'api-journal-fold'); // never overwrite known ack
    refuses(() => appendCommitted(h, terminal(h, i.opId, randomUUID())), 'api-journal-run-mismatch');
    refuses(() => appendCommitted(h, running(h, i.opId, randomUUID())), 'api-journal-run-mismatch');
    refuses(() => appendCommitted(h, terminal(h, randomUUID(), runId)), 'api-journal-fold');
    refuses(() => appendCommitted(h, ack(h, i.opId, 'not-a-run')), 'api-journal-record-invalid');
    refuses(() => appendCommitted(h, settle(h, 'observation', i.opId, { runId, state: 'completed', outcome: { ...COMPLETED, text: 'other' } })), 'api-journal-record-invalid');
    refuses(() => appendCommitted(h, settle(h, 'mystery', i.opId, {})), 'api-journal-record-invalid');
    assert.ok(ctx.fileBytes().equals(before));
    assert.equal(h.poisoned, false);
  });
});

test('wrong known Run in the file: a replayed journal whose observation disagrees with its ack refuses at open', () => {
  withCtx((ctx) => {
    const { h, i, runId } = ackedOp(ctx);
    const rec = normalizeApiJournalRecord({ ...terminal(h, i.opId, randomUUID()), n: nextN(h) }, SCOPE);
    const bytes = Buffer.concat([ctx.fileBytes(), Buffer.from(`${JSON.stringify(rec)}\n`)]);
    closeApiJournal(h);
    writeFileSync(ctx.path, bytes); // same inode
    ctx.rebind(bytes);
    assertOpenRefusedNoRepair(ctx, ['api-journal-fold']);
    assert.notEqual(runId, rec.runId);
  });
});

// ======================================================= 5. duplicate proof

test('duplicate proof: verified already-started resolves; unresolved proof freezes; one proof per intent', () => {
  withCtx((ctx) => {
    const { h, i } = ackedOp(ctx);
    const proofId = randomUUID();
    const proof = () => settle(h, 'duplicate-proof', proofId, { originalOpId: i.opId, podUid: POD });
    appendCommitted(h, proof());
    assert.equal(apiJournalFreeze(h.fold.state).proofUnresolved, 1);
    assert.equal(canStartNewApiMission(h.fold), false);
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-fold', 'api-journal-frozen');
    refuses(() => appendCommitted(h, settle(h, 'duplicate-proof', randomUUID(), { originalOpId: i.opId, podUid: POD })), 'api-journal-fold');
    appendCommitted(h, settle(h, 'duplicate-result', proofId, { code: 'already-started' }));
    assert.equal(canStartNewApiMission(h.fold), true);
    assert.equal(h.fold.state.ops.size, 1, 'no second Run / op created by the proof');
    // second proof for the same original intent is refused forever
    refuses(() => appendCommitted(h, settle(h, 'duplicate-proof', randomUUID(), { originalOpId: i.opId, podUid: POD })), 'api-journal-fold');
    // proof must reference an acknowledged exact intent
    refuses(() => appendCommitted(h, settle(h, 'duplicate-proof', randomUUID(), { originalOpId: randomUUID(), podUid: POD })), 'api-journal-fold');
  });
});

test('duplicate proof: unexpected result freezes permanently across reopen; unresolved proof without result also freezes', () => {
  withCtx((ctx) => {
    const { h, i } = ackedOp(ctx);
    const proofId = randomUUID();
    appendCommitted(h, settle(h, 'duplicate-proof', proofId, { originalOpId: i.opId, podUid: POD }));
    appendCommitted(h, settle(h, 'duplicate-result', proofId, { code: 'started-again' })); // anything but already-started
    assert.equal(canStartNewApiMission(h.fold), false);
    closeApiJournal(h);
    const h2 = ctx.open();
    assert.equal(apiJournalFreeze(h2.fold.state).proofUnresolved, 1);
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-fold', 'api-journal-frozen');
    // the duplicate result cannot be re-written to "fix" it
    refuses(() => appendCommitted(h2, settle(h2, 'duplicate-result', proofId, { code: 'already-started' })), 'api-journal-fold');
    assert.equal(canStartNewApiMission(h2.fold), false);
  });
  withCtx((ctx) => {
    const { h, i } = ackedOp(ctx);
    appendCommitted(h, settle(h, 'duplicate-proof', randomUUID(), { originalOpId: i.opId, podUid: POD }));
    closeApiJournal(h);
    assert.equal(canStartNewApiMission(ctx.open().fold), false);
  });
});

// ================================================= 6. malformed bytes (strict read)

test('malformed journal bytes (checkpoint rebound to the bad bytes) are refused by strict validation, not just continuity', () => {
  const goodIntent = (h) => normalizeApiJournalRecord({ ...intent(h), n: 1 }, SCOPE);
  const cases = {
    truncatedNoLf: [(b, line) => Buffer.concat([b, line.subarray(0, line.length - 1)]), 'api-journal-partial'],
    truncatedMidRecord: [(b, line) => Buffer.concat([b, line.subarray(0, 20), Buffer.from('\n')]), 'api-journal-record'],
    duplicateKey: [(b) => Buffer.concat([b, Buffer.from('{"v":1,"n":1,"type":"ack","type":"ack"}\n')]), 'api-journal-record'],
    extraKey: [(b, line) => Buffer.concat([b, Buffer.from(`${line.toString().trim().slice(0, -1)},"extra":1}\n`)]), 'api-journal-fold'],
    missingKey: [(b, line) => Buffer.concat([b, Buffer.from(`${JSON.stringify((({ podUid, ...r }) => r)(JSON.parse(line.toString())))}\n`)]), 'api-journal-fold'],
    wrongN: [(b, line) => Buffer.concat([b, Buffer.from(line.toString().replace('"n":1', '"n":5'))]), 'api-journal-record'],
    wrongV: [(b, line) => Buffer.concat([b, Buffer.from(line.toString().replace('"v":1', '"v":2'))]), 'api-journal-record'],
    blankLine: [(b) => Buffer.concat([b, Buffer.from('\n')]), 'api-journal-record'],
    nonJson: [(b) => Buffer.concat([b, Buffer.from('garbage\n')]), 'api-journal-record'],
    arrayRecord: [(b) => Buffer.concat([b, Buffer.from('[]\n')]), 'api-journal-record'],
    headerTypeAgain: [(b) => Buffer.concat([b, Buffer.from('{"v":1,"n":1,"type":"header"}\n')]), 'api-journal-record'],
    invalidUtf8: [(b) => Buffer.concat([b, Buffer.from([0x7b, 0xff, 0x7d, 0x0a])]), 'api-journal-utf8'],
    bom: [(b) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), b]), 'api-journal-bom'],
    headerReordered: [(b) => Buffer.from(b.toString().replace('"slotId":"dev-1","namespaceUid"', '"namespaceUid"').replace(/^(.*?)"temporalNamespaceId"/, '$1"slotId":"dev-1","temporalNamespaceId"')), 'api-journal-header'],
  };
  for (const [name, [mutate, id]] of Object.entries(cases)) {
    withCtx((ctx) => {
      const h = ctx.open();
      const line = Buffer.from(`${JSON.stringify(goodIntent(h))}\n`);
      closeApiJournal(h);
      const bytes = mutate(ctx.fileBytes(), line);
      writeFileSync(ctx.path, bytes);
      ctx.rebind(bytes);
      let opened = false;
      try { ctx.open(); opened = true; } catch (e) { assert.equal(idOf(e), id, `${name}: ${e?.message}`); }
      assert.equal(opened, false, `${name}: must refuse`);
      assert.ok(ctx.fileBytes().equals(bytes), `${name}: no repair`);
    });
  }
});

// ===================================================== 7. file custody refusals

test('bad permissions, wrong mode, symlink, hardlink, nonregular, wrong owner and bad directory refuse; nothing is repaired', () => {
  withCtx((ctx) => {
    chmodSync(ctx.path, 0o644);
    assertOpenRefusedNoRepair(ctx, ['api-journal-mode']);
    assert.equal(statSync(ctx.path).mode & 0o777, 0o644, 'mode not silently fixed');
    chmodSync(ctx.path, 0o640);
    assertOpenRefusedNoRepair(ctx, ['api-journal-mode']);
    chmodSync(ctx.path, 0o600);
    assert.ok(ctx.open()); // valid again: proves the refusal released its claim
    closeApiJournal(ctx.handles.pop());
  });
  withCtx((ctx) => {
    const target = join(ctx.base, 'target.jsonl');
    copyFileSync(ctx.path, target);
    chmodSync(target, 0o600);
    unlinkSync(ctx.path);
    symlinkSync(target, ctx.path);
    refuses(() => ctx.open(), 'api-journal-open', 'api-journal-nonregular', 'api-journal-replaced');
    assert.ok(lstatSync(ctx.path).isSymbolicLink(), 'symlink left in place');
  });
  withCtx((ctx) => {
    const alias = join(ctx.base, 'alias.jsonl');
    linkSync(ctx.path, alias);
    assertOpenRefusedNoRepair(ctx, ['api-journal-hardlink']);
    assert.ok(existsSync(alias));
  });
  withCtx((ctx) => {
    unlinkSync(ctx.path);
    mkdirSync(ctx.path);
    refuses(() => ctx.open(), 'api-journal-open', 'api-journal-nonregular', 'api-journal-replaced');
  });
  withCtx((ctx) => {
    const dir = join(ctx.path, '..');
    chmodSync(dir, 0o755);
    refuses(() => ctx.open(), 'api-journal-directory');
    chmodSync(dir, 0o700);
  });
  withCtx((ctx) => {
    // wrong owner: injected fstat reports a different uid (cannot chown without root)
    const fs = fsWith({
      fstatSync: (fd, o) => {
        const s = realFs.fstatSync(fd, o);
        return typeof s.uid === 'bigint' ? Object.create(s, { uid: { value: s.uid + 1n } }) : s;
      },
    });
    if (typeof process.getuid === 'function') {
      refuses(() => ctx.open({ fs }), 'api-journal-owner');
    }
  });
});

test('wrong inode: registry checkpoint with a different inode/device/hash/length/count refuses (no adoption)', () => {
  const mutations = {
    inode: (cp) => ({ ...cp, inode: String(BigInt(cp.inode) + 1n) }),
    device: (cp) => ({ ...cp, device: String(BigInt(cp.device) + 1n) }),
    sha: (cp) => ({ ...cp, sha256: '0'.repeat(64) }),
    bytes: (cp) => ({ ...cp, bytes: cp.bytes + 1 }),
    records: (cp) => ({ ...cp, records: cp.records + 1, bytes: cp.bytes }),
  };
  for (const [name, mutate] of Object.entries(mutations)) {
    withCtx((ctx) => {
      const snap = readExistingRegistryV2(ctx.root);
      const rec = snap.environmentsById[SLOT].apiFoundation;
      rec.journal = mutate(rec.journal);
      writeRegistry(ctx.root, snap);
      assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
      assert.ok(name);
    });
  }
});

test('size and record bounds: >8 MiB, >2048 records, >64 KiB record refuse at strict read; no repair', () => {
  withCtx((ctx) => {
    const header = ctx.fileBytes();
    writeFileSync(ctx.path, Buffer.concat([header, Buffer.alloc(API_JOURNAL_MAX_BYTES, 0x20)]));
    assertOpenRefusedNoRepair(ctx, ['api-journal-too-large']);
  });
  withCtx((ctx) => {
    const header = ctx.fileBytes();
    const lines = [];
    for (let n = 1; n <= API_JOURNAL_MAX_RECORDS; n += 1) lines.push(`{"v":1,"n":${n},"type":"x"}`);
    writeFileSync(ctx.path, Buffer.concat([header, Buffer.from(`${lines.join('\n')}\n`)]));
    assertOpenRefusedNoRepair(ctx, ['api-journal-records']);
  });
  withCtx((ctx) => {
    const header = ctx.fileBytes();
    const big = `{"v":1,"n":1,"type":"x","pad":"${'p'.repeat(API_JOURNAL_MAX_RECORD_BYTES)}"}\n`;
    writeFileSync(ctx.path, Buffer.concat([header, Buffer.from(big)]));
    assertOpenRefusedNoRepair(ctx, ['api-journal-record-size']);
  });
  withCtx((ctx) => {
    // Exactly at the record bound is not a size refusal (it fails later, typed validation).
    const header = ctx.fileBytes();
    const pad = API_JOURNAL_MAX_RECORD_BYTES - 1 - '{"v":1,"n":1,"type":"x","pad":""}'.length;
    const line = `{"v":1,"n":1,"type":"x","pad":"${'p'.repeat(pad)}"}\n`;
    assert.equal(Buffer.byteLength(line), API_JOURNAL_MAX_RECORD_BYTES);
    const bytes = Buffer.concat([header, Buffer.from(line)]);
    writeFileSync(ctx.path, bytes);
    ctx.rebind(bytes);
    assertOpenRefusedNoRepair(ctx, ['api-journal-fold']);
  });
});

// ================================================ 8. write / fsync / CAS faults

test('write failure: handle poisoned, byte prefix intact, registry unchanged, no dispatch, no retry', () => {
  withCtx((ctx) => {
    const fs = fsWith({ writeSync: () => { throw new Error('injected EIO'); } });
    const h = ctx.open({ fs });
    const bytes = ctx.fileBytes();
    const reg = ctx.regBytes();
    const dispatched = [];
    refuses(() => commitThenDispatch(h, intent(h), () => dispatched.push('x')), 'api-journal-append-uncertain');
    assert.deepEqual(dispatched, []);
    assert.equal(h.poisoned, true);
    assert.ok(ctx.fileBytes().equals(bytes));
    assert.ok(ctx.regBytes().equals(reg));
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-poisoned');
    refuses(() => revalidateApiJournal(h), 'api-journal-poisoned');
    closeApiJournal(h);
    assert.ok(ctx.open(), 'journal still opens: nothing was written');
  });
});

test('partial write then failure leaves an extra suffix: prefix intact, next invocation refuses, nothing is repaired', () => {
  withCtx((ctx) => {
    const fs = fsWith({
      writeSync: (fd, buf, off, len) => {
        realFs.writeSync(fd, buf, off, Math.floor(len / 2));
        throw new Error('injected ENOSPC after partial write');
      },
    });
    const h = ctx.open({ fs });
    const prefix = ctx.fileBytes();
    const reg = ctx.regBytes();
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-append-uncertain');
    assert.equal(h.poisoned, true);
    const after = ctx.fileBytes();
    assert.ok(after.length > prefix.length && after.subarray(0, prefix.length).equals(prefix), 'committed prefix intact');
    assert.ok(ctx.regBytes().equals(reg), 'checkpoint never advanced');
    closeApiJournal(h);
    assertOpenRefusedNoRepair(ctx, ['api-journal-partial', 'api-journal-continuity']);
  });
});

test('zero-progress write is uncertainty, not a retry loop', () => {
  withCtx((ctx) => {
    const fs = fsWith({ writeSync: () => 0 });
    const h = ctx.open({ fs });
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-append-uncertain');
    assert.equal(h.poisoned, true);
  });
});

test('fsync failure: poisoned, no dispatch, full line may be present unfsynced, fresh open refuses the extra suffix', () => {
  withCtx((ctx) => {
    const fs = fsWith({ fsyncSync: () => { throw new Error('injected EIO fsync'); } });
    const h = ctx.open({ fs });
    const prefix = ctx.fileBytes();
    const reg = ctx.regBytes();
    const dispatched = [];
    refuses(() => commitThenDispatch(h, intent(h), () => dispatched.push('x')), 'api-journal-append-uncertain');
    assert.deepEqual(dispatched, []);
    assert.equal(h.poisoned, true);
    assert.ok(ctx.fileBytes().subarray(0, prefix.length).equals(prefix));
    assert.ok(ctx.regBytes().equals(reg));
    closeApiJournal(h);
    assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
  });
});

test('CAS/registry publication failure after a good append: poisoned, no credit/dispatch, extra suffix refuses on fresh open', () => {
  withCtx((ctx) => {
    const fs = fsWith({
      fsyncSync: (fd) => {
        realFs.fsyncSync(fd);
        mkdirSync(regTmp(ctx.root)); // real fault: the registry temp path is a directory
      },
    });
    const h = ctx.open({ fs });
    const prefix = ctx.fileBytes();
    const reg = ctx.regBytes();
    const dispatched = [];
    refuses(() => commitThenDispatch(h, intent(h), () => dispatched.push('x')), 'api-journal-append-uncertain');
    assert.deepEqual(dispatched, []);
    assert.equal(h.poisoned, true);
    assert.ok(ctx.regBytes().equals(reg), 'registry bytes unchanged by the failed CAS');
    assert.deepEqual(ctx.api().journal.records, 1);
    const suffixed = ctx.fileBytes();
    assert.ok(suffixed.length > prefix.length && suffixed.subarray(0, prefix.length).equals(prefix));
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-poisoned');
    closeApiJournal(h);
    rmSync(regTmp(ctx.root), { recursive: true, force: true });
    // JOURNAL-CUSTODY: well-formed extra suffix is still a refusal; no repair/truncate/adopt
    assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
    refuses(() => verifyApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock }), 'api-journal-continuity');
  });
});

test('crash after journal fsync before CAS (disk ahead of checkpoint): fresh process refuses, never repairs, never dispatches', () => {
  withCtx((ctx) => {
    const fs = fsWith({
      fsyncSync: (fd) => {
        realFs.fsyncSync(fd);
        throw new Error('simulated crash between fsync and registry CAS');
      },
    });
    const h = ctx.open({ fs });
    const i = intent(h);
    refuses(() => appendCommitted(h, i), 'api-journal-append-uncertain');
    closeApiJournal(h);
    const onDisk = ctx.fileBytes();
    assert.ok(onDisk.toString().includes(i.opId), 'the intent line really is on disk, ahead of the checkpoint');
    assert.equal(ctx.api().journal.records, 1);
    // A genuinely separate process (new Node) sees the same refusal.
    ctx.releaseLock();
    const script = `
      import { acquireSlotOperationLock } from ${JSON.stringify(new URL('../src/domain/dev-worktree-registry.mjs', import.meta.url).href)};
      import { openApiJournal } from ${JSON.stringify(new URL('../src/application/dev-api-foundation-journal.mjs', import.meta.url).href)};
      const lock = acquireSlotOperationLock({ registryRoot: process.argv[1], slotId: 'dev-1', tryOnly: true });
      try { openApiJournal({ registryRoot: process.argv[1], slotId: 'dev-1', slotLock: lock }); console.log('OPENED'); }
      catch (e) { console.log('REFUSED:' + e.id); }
      finally { lock.release(); }
    `;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script, ctx.root], { cwd: process.cwd(), encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr || String(out.error ?? 'child did not exit cleanly'));
    assert.equal(out.stdout.trim(), 'REFUSED:api-journal-continuity', out.stderr);
    ctx.acquire();
    assert.ok(ctx.fileBytes().equals(onDisk), 'no repair');
  });
});

test('refused capacity admission leaves prior registry bytes unchanged (see reserved-space matrix) and checkpoint advance refuses stale/forged checkpoints', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    appendCommitted(h, intent(h));
    // an out-of-band registry checkpoint rewrite (arbitrary reset) is refused by CAS semantics
    const record = ctx.api();
    const snap = readExistingRegistryV2(ctx.root);
    snap.environmentsById[SLOT].apiFoundation = { ...record, journal: { ...record.journal, records: 1, bytes: 10 } };
    writeRegistry(ctx.root, snap);
    refuses(() => revalidateApiJournal(h), 'api-journal-continuity');
    assert.equal(h.poisoned, true);
  });
});

// ================================================ 9. JOURNAL-CUSTODY section 3 matrix

for (const [label, build] of [
  ['after ack', (ctx) => ackedOp(ctx)],
  ['after unknown', (ctx) => {
    const r = intentOnly(ctx);
    appendCommitted(r.h, settle(r.h, 'unknown', r.i.opId, { code: 'response-lost' }));
    return r;
  }],
]) {
  test(`matrix: valid empty and matching-looking header replacement ${label} refuses; committed lane never recreated`, () => {
    withCtx((ctx) => {
      const { h } = build(ctx);
      closeApiJournal(h);
      const reg = ctx.regBytes();
      const original = ctx.fileBytes();
      // (a) valid empty replacement (new inode)
      unlinkSync(ctx.path);
      writeFileSync(ctx.path, Buffer.alloc(0), { mode: 0o600 });
      assertOpenRefusedNoRepair(ctx, ['api-journal-empty']);
      // (b) new inode with a matching-looking, valid header-only journal
      unlinkSync(ctx.path);
      writeFileSync(ctx.path, encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT }), { mode: 0o600 });
      assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
      // (c) missing file entirely: never recreated
      unlinkSync(ctx.path);
      refuses(() => ctx.open(), 'api-journal-open');
      assert.equal(existsSync(ctx.path), false, 'not recreated by open');
      refuses(() => initializeFreshApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID }), 'api-journal-initialize-forbidden');
      assert.equal(existsSync(ctx.path), false);
      assert.ok(ctx.regBytes().equals(reg));
      assert.ok(original.length > 0);
    });
  });
}

test('matrix: same-inode truncation to an earlier valid prefix refuses at every earlier record boundary', () => {
  withCtx((ctx) => {
    const { h, i, runId } = ackedOp(ctx);
    appendCommitted(h, terminal(h, i.opId, runId));
    closeApiJournal(h);
    const full = ctx.fileBytes();
    const ends = [];
    for (let k = 0; k < full.length; k += 1) if (full[k] === 0x0a) ends.push(k + 1);
    assert.equal(ends.length, 4);
    for (const end of ends.slice(0, -1).reverse()) { // descending: truncate only ever shrinks
      const inodeBefore = statSync(ctx.path, { bigint: true }).ino;
      truncateSync(ctx.path, end);
      assert.equal(statSync(ctx.path, { bigint: true }).ino, inodeBefore, 'same inode');
      assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
      assert.equal(ctx.fileBytes().length, end, 'left truncated, not re-extended');
    }
  });
});

test('matrix: replacement inode with copied complete bytes refuses (identity is part of the checkpoint)', () => {
  withCtx((ctx) => {
    const { h } = ackedOp(ctx);
    closeApiJournal(h);
    const bytes = ctx.fileBytes();
    const oldInode = statSync(ctx.path, { bigint: true }).ino;
    const copy = join(ctx.base, 'copy.jsonl');
    writeFileSync(copy, bytes, { mode: 0o600 });
    renameSync(copy, ctx.path);
    const newInode = statSync(ctx.path, { bigint: true }).ino;
    assert.notEqual(newInode, oldInode);
    assert.ok(ctx.fileBytes().equals(bytes), 'bytes are byte-identical');
    assertOpenRefusedNoRepair(ctx, ['api-journal-continuity']);
  });
});

test('matrix: header conflict (different createAttemptId / namespace / slot) refuses on a fresh process; no adoption', () => {
  withCtx((ctx) => {
    const { h } = ackedOp(ctx);
    closeApiJournal(h);
    const bytes = ctx.fileBytes();
    const oldHeader = encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT });
    const alt = {
      attempt: encodeApiJournalHeader({ ...SCOPE, createAttemptId: '66666666-6666-4666-8666-666666666666' }),
      namespace: encodeApiJournalHeader({ ...SCOPE, namespaceUid: DEP_UID, createAttemptId: ATTEMPT }),
      slot: encodeApiJournalHeader({ ...SCOPE, slotId: 'dev-2', createAttemptId: ATTEMPT }),
    };
    for (const [name, header] of Object.entries(alt)) {
      const tampered = Buffer.concat([header, bytes.subarray(oldHeader.length)]);
      writeFileSync(ctx.path, tampered); // same inode, conflicting header
      assertOpenRefusedNoRepair(ctx, ['api-journal-header']);
      // fresh process
      ctx.releaseLock();
      const script = `
        import { acquireSlotOperationLock } from ${JSON.stringify(new URL('../src/domain/dev-worktree-registry.mjs', import.meta.url).href)};
        import { verifyApiJournal } from ${JSON.stringify(new URL('../src/application/dev-api-foundation-journal.mjs', import.meta.url).href)};
        const lock = acquireSlotOperationLock({ registryRoot: process.argv[1], slotId: 'dev-1', tryOnly: true });
        try { verifyApiJournal({ registryRoot: process.argv[1], slotId: 'dev-1', slotLock: lock }); console.log('OPENED'); }
        catch (e) { console.log('REFUSED:' + e.id); }
        finally { lock.release(); }
      `;
      const out = spawnSync(process.execPath, ['--input-type=module', '-e', script, ctx.root], { cwd: process.cwd(), encoding: 'utf8' });
      assert.equal(out.status, 0, out.stderr || String(out.error ?? 'child did not exit cleanly'));
      assert.equal(out.stdout.trim(), 'REFUSED:api-journal-header', `${name}: ${out.stderr}`);
      ctx.acquire();
      assert.ok(ctx.fileBytes().equals(tampered), `${name}: not repaired`);
    }
  });
});

/** Build a journal of `cycles` settled terminal ops + one unsettled intent, directly on disk, rebound. */
function buildNearFull(ctx, cycles) {
  const lines = [];
  let n = 1;
  const mk = (type, opId, extra) => ({ v: 1, type, opId, at: AT, ...extra });
  const mission = () => {
    const missionId = randomUUID();
    return { missionId, workflowId: `agent-core-e1-${missionId}` };
  };
  const base = (opId) => ({ v: 1, type: 'intent', opId, ...mission(), input: 'x', slotId: SLOT, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, apiDeploymentUid: DEP_UID, apiImageDigest: DIGEST, workerBinding: workerBinding(), podUid: POD, at: AT });
  const ops = [];
  const add = (rec) => { lines.push(JSON.stringify(normalizeApiJournalRecord({ ...rec, n }, SCOPE))); n += 1; };
  for (let c = 0; c < cycles; c += 1) {
    const opId = randomUUID();
    const runId = randomUUID();
    add(base(opId));
    add(mk('ack', opId, { runId }));
    add(mk('observation', opId, { runId, state: 'completed', outcome: COMPLETED }));
    ops.push(opId);
  }
  const lastOp = randomUUID();
  add(base(lastOp));
  const header = ctx.fileBytes().subarray(0, encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT }).length);
  const bytes = Buffer.concat([header, Buffer.from(`${lines.join('\n')}\n`)]);
  writeFileSync(ctx.path, bytes); // same inode
  ctx.rebind(bytes);
  return { lastOp, records: n };
}

test('matrix: reserved-space reconciliation after full admission; settlements never refused for capacity, new admission is', () => {
  withCtx((ctx) => {
    // 1 header + 3*681 settled + 1 unsettled intent = 2045 records; reservation 3 -> exactly 2048.
    const { lastOp, records } = buildNearFull(ctx, 681);
    assert.equal(records, 2045);
    const h = ctx.open();
    assert.equal(h.checkpoint.records, 2045);
    assert.equal(apiJournalFreeze(h.fold.state).unsettled, 1);
    const bytes = ctx.fileBytes();
    const reg = ctx.regBytes();
    // new admission cannot fit while the reservation is outstanding (and is frozen anyway)
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-frozen', 'api-journal-capacity');
    // reserved settlements: unknown, recovered ack, terminal all fit into the reserved room
    appendCommitted(h, settle(h, 'unknown', lastOp, { code: 'response-lost' }));
    closeApiJournal(h);
    const h2 = ctx.open();
    const runId = randomUUID();
    appendCommitted(h2, ack(h2, lastOp, runId));
    appendCommitted(h2, terminal(h2, lastOp, runId));
    assert.equal(h2.checkpoint.records, 2048);
    assert.ok(h2.checkpoint.records <= API_JOURNAL_MAX_RECORDS);
    // nothing outstanding now, yet a new normal intent is refused for capacity: registry/file unchanged
    const fileBefore = ctx.fileBytes();
    const regBefore = ctx.regBytes();
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-capacity');
    assert.ok(ctx.fileBytes().equals(fileBefore));
    assert.ok(ctx.regBytes().equals(regBefore), 'refused capacity CAS leaves prior registry bytes unchanged');
    assert.equal(h2.poisoned, false);
    // repeated identical terminal reads still consume nothing and succeed
    assert.equal(appendCommitted(h2, terminal(h2, lastOp, runId)).appended, false);
    assert.ok(bytes.length > 0 && reg.length > 0);
  });
});

test('matrix: a new intent that would eat reserved settlement room is refused; running reads and burst bounds', () => {
  withCtx((ctx) => {
    // 1 + 3*680 settled = 2041; a new intent needs 2042 + reservation 3 = 2045 fits; reserveIntents 5 needs +16 more: 2042 + 3 + 16 = 2061 > 2048.
    buildNearFull(ctx, 680); // leaves an unsettled intent: settle it by unknown->ack->terminal first
    const h = ctx.open();
    const op = [...h.fold.state.ops.keys()].at(-1);
    const run = randomUUID();
    appendCommitted(h, ack(h, op, run)); // 2043 records
    appendCommitted(h, terminal(h, op, run)); // 2044
    refuses(() => appendCommitted(h, intent(h), { reserveIntents: 5 }), 'api-journal-capacity');
    refuses(() => appendCommitted(h, intent(h), { reserveIntents: 6 }), 'api-journal-burst');
    refuses(() => appendCommitted(h, intent(h), { reserveIntents: 0 }), 'api-journal-burst');
    assert.equal(h.poisoned, false);
    appendCommitted(h, intent(h)); // single intent still fits
  });
});

test('burst: five intents reserved up front share one freeze exemption; a sixth or an unrelated session is refused', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    const ids = [];
    for (let k = 0; k < 5; k += 1) {
      const i = intent(h);
      appendCommitted(h, i, k === 0 ? { reserveIntents: 5 } : {});
      ids.push(i.opId);
    }
    refuses(() => appendCommitted(h, intent(h)), 'api-journal-frozen');
    assert.equal(apiJournalFreeze(h.fold.state).unsettled, 5);
    closeApiJournal(h);
    const h2 = ctx.open(); // other session: all five unresolved, frozen
    refuses(() => appendCommitted(h2, intent(h2)), 'api-journal-frozen');
    for (const id of ids) appendCommitted(h2, ack(h2, id, randomUUID()));
    assert.equal(canStartNewApiMission(h2.fold), true);
  });
});

// ============================================================ 10. busy / handles

test('busy: a second open of the same journal fails until the first is closed; slot lock is exclusive; failed opens do not leak claims', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    refuses(() => ctx.open(), 'api-journal-busy');
    refuses(() => ctx.open({ readOnly: true }), 'api-journal-busy');
    refuses(() => verifyApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock }), 'api-journal-busy');
    assert.throws(() => acquireSlotOperationLock({ registryRoot: ctx.root, slotId: SLOT, tryOnly: true }));
    closeApiJournal(h);
    closeApiJournal(h); // idempotent
    const h2 = ctx.open();
    assert.deepEqual(h2.checkpoint, h.checkpoint);
    closeApiJournal(h2);
    refuses(() => appendCommitted(h2, intent(h)), 'api-journal-closed');
  });
});

test('read-only handles and read-only observations never write; verify requires exact bound checkpoint even without missions', () => {
  withCtx((ctx) => {
    const bytes = ctx.fileBytes();
    const reg = ctx.regBytes();
    const ro = ctx.open({ readOnly: true });
    refuses(() => appendCommitted(ro, intent(ro)), 'api-journal-readonly');
    closeApiJournal(ro);
    verifyApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock });
    assert.ok(ctx.fileBytes().equals(bytes));
    assert.ok(ctx.regBytes().equals(reg));
    // extra suffix on an otherwise mission-free journal still refuses verification
    writeFileSync(ctx.path, Buffer.concat([bytes, Buffer.from('{"v":1,"n":1,"type":"x"}\n')]));
    refuses(() => verifyApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock }), 'api-journal-record', 'api-journal-fold', 'api-journal-continuity');
  });
});

test('revalidate poisons on replacement mid-session: before dispatch the handle refuses and appends stop', () => {
  withCtx((ctx) => {
    const h = ctx.open();
    const i = intent(h);
    appendCommitted(h, i);
    const bytes = ctx.fileBytes();
    const copy = join(ctx.base, 'swap.jsonl');
    writeFileSync(copy, bytes, { mode: 0o600 });
    renameSync(copy, ctx.path); // path now names a different inode; the fd is stale
    refuses(() => revalidateApiJournal(h), 'api-journal-replaced', 'api-journal-hardlink');
    assert.equal(h.poisoned, true);
    const dispatched = [];
    refuses(() => commitThenDispatch(h, ack(h, i.opId, randomUUID()), () => dispatched.push('x')), 'api-journal-poisoned');
    assert.deepEqual(dispatched, []);
  });
});

test('no destructive repair anywhere: the module never unlinks/truncates/renames the journal it validates', () => {
  withCtx((ctx) => {
    const calls = [];
    const spy = (name) => (...a) => { calls.push(name); return realFs[name](...a); };
    const fs = fsWith({
      unlinkSync: spy('unlinkSync'), truncateSync: spy('truncateSync'), ftruncateSync: spy('ftruncateSync'),
      renameSync: spy('renameSync'), rmSync: spy('rmSync'), writeFileSync: spy('writeFileSync'), copyFileSync: spy('copyFileSync'),
    });
    const h = ctx.open({ fs });
    const { i, runId } = (() => {
      const i = intent(h);
      appendCommitted(h, i);
      const runId = randomUUID();
      appendCommitted(h, ack(h, i.opId, runId));
      return { i, runId };
    })();
    appendCommitted(h, terminal(h, i.opId, runId));
    closeApiJournal(h);
    truncateSync(ctx.path, ctx.fileBytes().length - 5);
    refuses(() => ctx.open({ fs }), 'api-journal-partial', 'api-journal-continuity');
    refuses(() => initializeFreshApiJournal({ registryRoot: ctx.root, slotId: SLOT, slotLock: ctx.lock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, fs }), 'api-journal-initialize-forbidden');
    assert.deepEqual(calls, []);
    void openSync; void closeSync; void fsConstants;
  });
});

test.todo('record lines with JSON-insignificant whitespace (e.g. CRLF line end, leading/trailing spaces) are accepted by the strict reader: parseApiJournalBytes only requires parseStrictJson validity, not canonical emitted bytes. Evidence: a rebound journal whose record 1 ends with CR LF opens successfully. Bytes are still checkpoint-bound, so this is a strictness gap not a continuity gap; src NOT edited (planner decision).');
