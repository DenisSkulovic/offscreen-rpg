import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  NativeAttemptBinding,
  ReservedAttempt,
  TrustedAuthority,
  WireBinding,
} from '../../../src/contracts.js';
import {
  applyCommittedDispatch,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  zeroMetricVectorBigint,
} from '../../../src/accounting/accounting.js';
import { createDispatchPort } from '../../../src/execution/dispatch.js';
import { computePlanHash, resolveAllocationPlanFromAuthority } from '../../../src/authority/authority.js';
import { sha256CanonicalJson } from '../../../src/encoding.js';
import { createLegacyFactVerifier } from '../../../src/history/legacy-cutover.js';
import {
  ACCOUNT_ID,
  DB_NOW_MS,
  FIXTURE_ENVELOPE,
  GRANT_ID,
  OTHER_ATTEMPT_ID,
  PURPOSE,
  ROUTE_ID,
  STORY_ID,
  attemptHoldQuantity,
  buildReservedAllocationRow,
  buildScopeAuthorityRows,
  buildWindowRow,
  createSettlementTx,
  custodyStore,
  dispatchAuthorizeStore,
  dispatchNowBudget,
  dispatchTrustedAuthority,
  effectivePolicy,
  legacyHistoricalWitness,
  mockReservationOnce,
  reservedAttemptBinding,
  snapshotsForAccount,
  resolvePlanFixture,
  type SettlementStore,
} from '../../fixtures/settlement-harness.js';
import {
  createPermitsPort,
  type DispatchPermit,
  type DispatchReceipt,
  type PermitsLifecycleBridge,
} from '../../../src/execution/permits.js';
import type { CustodyStore } from '../../../src/persistence/storage.js';
import type { ReserveHandle } from '../../../src/execution/attempts.js';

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

function localNowBudget() {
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
  const budget = localNowBudget();
  const [left, right] = await Promise.all([
    dispatch.authorizeDispatch(FAKE_HANDLE, budget),
    dispatch.authorizeDispatch(FAKE_HANDLE, budget),
  ]);
  const successes = [left, right].filter((result) => result.kind === 'ok');
  assert.equal(successes.length, 1);
  assert.equal(minted, 1);
});

test('confirmed fake transaction commit mints one permit; rollback and commit-unknown mint none', async () => {
  const budget = localNowBudget();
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
  const budget = localNowBudget();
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

// ---------------------------------------------------------------------------
// Actual createDispatchPort over the predicate-aware settlement store.
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
type PlanType = ReturnType<typeof resolvePlanFixture>['plan'];

const DAY_MS = 86_400_000;
const OTHER_OP_ID = '00000000-0000-4000-8000-0000000000a1';
const PRIOR_ATTEMPT_ID = OTHER_ATTEMPT_ID;
const PRIOR_FACTS = {
  issuer: 'openrouter:production',
  externalGenerationId: 'gen-prior-1',
  reportedModel: 'm',
  reportedProvider: 'p',
  inputTokens: 100,
  generatedTokens: 50,
  totalTokens: 150,
  reasoningTokens: null,
  cachedRead: null,
  cachedWrite: null,
  costLexeme: '0.012',
  chargedMicrousd: '12000',
  calculatedMicrousd: null,
};

type DefinitionInput = Readonly<{
  id: string;
  limit: string;
  window?: Row;
  selector?: Row;
}>;

type ScenarioOptions = Readonly<{
  /** Cap of plat-history-money (3-day rolling microusd). */
  cap: string;
  /** Own operation already settled one attempt with actual 12000 (A12000). */
  priorOwn?: boolean;
  priorDispatchAtMs?: number;
  priorFactsOverride?: Partial<typeof PRIOR_FACTS>;
  legacy400?: boolean;
  extraDefinitions?: readonly DefinitionInput[];
  /** A settled attempt of a different operation with another purpose. */
  foreignOtherPurpose?: boolean;
  /** An unresolved (reserved) attempt of another operation. */
  foreignUnresolved?: boolean;
  deadlineMs?: number;
  clock?: Array<number | null>;
}>;

function classificationFor(purpose: string) {
  return {
    capability: 'text.generate' as const,
    route: ROUTE_ID,
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    purpose,
    accountId: ACCOUNT_ID,
    storyId: STORY_ID,
  };
}

function settledAttemptRows(
  operation: Row,
  input: {
    id: string;
    ordinal: number;
    dispatchAtMs: number;
    facts: typeof PRIOR_FACTS;
    generationId: string;
  },
): { attempt: Row; claim: Row } {
  const planHash = operation.planHash as string;
  const dispatchReceipt = {
    schemaVersion: 1,
    operationId: operation.id,
    attemptId: input.id,
    ordinal: input.ordinal,
    dispatchAtMs: input.dispatchAtMs,
    platformRevision: operation.platformRevision,
    grantRevision: operation.grantRevision,
    planHash,
    routeHash: ROUTE_HASH,
    wireHash: WIRE_HASH,
    wireBytes: 100,
    phase: 'terminal',
    activityId: 'activity-prior',
    namespaceId: operation.namespaceId,
    grantId: operation.grantId,
    platformId: operation.platformId,
  };
  const dispatchHash = sha256CanonicalJson(dispatchReceipt);
  const observationDigest = 'ef'.repeat(32);
  const receipt = {
    schemaVersion: 1,
    observationDigest,
    transport: 'completion',
    wireHash: WIRE_HASH,
    observationKind: 'known-invalid',
    dispatchHash,
    factsDigest: sha256CanonicalJson(input.facts),
    resultHash: null,
    failureCode: 'provider-error',
  };
  const attempt = {
    id: input.id,
    operationId: operation.id,
    activityId: Buffer.from('activity-prior', 'utf8'),
    ordinal: input.ordinal,
    phase: 'terminal',
    wireHash: WIRE_HASH,
    wireBytes: 100,
    routeHash: ROUTE_HASH,
    state: 'settled',
    revision: 5,
    dispatchAt: new Date(input.dispatchAtMs),
    dispatchReceipt,
    dispatchHash,
    receipt,
    receiptHash: sha256CanonicalJson(receipt),
    result: null,
    resultHash: null,
    partialEvidence: input.facts,
    conflictEvidence: null,
    outcome: 'failed-known-usage',
    failureCode: 'provider-error',
  };
  const provenance = {
    schemaVersion: 1,
    transport: 'completion',
    wireHash: WIRE_HASH,
    attemptId: input.id,
    observationDigest,
    partial: input.facts,
  };
  const claim = {
    issuerNamespace: input.facts.issuer,
    externalGenerationId: Buffer.from(input.facts.externalGenerationId, 'utf8'),
    legacyAttemptId: null,
    attemptId: input.id,
    observedAt: new Date(input.dispatchAtMs),
    provenance,
    correlationHash: sha256CanonicalJson(provenance),
  };
  return { attempt, claim };
}

function dispatchScenario(options: ScenarioOptions) {
  const store = dispatchAuthorizeStore();
  const definitions: Row[] = [
    {
      id: 'plat-history-money',
      version: 1,
      scope: 'platform',
      metric: 'microusd',
      limit: options.cap,
      window: { kind: 'rolling', durationSeconds: 259_200 },
    },
    ...(options.extraDefinitions ?? []).map((d) => ({
      id: d.id,
      version: 1,
      scope: 'platform',
      metric: 'microusd',
      limit: d.limit,
      window: d.window ?? { kind: 'rolling', durationSeconds: 259_200 },
      ...(d.selector ? { selector: d.selector } : {}),
    })),
  ];
  const snapshots = snapshotsForAccount(ACCOUNT_ID).map((snapshot) =>
    snapshot.scope === 'platform'
      ? {
          ...snapshot,
          definitions: [...snapshot.definitions, ...definitions],
        }
      : snapshot,
  ) as Parameters<typeof buildScopeAuthorityRows>[0];
  const rows = buildScopeAuthorityRows(snapshots);
  store.scopeCurrents = rows.scopeCurrents;
  store.scopeRevisions = rows.scopeRevisions;

  const resolved = resolveAllocationPlanFromAuthority({
    classification: classificationFor(PURPOSE),
    policy: effectivePolicy(),
    grant: { id: GRANT_ID, revision: 1 },
    scopeSnapshots: snapshots as never,
    envelope: FIXTURE_ENVELOPE,
  });
  assert.equal(resolved.kind, 'allowed');
  if (resolved.kind !== 'allowed') throw new Error('plan');
  const plan: PlanType = resolved.plan;
  const planHash = computePlanHash(plan);

  const own = options.priorOwn === true;
  const actual: Record<string, bigint> = own
    ? { requests: 1n, input_tokens: 100n, generated_tokens: 50n, microusd: 12_000n }
    : { requests: 0n, input_tokens: 0n, generated_tokens: 0n, microusd: 0n };
  const envelope: Record<string, bigint> = {
    requests: 2n,
    input_tokens: 400n,
    generated_tokens: 200n,
    microusd: 39_630n,
  };
  const pending: Record<string, bigint> = {
    requests: 1n,
    input_tokens: 100n,
    generated_tokens: 50n,
    microusd: 19_815n,
  };
  const unallocated: Record<string, bigint> = {};
  for (const metric of Object.keys(envelope)) {
    unallocated[metric] = envelope[metric]! - actual[metric]! - pending[metric]!;
  }
  Object.assign(store.operation, {
    plan,
    planHash,
    dispatchedRounds: own ? 1 : 0,
    deadline: new Date(options.deadlineMs ?? DB_NOW_MS + 3_600_000),
    actualRequests: actual.requests,
    actualInputTokens: actual.input_tokens,
    actualGeneratedTokens: actual.generated_tokens,
    actualMicrousd: actual.microusd,
    unallocatedRequests: unallocated.requests,
    unallocatedInputTokens: unallocated.input_tokens,
    unallocatedGeneratedTokens: unallocated.generated_tokens,
    unallocatedMicrousd: unallocated.microusd,
  });
  store.windows = plan.entries.map((entry) => {
    const base = buildWindowRow(entry, attemptHoldQuantity(entry)) as Row;
    return {
      ...base,
      actualQuantity: actual[entry.metric] ?? 0n,
      unallocatedQuantity: unallocated[entry.metric] ?? 0n,
      pendingQuantity: pending[entry.metric] ?? 0n,
    };
  });
  store.allocations = plan.entries.map((entry) =>
    buildReservedAllocationRow(entry, attemptHoldQuantity(entry)),
  );
  if (own) {
    store.attempt.ordinal = 2;
  }

  const newAttempts: Array<{ attempt: Row; operation: Row }> = [
    { attempt: store.attempt, operation: store.operation },
  ];
  const claims: Row[] = [];
  if (own) {
    const prior = settledAttemptRows(store.operation, {
      id: PRIOR_ATTEMPT_ID,
      ordinal: 1,
      dispatchAtMs: options.priorDispatchAtMs ?? DB_NOW_MS - 3_600_000,
      facts: { ...PRIOR_FACTS, ...options.priorFactsOverride },
      generationId: 'g1',
    });
    newAttempts.push({ attempt: prior.attempt, operation: store.operation });
    claims.push(prior.claim);
  }
  if (options.foreignOtherPurpose || options.foreignUnresolved) {
    const otherPlan = { ...plan, classification: classificationFor('other-purpose') };
    const otherOperation: Row = {
      ...store.operation,
      id: OTHER_OP_ID,
      purpose: 'other-purpose',
      plan: otherPlan,
      planHash: computePlanHash(otherPlan as never),
      state: options.foreignUnresolved ? 'open' : 'closed',
    };
    if (options.foreignUnresolved) {
      newAttempts.push({
        attempt: {
          ...store.attempt,
          id: '00000000-0000-4000-8000-0000000000b2',
          operationId: OTHER_OP_ID,
        },
        operation: { ...otherOperation, purpose: PURPOSE, plan, planHash },
      });
    } else {
      const foreign = settledAttemptRows(otherOperation, {
        id: '00000000-0000-4000-8000-0000000000b3',
        ordinal: 1,
        dispatchAtMs: DB_NOW_MS - 3_600_000,
        facts: { ...PRIOR_FACTS, externalGenerationId: 'gen-foreign-1' },
        generationId: 'g2',
      });
      newAttempts.push({ attempt: foreign.attempt, operation: otherOperation });
      claims.push(foreign.claim);
    }
  }
  store.newAttempts = newAttempts;
  store.claims = claims;

  let authority = dispatchTrustedAuthority();
  if (options.legacy400) {
    const witness = legacyHistoricalWitness({ dispatchAtMs: DB_NOW_MS - 2 * DAY_MS });
    store.legacyAttempts = [witness.attempt];
    store.legacyGenerations = [witness.generationRow];
    store.legacyOperations = [witness.operationRow];
    store.claims = [...claims, witness.claim];
    authority = {
      ...authority,
      verifyLegacyFact: createLegacyFactVerifier([witness.evidence]),
    };
  }
  store.clock = options.clock ?? [DB_NOW_MS, DB_NOW_MS + 1_000];
  store.clockStrict = true;
  return { store, authority, own };
}

function snapshotWrites(store: SettlementStore): string {
  return JSON.stringify(
    {
      op: store.operation,
      attempt: store.attempt,
      windows: store.windows,
      allocations: store.allocations,
      account: store.account,
      run: store.run,
      writes: store.writes,
    },
    (_k, v) => (typeof v === 'bigint' ? `${v}n` : v),
  );
}

async function runDispatch(
  scenario: ReturnType<typeof dispatchScenario>,
  budget: Partial<ReturnType<typeof dispatchNowBudget>> = {},
) {
  const { store, authority, own } = scenario;
  const custody = custodyStore(createSettlementTx(store), authority);
  let minted = 0;
  const reservation = own
    ? { ...reservedAttemptBinding(), ordinal: 2 }
    : reservedAttemptBinding();
  const base = createPermitsPort(custody, mockReservationOnce(reservation));
  const permits: PermitsLifecycleBridge = Object.freeze({
    takeReservationOnce: (handle) => base.takeReservationOnce(handle),
    mintDispatchPermit: (receipt) => {
      minted += 1;
      return base.mintDispatchPermit(receipt);
    },
    consumePermit: (permit, wire) => base.consumePermit(permit, wire),
  });
  const before = snapshotWrites(store);
  const result = await createDispatchPort(custody, permits).authorizeDispatch(
    {} as ReserveHandle,
    { ...dispatchNowBudget(), ...budget },
  );
  return { result, minted, before, base };
}

function expectRefusal(
  out: Awaited<ReturnType<typeof runDispatch>>,
  store: SettlementStore,
  code: string,
) {
  assert.equal(out.result.kind, 'refused', JSON.stringify(out.result));
  assert.equal(out.result.kind === 'refused' ? out.result.code : '', code);
  assert.equal(out.minted, 0);
  assert.equal(snapshotWrites(store), out.before);
}

test('actual dispatch E39630 A12000 U+P27630 admits under cap 50000 with t1 in durable rows', async () => {
  const scenario = dispatchScenario({ cap: '50000', priorOwn: true });
  const t1 = DB_NOW_MS + 1_234;
  scenario.store.clock = [DB_NOW_MS, t1];
  const out = await runDispatch(scenario);
  assert.equal(out.result.kind, 'ok', JSON.stringify(out.result));
  assert.equal(out.minted, 1);
  const { store } = scenario;
  assert.equal(store.attempt.state, 'dispatched');
  assert.equal((store.attempt.dispatchAt as Date).getTime(), t1);
  assert.equal(
    (store.attempt.dispatchReceipt as { dispatchAtMs: number }).dispatchAtMs,
    t1,
  );
  assert.equal(store.operation.actualRequests, 2n);
  assert.equal(store.clockReads, 2);
  if (out.result.kind === 'ok') {
    const consumed = out.base.consumePermit(out.result.value, BASE_WIRE_FOR_TEST());
    assert.equal(consumed.kind, 'ok');
    if (consumed.kind === 'ok') {
      assert.equal(consumed.value.dispatchAtMs, t1);
    }
  }
});

test('actual dispatch counts verified history once at the 40030 threshold and refuses at 40029', async () => {
  // C = legacy 400 + prior new actual 12000; own U+P = 27630; total exactly 40030.
  const admit = dispatchScenario({ cap: '40030', priorOwn: true, legacy400: true });
  const admitted = await runDispatch(admit);
  assert.equal(admitted.result.kind, 'ok', JSON.stringify(admitted.result));

  const denied = dispatchScenario({ cap: '40029', priorOwn: true, legacy400: true });
  expectRefusal(await runDispatch(denied), denied.store, 'insufficient-allowance');

  // Zero history counted would admit at 40029 (control: no legacy 400, A12000 only).
  const control = dispatchScenario({ cap: '40029', priorOwn: true });
  assert.equal((await runDispatch(control)).result.kind, 'ok');
  // A double-counted own envelope (old C+E = 51630) would refuse 50000; it must admit.
  const wide = dispatchScenario({ cap: '50000', priorOwn: true, legacy400: true });
  assert.equal((await runDispatch(wide)).result.kind, 'ok');
});

test('actual dispatch refuses mismatched own window actual, unallocated or pending before writes', async () => {
  for (const field of ['actualQuantity', 'unallocatedQuantity', 'pendingQuantity'] as const) {
    const scenario = dispatchScenario({ cap: '50000', priorOwn: true });
    const target = scenario.store.windows.find((row) => row.metric === 'microusd')!;
    target[field] = (target[field] as bigint) + 1n;
    const out = await runDispatch(scenario);
    expectRefusal(out, scenario.store, 'invalid-state');
  }
  const released = dispatchScenario({ cap: '50000', priorOwn: true });
  released.store.windows[0]!.releasedQuantity = 1n;
  expectRefusal(await runDispatch(released), released.store, 'invalid-state');
});

test('actual dispatch ignores a nonmatching historical selector and counts a matching one', async () => {
  const selector = { purpose: PURPOSE };
  // Foreign settled 12000 of another purpose does not match selector purpose=fixture-purpose.
  const nonmatching = dispatchScenario({
    cap: '100000',
    foreignOtherPurpose: true,
    extraDefinitions: [{ id: 'plat-selected', limit: '39630', selector }],
  });
  const ok1 = await runDispatch(nonmatching);
  assert.equal(ok1.result.kind, 'ok', JSON.stringify(ok1.result));

  // Control: the same facts without a selector count toward the cap and refuse.
  const counted = dispatchScenario({
    cap: '100000',
    foreignOtherPurpose: true,
    extraDefinitions: [{ id: 'plat-unselected', limit: '39630' }],
  });
  expectRefusal(await runDispatch(counted), counted.store, 'insufficient-allowance');
});

test('actual dispatch excludes out-of-window prior actual and does not re-add it through U+P', async () => {
  const scenario = dispatchScenario({
    cap: '27630',
    priorOwn: true,
    priorDispatchAtMs: DB_NOW_MS - 4 * DAY_MS,
  });
  const out = await runDispatch(scenario);
  assert.equal(out.result.kind, 'ok', JSON.stringify(out.result));
  const inWindow = dispatchScenario({ cap: '27630', priorOwn: true });
  expectRefusal(await runDispatch(inWindow), inWindow.store, 'insufficient-allowance');
});

test('actual dispatch retains unresolved foreign liability and refuses invalid prior metering', async () => {
  const unresolved = dispatchScenario({ cap: '50000', foreignUnresolved: true });
  expectRefusal(await runDispatch(unresolved), unresolved.store, 'unresolved-liability');

  const badMetering = dispatchScenario({
    cap: '50000',
    priorOwn: true,
    priorFactsOverride: { chargedMicrousd: '12000.5' },
  });
  expectRefusal(await runDispatch(badMetering), badMetering.store, 'invalid-history');
});

test('actual dispatch refuses a distinct foreign ACTIVE operation through the global guard and ignores a closed one', async () => {
  const foreign = (state: string) => ({
    ...dispatchScenario({ cap: '50000' }).store.operation,
    id: OTHER_OP_ID,
    state,
  });
  // Sanity: the foreign op is only reachable through the active-state IN-list predicate.
  const active = dispatchScenario({ cap: '50000' });
  active.store.extraOperations = [foreign('open')];
  expectRefusal(await runDispatch(active), active.store, 'conflict');

  for (const state of ['held', 'uncertain']) {
    const other = dispatchScenario({ cap: '50000' });
    other.store.extraOperations = [foreign(state)];
    expectRefusal(await runDispatch(other), other.store, 'conflict');
  }

  const closed = dispatchScenario({ cap: '50000' });
  closed.store.extraOperations = [foreign('closed')];
  const admitted = await runDispatch(closed);
  assert.equal(admitted.result.kind, 'ok', JSON.stringify(admitted.result));
  assert.equal(admitted.minted, 1);

  const control = dispatchScenario({ cap: '50000' });
  const base = await runDispatch(control);
  assert.equal(base.result.kind, 'ok', JSON.stringify(base.result));
});

test('actual dispatch refuses when the final clock crosses a fixed window boundary', async () => {
  const anchor = new Date(DB_NOW_MS + 20_000 - DAY_MS).toISOString();
  const fixed = {
    id: 'plat-fixed',
    limit: '100000',
    window: { kind: 'fixed', anchorUtc: anchor, durationSeconds: 86_400 },
  };
  const crossing = dispatchScenario({
    cap: '50000',
    extraDefinitions: [fixed],
    clock: [DB_NOW_MS, DB_NOW_MS + 20_000],
  });
  expectRefusal(await runDispatch(crossing), crossing.store, 'authority-drift');
  const before = dispatchScenario({
    cap: '50000',
    extraDefinitions: [fixed],
    clock: [DB_NOW_MS, DB_NOW_MS + 19_999],
  });
  assert.equal((await runDispatch(before)).result.kind, 'ok');
});

test('actual dispatch refuses at the rolling cutoff of an in-period settled fact', async () => {
  const dispatchAt = DB_NOW_MS - DAY_MS + 10_000; // 1-day windows drop it at DB_NOW+10000
  const at = dispatchScenario({
    cap: '50000',
    priorOwn: true,
    priorDispatchAtMs: dispatchAt,
    clock: [DB_NOW_MS, DB_NOW_MS + 10_000],
  });
  expectRefusal(await runDispatch(at), at.store, 'authority-drift');
  const below = dispatchScenario({
    cap: '50000',
    priorOwn: true,
    priorDispatchAtMs: dispatchAt,
    clock: [DB_NOW_MS, DB_NOW_MS + 9_999],
  });
  assert.equal((await runDispatch(below)).result.kind, 'ok');
});

test('actual dispatch refuses on final-clock expiry, margin, backward or malformed clock without writes', async () => {
  const deadlineMs = DB_NOW_MS + 100_000;
  const margin = dispatchScenario({
    cap: '50000',
    deadlineMs,
    clock: [DB_NOW_MS, deadlineMs - 31_999],
  });
  expectRefusal(
    await runDispatch(margin, { activityDeadlineMs: deadlineMs }),
    margin.store,
    'deadline',
  );

  const bindingExpiry = DB_NOW_MS + DAY_MS;
  const expired = dispatchScenario({
    cap: '50000',
    deadlineMs: bindingExpiry + 3_600_000,
    clock: [DB_NOW_MS, bindingExpiry],
  });
  expectRefusal(
    await runDispatch(expired, { activityDeadlineMs: bindingExpiry + 3_600_000 }),
    expired.store,
    'deadline',
  );

  const monotonic = dispatchScenario({ cap: '50000' });
  const spent = await runDispatch(monotonic, { monotonicRemainingMs: 32_000 });
  expectRefusal(spent, monotonic.store, 'deadline');

  const backward = dispatchScenario({ cap: '50000', clock: [DB_NOW_MS, DB_NOW_MS - 1] });
  expectRefusal(await runDispatch(backward), backward.store, 'invalid-history');

  const malformed = dispatchScenario({ cap: '50000', clock: [DB_NOW_MS, null] });
  expectRefusal(await runDispatch(malformed), malformed.store, 'invalid-history');

  const noInitial = dispatchScenario({ cap: '50000', clock: [null] });
  expectRefusal(await runDispatch(noInitial), noInitial.store, 'invalid-state');
});

function BASE_WIRE_FOR_TEST(): WireBinding {
  return { ...BASE_WIRE, wireHash: 'b'.repeat(64), routeHash: 'c'.repeat(64), wireBytes: 128, phase: 'tool' };
}
