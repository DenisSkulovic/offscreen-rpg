import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type {
  AdmissionEvidence,
  OperationIntent,
  Result,
  TrustedAuthority,
  WireBinding,
} from '../../../src/contracts.js';
import { createAdmissionPort, type OpenOperationReceipt } from '../../../src/execution/admission.js';
import { createLegacyFactVerifier } from '../../../src/history/legacy-cutover.js';
import {
  ACCOUNT_ID,
  BASE_NATIVE,
  DB_NOW_MS,
  GRANT_ID,
  NAMESPACE_ID,
  OPERATION_ID,
  OWNER_ID,
  PURPOSE,
  ROUTE_ID,
  RUN_ID,
  STORY_ID,
  buildScopeAuthorityRows,
  createSettlementTx,
  custodyStore,
  dispatchAuthorizeStore,
  dispatchTrustedAuthority,
  legacyHistoricalWitness,
  snapshotsForAccount,
  type SettlementStore,
} from '../../fixtures/settlement-harness.js';
import { E1_SOURCE_DIGEST } from '../../../src/authority/authority.js';
import {
  openEnvelopeIdentityHolds,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  zeroMetricVectorBigint,
} from '../../../src/accounting/accounting.js';

type AttemptRow = Readonly<{
  ordinal: number;
  phase: 'tool' | 'terminal';
  state: string;
  outcome?: string | null;
  result?: unknown;
}>;

type OperationState = 'open' | 'held' | 'uncertain' | 'closed';

// Algorithm-shape receipt mirrored from attempts.ts §3; not SQL proof.
function algorithmSelectFreshPhase(
  recipeId: 'direct.v1' | 'read-then-result.v1',
  attempts: readonly AttemptRow[],
): { kind: 'ok'; ordinal: number; phase: 'tool' | 'terminal' } | { kind: 'refused'; code: string } {
  const ordered = [...attempts].sort((left, right) => left.ordinal - right.ordinal);
  if (recipeId === 'direct.v1') {
    if (ordered.length > 0) {
      return { kind: 'refused', code: 'conflict' };
    }
    return { kind: 'ok', ordinal: 1, phase: 'terminal' };
  }
  const first = ordered.find((attempt) => attempt.ordinal === 1);
  if (first === undefined) {
    return { kind: 'ok', ordinal: 1, phase: 'tool' };
  }
  if (
    first.state !== 'settled' ||
    first.outcome !== 'delivered' ||
    first.phase !== 'tool'
  ) {
    return { kind: 'refused', code: 'invalid-state' };
  }
  if (ordered.some((attempt) => attempt.ordinal === 2)) {
    return { kind: 'refused', code: 'conflict' };
  }
  return { kind: 'ok', ordinal: 2, phase: 'terminal' };
}

// Algorithm-shape receipt mirrored from terminalOutcomeFromAttempt; not SQL proof.
function algorithmWireReplay(
  stored: WireBinding,
  incoming: WireBinding,
): { kind: 'ok' } | { kind: 'refused'; code: string } {
  if (
    stored.wireHash !== incoming.wireHash ||
    stored.wireBytes !== incoming.wireBytes ||
    stored.phase !== incoming.phase ||
    stored.routeHash !== incoming.routeHash
  ) {
    return { kind: 'refused', code: 'receipt-conflict' };
  }
  return { kind: 'ok' };
}

// Algorithm-shape receipt for resolve/reserve state gates from §3; not SQL proof.
function algorithmFreshInvocationAllowed(
  operationState: OperationState,
  forReserve: boolean,
): boolean {
  if (operationState === 'uncertain' || operationState === 'closed') {
    return false;
  }
  if (forReserve) {
    return operationState === 'open';
  }
  return operationState === 'open' || operationState === 'held';
}

const FAKE_OPEN_RECEIPT = Object.freeze({
  operationId: '00000000-0000-4000-8000-000000000001',
  revision: 1,
  planHash: 'aa'.repeat(32),
  authorityVectorHash: 'bb'.repeat(32),
  sourceDigest: E1_SOURCE_DIGEST,
  deadlineMs: Date.parse('2026-01-15T12:02:30.000Z'),
  dbNowMs: Date.parse('2026-01-15T12:00:00.000Z'),
});

test('fake open receipt documents immutable open shape only; not SQL proof', () => {
  assert.equal(FAKE_OPEN_RECEIPT.sourceDigest, E1_SOURCE_DIGEST);
  assert.ok(FAKE_OPEN_RECEIPT.deadlineMs > FAKE_OPEN_RECEIPT.dbNowMs);
  assert.match(FAKE_OPEN_RECEIPT.planHash, /^[0-9a-f]{64}$/);
});

test('same phase and wire hash is accepted; changed wire is refused', () => {
  const stored: WireBinding = {
    wireHash: 'cc'.repeat(32),
    wireBytes: 128,
    phase: 'terminal',
    routeHash: 'dd'.repeat(32),
  };
  const same: WireBinding = { ...stored };
  assert.equal(algorithmWireReplay(stored, same).kind, 'ok');
  const changedHash: WireBinding = {
    ...stored,
    wireHash: 'ee'.repeat(32),
  };
  const mismatch = algorithmWireReplay(stored, changedHash);
  assert.equal(mismatch.kind, 'refused');
  if (mismatch.kind === 'refused') {
    assert.equal(mismatch.code, 'receipt-conflict');
  }
});

test('duplicate phase selection refuses a second terminal ordinal on direct recipe', () => {
  const fresh = algorithmSelectFreshPhase('direct.v1', []);
  assert.deepEqual(fresh, { kind: 'ok', ordinal: 1, phase: 'terminal' });
  const again = algorithmSelectFreshPhase('direct.v1', [
    { ordinal: 1, phase: 'terminal', state: 'settled', outcome: 'delivered' },
  ]);
  assert.equal(again.kind, 'refused');
  if (again.kind === 'refused') {
    assert.equal(again.code, 'conflict');
  }
});

test('held or uncertain operation state does not admit a fresh reserve invocation', () => {
  assert.equal(algorithmFreshInvocationAllowed('held', true), false);
  assert.equal(algorithmFreshInvocationAllowed('uncertain', true), false);
  assert.equal(algorithmFreshInvocationAllowed('uncertain', false), false);
  assert.equal(algorithmFreshInvocationAllowed('open', true), true);
});

test('second reserve does not replenish envelope identity', () => {
  let state = openOperationEnvelope({
    requests: '2',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '10000',
    background_jobs: '0',
  });
  const child = {
    ...zeroMetricVectorBigint(),
    requests: 1n,
    microusd: 500n,
  };
  state = reserveChildFromUnallocated(state, child);
  state = reserveChildFromUnallocated(state, child);
  assert.ok(openEnvelopeIdentityHolds(state.partition));
  assert.equal(state.partition.envelope.microusd, 10_000n);
});

test('consumeReserveHandleOnce refuses a foreign handle shape', () => {
  const consume = (handle: unknown, registered: WeakSet<object>) => {
    if (typeof handle !== 'object' || handle === null || !registered.has(handle)) {
      return { kind: 'refused' as const, code: 'invalid-binding' };
    }
    registered.delete(handle);
    return { kind: 'ok' as const, value: handle };
  };
  const registered = new WeakSet<object>();
  const foreign = { kind: 'reserved' };
  assert.equal(consume(foreign, registered).kind, 'refused');
});

test('consumeReserveHandleOnce succeeds once and refuses a second consume', () => {
  // Algorithm-shape receipt mirroring createAttemptsPort WeakSet custody; not SQL proof.
  class LiveHandle {
    readonly reservation = { operationId: FAKE_OPEN_RECEIPT.operationId };
  }
  const registered = new WeakSet<LiveHandle>();
  const handle = new LiveHandle();
  registered.add(handle);
  const consume = (target: LiveHandle) => {
    if (!registered.has(target)) {
      return { kind: 'refused' as const, code: 'invalid-binding' };
    }
    registered.delete(target);
    return { kind: 'ok' as const, value: target.reservation };
  };
  assert.equal(consume(handle).kind, 'ok');
  const again = consume(handle);
  assert.equal(again.kind, 'refused');
  assert.equal(again.code, 'invalid-binding');
});

test('package root exports omit transport, provider calls, and send permits', () => {
  const indexSource = readFileSync(
    path.resolve(__dirname, '../../../src/index.js'),
    'utf8',
  );
  assert.doesNotMatch(indexSource, /createAttemptsPort/);
  assert.doesNotMatch(indexSource, /createAdmissionPort/);
  assert.doesNotMatch(indexSource, /transport|provider|sendPermit|DispatchPermit/i);
});

// ---------------------------------------------------------------------------
// Actual createAdmissionPort over the predicate-aware settlement store.
// ---------------------------------------------------------------------------

const DEADLINE_MS = DB_NOW_MS + 120_000;
const ADMISSION_HASH = 'ab'.repeat(32);

function admissionNative() {
  return {
    namespaceId: NAMESPACE_ID,
    namespaceName: BASE_NATIVE.namespaceName,
    workflowId: BASE_NATIVE.workflowId,
    runNativeId: BASE_NATIVE.runNativeId,
    workflowType: BASE_NATIVE.workflowType,
    taskQueue: BASE_NATIVE.taskQueue,
  };
}

function admissionIntent(admissionHash = ADMISSION_HASH): OperationIntent {
  return {
    operationId: OPERATION_ID,
    grantId: GRANT_ID,
    ownerId: OWNER_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    storyId: STORY_ID,
    purpose: PURPOSE,
    recipeId: 'direct.v1',
    routeId: ROUTE_ID,
    deadlineMs: DEADLINE_MS,
    native: admissionNative(),
    admissionHash,
  };
}

function admissionEvidence(
  store: SettlementStore,
  admissionHash = ADMISSION_HASH,
): AdmissionEvidence {
  return {
    native: admissionNative(),
    operationId: OPERATION_ID,
    ownerId: OWNER_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    storyId: STORY_ID,
    purpose: PURPOSE,
    recipeId: 'direct.v1',
    grantId: GRANT_ID,
    grantRevision: 1,
    approvalHash: String(store.grantBinding!.approvalHash),
    admissionHash,
    dispatchMode: 'unheld-guarded-fixture',
  };
}

/** Fresh store: real scope vector with plat-history-money at `cap`, no operation yet. */
function freshAdmissionStore(cap: string): SettlementStore {
  const store = dispatchAuthorizeStore();
  const snapshots = snapshotsForAccount(ACCOUNT_ID).map((snapshot) =>
    snapshot.scope === 'platform'
      ? {
          ...snapshot,
          definitions: [
            ...snapshot.definitions,
            {
              id: 'plat-history-money',
              version: 1,
              scope: 'platform' as const,
              metric: 'microusd' as const,
              limit: cap,
              window: { kind: 'rolling' as const, durationSeconds: 259_200 },
            },
          ],
        }
      : snapshot,
  );
  const rows = buildScopeAuthorityRows(snapshots);
  store.scopeCurrents = rows.scopeCurrents;
  store.scopeRevisions = rows.scopeRevisions;
  store.operationAbsent = true;
  store.windows = [];
  store.allocations = [];
  store.account = {
    id: ACCOUNT_ID,
    reservedMicrousd: 0n,
    settledMicrousd: 0n,
    stopped: false,
    limitMicrousd: 50_000n,
  } as SettlementStore['account'];
  store.run = {
    id: RUN_ID,
    accountId: ACCOUNT_ID,
    reservedMicrousd: 0n,
    settledMicrousd: 0n,
    limitMicrousd: 50_000n,
    maxAttempts: 10,
    admittedAttempts: 0,
    enabled: true,
  };
  return store;
}

function addLegacyWitness(store: SettlementStore, authority: TrustedAuthority) {
  const witness = legacyHistoricalWitness({
    dispatchAtMs: DB_NOW_MS - 2 * 86_400_000,
  });
  store.legacyAttempts = [witness.attempt];
  store.legacyGenerations = [witness.generationRow];
  store.legacyOperations = [witness.operationRow];
  store.claims = [witness.claim];
  return { ...authority, verifyLegacyFact: createLegacyFactVerifier([witness.evidence]) };
}

function portFor(store: SettlementStore, authority: TrustedAuthority = dispatchTrustedAuthority()) {
  return createAdmissionPort(custodyStore(createSettlementTx(store), authority));
}

function snapshotState(store: SettlementStore): string {
  return JSON.stringify(
    {
      operation: store.operation,
      account: store.account,
      run: store.run,
      windows: store.windows,
      allocations: store.allocations,
      writes: store.writes,
    },
    (_k, v) => (typeof v === 'bigint' ? `${v}n` : v),
  );
}

function expectOk(result: Result<OpenOperationReceipt>): OpenOperationReceipt {
  assert.equal(result.kind, 'ok', JSON.stringify(result));
  if (result.kind !== 'ok') throw new Error('unreachable');
  return result.value;
}

function setPartition(
  store: SettlementStore,
  state: 'reserved' | 'settled',
): void {
  const op = store.operation;
  const base = {
    unallocatedBackgroundJobs: 0n,
    pendingBackgroundJobs: 0n,
    actualBackgroundJobs: 0n,
  };
  if (state === 'reserved') {
    Object.assign(op, base, {
      revision: 3,
      admittedAttempts: 1,
      dispatchedRounds: 0,
      actualRequests: 0n,
      actualInputTokens: 0n,
      actualGeneratedTokens: 0n,
      actualMicrousd: 0n,
      unallocatedRequests: 1n,
      unallocatedInputTokens: 300n,
      unallocatedGeneratedTokens: 150n,
      unallocatedMicrousd: 19_815n,
      pendingRequests: 1n,
      pendingInputTokens: 100n,
      pendingGeneratedTokens: 50n,
      pendingMicrousd: 19_815n,
    });
  } else {
    Object.assign(op, base, {
      revision: 6,
      admittedAttempts: 1,
      dispatchedRounds: 1,
      actualRequests: 1n,
      actualInputTokens: 100n,
      actualGeneratedTokens: 50n,
      actualMicrousd: 12_000n,
      unallocatedRequests: 1n,
      unallocatedInputTokens: 300n,
      unallocatedGeneratedTokens: 150n,
      unallocatedMicrousd: 27_630n,
      pendingRequests: 0n,
      pendingInputTokens: 0n,
      pendingGeneratedTokens: 0n,
      pendingMicrousd: 0n,
    });
  }
  store.account.reservedMicrousd = 39_630n;
  (store.run as Record<string, unknown>).reservedMicrousd = 39_630n;
}

test('createAdmissionPort actual threshold: legacy 400 counted exactly once at 40030, refused at 40029', async () => {
  // Fresh E39630 + one verified in-window legacy 400 = 40030 exactly.
  const admit = freshAdmissionStore('40030');
  const authority = addLegacyWitness(admit, dispatchTrustedAuthority());
  const admitted = expectOk(
    await portFor(admit, authority).openOperation(
      admissionIntent(),
      admissionEvidence(admit),
    ),
  );
  assert.equal(admitted.operationId, OPERATION_ID);
  assert.equal(admit.operationAbsent, false);
  assert.equal(admit.operation.envelopeMicrousd, 39_630n);
  assert.equal(admit.account.reservedMicrousd, 39_630n);

  const denied = freshAdmissionStore('40029');
  const deniedAuthority = addLegacyWitness(denied, dispatchTrustedAuthority());
  const before = snapshotState(denied);
  const refusal = await portFor(denied, deniedAuthority).openOperation(
    admissionIntent(),
    admissionEvidence(denied),
  );
  assert.equal(refusal.kind, 'refused');
  assert.equal(refusal.kind === 'refused' ? refusal.code : '', 'insufficient-allowance');
  assert.equal(denied.operationAbsent, true);
  assert.equal(snapshotState(denied), before);

  // Control: with no legacy history the same 40029 cap admits E39630 (zero counted != 400).
  const control = freshAdmissionStore('40029');
  expectOk(
    await portFor(control).openOperation(admissionIntent(), admissionEvidence(control)),
  );
});

test('createAdmissionPort refuses fresh admission when a settled legacy fact is unproved', async () => {
  const store = freshAdmissionStore('50000');
  addLegacyWitness(store, dispatchTrustedAuthority());
  const result = await portFor(store).openOperation(
    admissionIntent(),
    admissionEvidence(store),
  );
  assert.equal(result.kind, 'refused');
  assert.equal(result.kind === 'refused' ? result.code : '', 'invalid-history');
  assert.equal(store.operationAbsent, true);
});

for (const phase of ['reserved', 'settled'] as const) {
  test(`createAdmissionPort replay after ${phase} compares stable fields with zero writes under cap 50000`, async () => {
    const store = freshAdmissionStore('50000');
    const first = expectOk(
      await portFor(store).openOperation(admissionIntent(), admissionEvidence(store)),
    );
    assert.equal(first.revision, 1);
    setPartition(store, phase);
    // An unverifiable settled legacy row would refuse any fresh headroom evaluation;
    // replay must return before it is ever read.
    const witness = legacyHistoricalWitness({ dispatchAtMs: DB_NOW_MS - 3_600_000 });
    store.legacyAttempts = [witness.attempt];
    const before = snapshotState(store);
    store.clock = [DB_NOW_MS + 5_000];

    const replay = expectOk(
      await portFor(store).openOperation(admissionIntent(), admissionEvidence(store)),
    );
    assert.equal(replay.operationId, first.operationId);
    assert.equal(replay.planHash, first.planHash);
    assert.equal(replay.authorityVectorHash, first.authorityVectorHash);
    assert.equal(replay.sourceDigest, first.sourceDigest);
    assert.equal(replay.deadlineMs, first.deadlineMs);
    assert.equal(replay.revision, phase === 'reserved' ? 3 : 6);
    assert.equal(replay.dbNowMs, DB_NOW_MS + 5_000);
    assert.equal(snapshotState(store), before);

    // Changed admission hash (valid digest) on both intent and evidence conflicts.
    const other = 'cd'.repeat(32);
    const conflict = await portFor(store).openOperation(
      admissionIntent(other),
      admissionEvidence(store, other),
    );
    assert.equal(conflict.kind, 'refused');
    assert.equal(conflict.kind === 'refused' ? conflict.code : '', 'receipt-conflict');
    assert.equal(snapshotState(store), before);

    // Corrupt persisted partition: immutable fields still match, evolving state invalid.
    store.operation.unallocatedMicrousd = (store.operation.unallocatedMicrousd as bigint) + 1n;
    const corrupt = snapshotState(store);
    const invalid = await portFor(store).openOperation(
      admissionIntent(),
      admissionEvidence(store),
    );
    assert.equal(invalid.kind, 'refused');
    assert.equal(invalid.kind === 'refused' ? invalid.code : '', 'invalid-state');
    assert.equal(snapshotState(store), corrupt);
  });
}
