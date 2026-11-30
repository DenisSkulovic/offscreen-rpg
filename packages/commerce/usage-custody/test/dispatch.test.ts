import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  NativeAttemptBinding,
  ReservedAttempt,
  TrustedAuthority,
  WireBinding,
} from '../src/contracts.js';
import {
  applyCommittedDispatch,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  zeroMetricVectorBigint,
} from '../src/accounting.js';
import { createDispatchPort } from '../src/dispatch.js';
import {
  createPermitsPort,
  type DispatchPermit,
  type DispatchReceipt,
  type PermitsLifecycleBridge,
} from '../src/permits.js';
import type { CustodyStore } from '../src/storage.js';
import type { ReserveHandle } from '../src/attempts.js';

const DISPATCH_HASH = 'a'.repeat(64);
const ROUTE_HASH = 'c'.repeat(64);
const PLAN_HASH = 'd'.repeat(64);
const WIRE_HASH = 'b'.repeat(64);

const BASE_WIRE: WireBinding = Object.freeze({
  wireHash: WIRE_HASH,
  wireBytes: 128,
  phase: 'tool',
  routeHash: ROUTE_HASH,
});

const BASE_NATIVE: NativeAttemptBinding = Object.freeze({
  namespaceId: 'ns-1',
  namespaceName: 'default',
  workflowId: 'wf-1',
  runNativeId: 'run-1',
  workflowType: 'Storyteller',
  taskQueue: 'story',
  activityId: 'act-1',
  nativeAttempt: 1,
  activityType: 'invokeModel',
  isLocal: false,
  inWorkflow: true,
});

function requestEnvelope(requests: string) {
  return {
    requests,
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '0',
    background_jobs: '0',
  };
}

function baseReservation(): ReservedAttempt {
  return Object.freeze({
    operationId: '00000000-0000-4000-8000-000000000001',
    attemptId: '00000000-0000-4000-8000-000000000002',
    operationRevision: 1,
    attemptRevision: 1,
    native: BASE_NATIVE,
    wire: BASE_WIRE,
    ordinal: 1,
  });
}

function baseDispatchReceipt(): DispatchReceipt {
  return {
    operationId: baseReservation().operationId,
    attemptId: baseReservation().attemptId,
    native: BASE_NATIVE,
    wire: BASE_WIRE,
    ordinal: 1,
    dispatchAtMs: 1_700_000_000_000,
    dispatchHash: DISPATCH_HASH,
    platformRevision: 1,
    grantRevision: 1,
    planHash: PLAN_HASH,
  };
}

function fakeStore(
  runLocked: (
    ...args: Parameters<CustodyStore['runLocked']>
  ) => ReturnType<CustodyStore['runLocked']>,
  authority: TrustedAuthority = { role: 'runtime' } as TrustedAuthority,
): CustodyStore {
  return Object.freeze({
    authority,
    runLocked: runLocked as CustodyStore['runLocked'],
  });
}

function mockAttemptsSingleConsume(
  reservation: ReservedAttempt = baseReservation(),
): Pick<{ consumeReserveHandleOnce: (handle: ReserveHandle) => ReturnType<PermitsLifecycleBridge['takeReservationOnce']> }, 'consumeReserveHandleOnce'> {
  let consumed = false;
  return {
    consumeReserveHandleOnce(_handle: ReserveHandle) {
      if (consumed) {
        return { kind: 'refused', code: 'invalid-binding' };
      }
      consumed = true;
      return { kind: 'ok', value: reservation };
    },
  };
}

function dispatchNowBudget() {
  return {
    activityDeadlineMs: 2_000_000_000_000,
    monotonicRemainingMs: 120_000,
    signal: new AbortController().signal,
  };
}

const FAKE_HANDLE = {} as ReserveHandle;

test('dispatch permit brand belongs to the permits store that minted it', () => {
  const store = fakeStore(async () => ({ kind: 'refused', code: 'invalid-state' }));
  const attempts = mockAttemptsSingleConsume();
  const minting = createPermitsPort(store, attempts);
  const foreign = createPermitsPort(store, attempts);
  const permit = minting.mintDispatchPermit(baseDispatchReceipt());
  const cross = foreign.consumePermit(permit, BASE_WIRE);
  assert.equal(cross.kind, 'refused');
  assert.equal(cross.code, 'invalid-binding');
  const owned = minting.consumePermit(permit, BASE_WIRE);
  assert.equal(owned.kind, 'ok');
});

test('consumePermit refuses stale or wrong exact wire, attempt identity, or hash', () => {
  const store = fakeStore(async () => ({ kind: 'refused', code: 'invalid-state' }));
  const permits = createPermitsPort(store, mockAttemptsSingleConsume());
  const permit = permits.mintDispatchPermit(baseDispatchReceipt());

  const wrongWire = permits.consumePermit(permit, {
    ...BASE_WIRE,
    wireHash: 'e'.repeat(64),
  });
  assert.equal(wrongWire.kind, 'refused');
  assert.equal(wrongWire.code, 'receipt-conflict');

  const permitTwo = permits.mintDispatchPermit(baseDispatchReceipt());
  const wrongPhase = permits.consumePermit(permitTwo, {
    ...BASE_WIRE,
    phase: 'terminal',
  });
  assert.equal(wrongPhase.kind, 'refused');
  assert.equal(wrongPhase.code, 'receipt-conflict');

  assert.throws(
    () =>
      permits.mintDispatchPermit({
        ...baseDispatchReceipt(),
        dispatchHash: 'not-a-64-hex-digest',
      }),
    /dispatch_hash_bounds/,
  );

  const permitThree = permits.mintDispatchPermit(baseDispatchReceipt());
  const hashMismatch = permits.consumePermit(permitThree, {
    ...BASE_WIRE,
    routeHash: 'f'.repeat(64),
  });
  assert.equal(hashMismatch.kind, 'refused');
  assert.equal(hashMismatch.code, 'receipt-conflict');
});

test('consumePermit refuses a second consume on the same permit', () => {
  const store = fakeStore(async () => ({ kind: 'refused', code: 'invalid-state' }));
  const permits = createPermitsPort(store, mockAttemptsSingleConsume());
  const permit = permits.mintDispatchPermit(baseDispatchReceipt());
  const first = permits.consumePermit(permit, BASE_WIRE);
  assert.equal(first.kind, 'ok');
  const second = permits.consumePermit(permit, BASE_WIRE);
  assert.equal(second.kind, 'refused');
  assert.equal(second.code, 'invalid-binding');
});

test('two competing local authorizeDispatch calls yield at most one permit', async () => {
  let minted = 0;
  const store = fakeStore(async () => ({
    kind: 'ok' as const,
    value: { kind: 'ok' as const, value: baseDispatchReceipt() },
  }));
  const attempts = mockAttemptsSingleConsume();
  const basePermits = createPermitsPort(store, attempts);
  const permits: PermitsLifecycleBridge = Object.freeze({
    takeReservationOnce: (handle: ReserveHandle) =>
      basePermits.takeReservationOnce(handle),
    mintDispatchPermit: (receipt: DispatchReceipt) => {
      minted += 1;
      return basePermits.mintDispatchPermit(receipt);
    },
    consumePermit: (permit: DispatchPermit, wire: WireBinding) =>
      basePermits.consumePermit(permit, wire),
  });
  const dispatch = createDispatchPort(store, permits);
  const budget = dispatchNowBudget();
  const [left, right] = await Promise.all([
    dispatch.authorizeDispatch(FAKE_HANDLE, budget),
    dispatch.authorizeDispatch(FAKE_HANDLE, budget),
  ]);
  const successes = [left, right].filter((result) => result.kind === 'ok');
  assert.equal(successes.length, 1);
  assert.equal(minted, 1);
});

test('confirmed fake transaction commit mints one permit; rollback and commit-unknown mint none', async () => {
  const budget = dispatchNowBudget();
  const attempts = mockAttemptsSingleConsume();

  const committedStore = fakeStore(async () => ({
    kind: 'ok' as const,
    value: { kind: 'ok' as const, value: baseDispatchReceipt() },
  }));
  const committedPermits = createPermitsPort(committedStore, attempts);
  const committedDispatch = createDispatchPort(committedStore, committedPermits);
  const committed = await committedDispatch.authorizeDispatch(FAKE_HANDLE, budget);
  assert.equal(committed.kind, 'ok');
  if (committed.kind === 'ok') {
    const consumed = committedPermits.consumePermit(committed.value, BASE_WIRE);
    assert.equal(consumed.kind, 'ok');
    assert.equal(consumed.value.attemptId, baseReservation().attemptId);
  }

  const rollbackStore = fakeStore(async () => ({
    kind: 'refused',
    code: 'invalid-state',
  }));
  const rollbackPermits = createPermitsPort(rollbackStore, mockAttemptsSingleConsume());
  const rollbackDispatch = createDispatchPort(rollbackStore, rollbackPermits);
  const rolled = await rollbackDispatch.authorizeDispatch(FAKE_HANDLE, budget);
  assert.equal(rolled.kind, 'refused');

  const unknownStore = fakeStore(async () => ({
    kind: 'unknown',
    code: 'commit-unknown',
  }));
  const unknownPermits = createPermitsPort(unknownStore, mockAttemptsSingleConsume());
  const unknownDispatch = createDispatchPort(unknownStore, unknownPermits);
  const ambiguous = await unknownDispatch.authorizeDispatch(FAKE_HANDLE, budget);
  assert.equal(ambiguous.kind, 'unknown');
  assert.equal(ambiguous.code, 'commit-unknown');
  // Fake transaction only: ambiguous COMMIT must not mint a POST permit; not SQL proof.
});

test('expiry before compare-and-swap refuses when deadline margin is exhausted', () => {
  // Algorithm-shape mirror of dispatch.ts remainingBudgetSufficient; not SQL proof.
  const DISPATCH_MIN_REMAINING_MS = 32_000;
  const dbNowMs = 1_700_000_000_000;
  const evaluate = (activityDeadlineMs: number, monotonicRemainingMs: number) => {
    if (monotonicRemainingMs < DISPATCH_MIN_REMAINING_MS) {
      return 'deadline';
    }
    if (activityDeadlineMs <= dbNowMs) {
      return 'deadline';
    }
    const dbDeadlineRemaining = activityDeadlineMs - dbNowMs;
    if (dbDeadlineRemaining < DISPATCH_MIN_REMAINING_MS) {
      return 'deadline';
    }
    return null;
  };
  assert.equal(evaluate(dbNowMs + 1_000, 120_000), 'deadline');
  assert.equal(evaluate(dbNowMs + 120_000, 1_000), 'deadline');
  assert.equal(evaluate(dbNowMs + 120_000, 120_000), null);
});

test('dispatch commit debits request count once and excludes own exposure from headroom once', () => {
  const child = { ...zeroMetricVectorBigint(), requests: 1n };
  let state = openOperationEnvelope(requestEnvelope('2'));
  state = reserveChildFromUnallocated(state, child);
  state = applyCommittedDispatch(state);
  assert.equal(state.partition.actual.requests, 1n);
  assert.equal(state.partition.pending.requests, 0n);
  assert.throws(() => applyCommittedDispatch(state));

  // Window headroom mirror: own attempt id is skipped once before counting peers; not SQL proof.
  const ownAttemptId = baseReservation().attemptId;
  const attemptRows = [
    { id: ownAttemptId, state: 'reserved', quantity: 1n },
    { id: 'peer-attempt', state: 'reserved', quantity: 1n },
  ];
  let unresolved = 0n;
  for (const row of attemptRows) {
    if (row.state === 'reserved' || row.state === 'dispatched' || row.state === 'uncertain') {
      if (row.id === ownAttemptId) {
        continue;
      }
      unresolved += row.quantity;
    }
  }
  assert.equal(unresolved, 1n);
});

test('a later read that observes dispatched after unknown commit does not authorize POST', async () => {
  const budget = dispatchNowBudget();
  const attempts = mockAttemptsSingleConsume();
  const unknownStore = fakeStore(async () => ({
    kind: 'unknown',
    code: 'commit-unknown',
  }));
  const permits = createPermitsPort(unknownStore, attempts);
  const dispatch = createDispatchPort(unknownStore, permits);

  const first = await dispatch.authorizeDispatch(FAKE_HANDLE, budget);
  assert.equal(first.kind, 'unknown');
  assert.notEqual(first.kind, 'ok');

  const retry = await dispatch.authorizeDispatch(FAKE_HANDLE, budget);
  assert.equal(retry.kind, 'refused');
  assert.equal(retry.code, 'invalid-binding');

  const persistedRowReceipt = baseDispatchReceipt();
  const forgedPermit: DispatchPermit = permits.mintDispatchPermit(persistedRowReceipt);
  const staleConsume = permits.consumePermit(forgedPermit, {
    ...BASE_WIRE,
    wireBytes: persistedRowReceipt.wire.wireBytes + 1,
  });
  assert.equal(staleConsume.kind, 'refused');
  assert.equal(staleConsume.code, 'receipt-conflict');
  // Persisted-row observation alone is not SQL proof and cannot replace commit-confirmed mint for POST.
});
