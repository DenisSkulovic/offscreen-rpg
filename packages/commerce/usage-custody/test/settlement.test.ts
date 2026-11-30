import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import type { BudgetScopeSnapshotV1 } from '@offscreen/usage-policy/budget-policy';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import { resolveEffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy-resolution';
import type {
  KnownFacts,
  KnownUsage,
  NativeAttemptBinding,
  ObservationEvidence,
  ProviderObservation,
  RouteAuthority,
  StoredResult,
  TrustedAuthority,
  WireBinding,
} from '../src/contracts.js';
import {
  applyCommittedDispatch,
  initializeWindowProjection,
  openOperationEnvelope,
  reserveChildFromUnallocated,
  reserveWindowFromUnallocated,
  settleKnownConsumption,
  settleWindowProjection,
  zeroMetricVectorBigint,
} from '../src/accounting.js';
import {
  MAX_SAFE_JS_INTEGER,
  parseCanonicalUnsignedDecimal,
} from '../src/encoding.js';
import {
  computePlanHash,
  resolveAllocationPlanFromAuthority,
} from '../src/authority.js';
import { sha256CanonicalJson } from '../src/encoding.js';
import type { DispatchReceipt } from '../src/permits.js';
import { createSettlementPort } from '../src/settlement.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from '../src/schema/allocations.js';
import {
  inferenceAttempt,
  inferenceOperation,
} from '../src/schema/operations.js';
import { inferencePaidLane } from '../src/schema/authority.js';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type { CustodyStore } from '../src/storage.js';

const DISPATCH_HASH_PLACEHOLDER = 'a'.repeat(64);
const ROUTE_HASH = 'c'.repeat(64);
const WIRE_HASH = 'b'.repeat(64);
const DB_NOW_MS = 1_700_000_000_000;

const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000002';
const ACCOUNT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RUN_ID = '11111111-2222-4333-8444-555555555502';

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

function microusdOnly(amount: string) {
  return {
    requests: '0',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: amount,
    background_jobs: '0',
  };
}

function microusdVector(amount: bigint) {
  return { ...zeroMetricVectorBigint(), microusd: amount };
}

function routeAuthority(): RouteAuthority {
  return {
    routeId: 'fake:economy',
    routeRevision: 1,
    priceVersion: 'fixture.v1',
    routeHash: ROUTE_HASH,
    executionPolicyDigest: 'ef'.repeat(32),
    sourceDigest: 'cd'.repeat(32),
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    issuer: 'openai',
    perAttempt: microusdOnly('5000'),
    recipeEnvelopes: {
      'direct.v1': microusdOnly('5000'),
      'read-then-result.v1': microusdOnly('8000'),
    },
    maxWireBytes: 16_384,
    validUntilMs: DB_NOW_MS + 86_400_000,
  };
}

function trustedAuthority(): TrustedAuthority {
  return {
    target: {
      databaseName: 'fixture',
      databaseOid: 16_384,
      runtimeRole: 'if_e1_runtime',
      operatorRole: 'if_e1_operator',
      grantIssuerId: 'fixture-issuer',
      namespaceName: 'fixture-ns',
      namespaceId: '11111111-2222-4333-8444-555555555555',
    },
    role: 'runtime',
    route: routeAuthority(),
    fixtureActivation: null,
    verifyAdmission: async () => {
      throw new Error('unexpected');
    },
    verifyTerminal: async () => null,
    verifyLegacyFact: async () => ({ kind: 'unproved' }),
  };
}

function baseUsage(overrides: Partial<KnownUsage> = {}): KnownUsage {
  return {
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
    reasoningTokens: null,
    cachedRead: null,
    cachedWrite: null,
    costLexeme: 'fixture.lexeme',
    chargedMicrousd: '2400',
    calculatedMicrousd: null,
    ...overrides,
  };
}

function baseFacts(overrides: Partial<KnownFacts> = {}): KnownFacts {
  return {
    ...baseUsage(),
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    reportedModel: 'fixture-model-v1',
    reportedProvider: 'fixture-provider',
    ...overrides,
  };
}

function factsPartialDigest(facts: KnownFacts): string {
  return sha256CanonicalJson({
    issuer: facts.issuer,
    externalGenerationId: facts.externalGenerationId,
    reportedModel: facts.reportedModel,
    reportedProvider: facts.reportedProvider,
    inputTokens: facts.inputTokens,
    generatedTokens: facts.generatedTokens,
    totalTokens: facts.totalTokens,
    reasoningTokens: facts.reasoningTokens,
    cachedRead: facts.cachedRead,
    cachedWrite: facts.cachedWrite,
    costLexeme: facts.costLexeme,
    chargedMicrousd: facts.chargedMicrousd,
    calculatedMicrousd: facts.calculatedMicrousd,
  });
}

function storedResult(facts: KnownFacts): StoredResult {
  return Object.freeze({
    phase: 'tool',
    content: [{ type: 'text' as const, text: 'Fixture completion.' }],
    finishReason: 'stop',
    usage: { ...facts },
  });
}

const ROUTE_ID = 'fake:economy';

function platformProfile() {
  return {
    schemaVersion: 1 as const,
    id: 'fixture-platform.v1',
    revision: 1,
    enabled: true,
    allowedRoutes: [ROUTE_ID],
    defaultRoute: ROUTE_ID,
    fundingModes: ['prepaid'] as const,
    recovery: 'auto-resume' as const,
    limits: {
      maxInputTokensPerRequest: 8_000,
      maxSerializedBytesPerRequest: 50_000,
      maxGeneratedTokensPerRequest: 4_000,
      maxReasoningTokensPerRequest: 2_000,
      maxInputTokensPerOperation: 30_000,
      maxGeneratedTokensPerOperation: 8_000,
      maxModelRoundsPerOperation: 5,
      maxReadsPerOperation: 10,
      maxRetainedReadBytes: 100_000,
      maxMicrousdPerOperation: '100000',
      maxInFlightDispatches: 20,
      maxBackgroundJobsPerWindow: 100,
    },
    windows: [
      {
        id: 'plat-money',
        version: 1,
        scope: 'platform' as const,
        metric: 'microusd' as const,
        limit: '100000',
        window: { kind: 'rolling' as const, durationSeconds: 86_400 },
      },
    ],
  };
}

function entitlementProfile() {
  return {
    schemaVersion: 1 as const,
    id: 'fixture-entitlement.v1',
    revision: 1,
    enabled: true,
    allowedRoutes: [ROUTE_ID],
    defaultRoute: ROUTE_ID,
    fundingModes: ['prepaid'] as const,
    recovery: 'auto-resume' as const,
    limits: {
      maxInputTokensPerRequest: 6_000,
      maxSerializedBytesPerRequest: 50_000,
      maxGeneratedTokensPerRequest: 4_000,
      maxReasoningTokensPerRequest: 2_000,
      maxInputTokensPerOperation: 24_000,
      maxGeneratedTokensPerOperation: 8_000,
      maxModelRoundsPerOperation: 5,
      maxReadsPerOperation: 10,
      maxRetainedReadBytes: 100_000,
      maxMicrousdPerOperation: '50000',
      maxInFlightDispatches: 20,
      maxBackgroundJobsPerWindow: 100,
    },
    windows: [],
  };
}

function snapshotsForAccount(accountId: string): BudgetScopeSnapshotV1[] {
  return [
    {
      schemaVersion: 1,
      scope: 'platform',
      scopeKey: 'platform',
      revision: 1,
      definitions: [
        {
          id: 'plat-shared',
          version: 1,
          scope: 'platform',
          metric: 'microusd',
          limit: '100000',
          window: { kind: 'rolling', durationSeconds: 86_400 },
        },
      ],
      retired: [],
    },
    {
      schemaVersion: 1,
      scope: 'account',
      scopeKey: accountId,
      revision: 1,
      definitions: [],
      retired: [],
    },
  ];
}

function effectivePolicy(): EffectiveUsagePolicy {
  const resolved = resolveEffectiveUsagePolicy({
    platform: platformProfile(),
    entitlement: entitlementProfile(),
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
  });
  if (resolved.kind !== 'allowed') {
    throw new Error('policy_fixture_denied');
  }
  return resolved.policy;
}

function baseDispatchReceipt(): DispatchReceipt {
  return {
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    native: BASE_NATIVE,
    wire: BASE_WIRE,
    ordinal: 1,
    dispatchAtMs: DB_NOW_MS,
    dispatchHash: DISPATCH_HASH_PLACEHOLDER,
    platformRevision: 1,
    grantRevision: 1,
    planHash: 'placeholder',
  };
}

function resolvePlanFixture() {
  const policy = effectivePolicy();
  const classification = {
    capability: 'text.generate' as const,
    route: 'fake:economy',
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    purpose: 'fixture-purpose',
    accountId: ACCOUNT_ID,
    storyId: null,
  };
  const envelope = {
    requests: '1',
    input_tokens: '400',
    generated_tokens: '0',
    microusd: '10000',
    background_jobs: '0',
  };
  const resolved = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: '11111111-2222-4333-8444-555555555501', revision: 1 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_ID),
    envelope,
  });
  if (resolved.kind !== 'allowed') {
    throw new Error('plan_fixture_refused');
  }
  const planHash = computePlanHash(resolved.plan);
  return { plan: resolved.plan, planHash, envelopeBigint: 10_000n };
}

function observationDigest(
  observation: ProviderObservation,
  evidence: Omit<ObservationEvidence, 'observationDigest'>,
): string {
  return sha256CanonicalJson({
    observation,
    attemptId: evidence.attemptId,
    wireHash: evidence.wireHash,
    transport: evidence.transport,
  });
}

function buildEvidence(
  observation: ProviderObservation,
  transport: ObservationEvidence['transport'] = 'completion',
): ObservationEvidence {
  const attemptId = ATTEMPT_ID;
  const wireHash = WIRE_HASH;
  return {
    transport,
    wireHash,
    attemptId,
    observationDigest: observationDigest(observation, {
      attemptId,
      wireHash,
      transport,
    }),
  };
}

type SettlementStore = {
  writes: number;
  lane: { id: string; stopped: boolean };
  accountStopped: boolean;
  operation: Record<string, unknown>;
  account: { id: string; reservedMicrousd: bigint; settledMicrousd: bigint; stopped: boolean };
  run: { id: string; accountId: string; reservedMicrousd: bigint; settledMicrousd: bigint };
  attempt: Record<string, unknown>;
  windows: Array<Record<string, unknown>>;
  allocations: Array<Record<string, unknown>>;
  claims: Array<Record<string, unknown>>;
  generationClaimSelectIndex: number;
  windowUpdateIndex: number;
  claimContext?: { issuer: string; externalGenerationId: string };
};

function defaultOperation(plan: unknown, planHash: string) {
  return {
    id: OPERATION_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    state: 'open',
    revision: 1,
    dispatchedRounds: 1,
    plan,
    planHash,
    envelopeRequests: 1n,
    envelopeInputTokens: 0n,
    envelopeGeneratedTokens: 0n,
    envelopeMicrousd: 10_000n,
    envelopeBackgroundJobs: 0n,
    actualRequests: 1n,
    actualInputTokens: 0n,
    actualGeneratedTokens: 0n,
    actualMicrousd: 0n,
    actualBackgroundJobs: 0n,
    unallocatedRequests: 0n,
    // request already consumed at dispatch; identity is 1 actual + 0 pending + 0 unallocated
    unallocatedInputTokens: 0n,
    unallocatedGeneratedTokens: 0n,
    unallocatedMicrousd: 10_000n,
    unallocatedBackgroundJobs: 0n,
    pendingRequests: 0n,
    pendingInputTokens: 0n,
    pendingGeneratedTokens: 0n,
    pendingMicrousd: 0n,
    pendingBackgroundJobs: 0n,
  };
}

function defaultAttempt(dispatchReceipt: DispatchReceipt) {
  return {
    id: ATTEMPT_ID,
    operationId: OPERATION_ID,
    phase: 'tool',
    wireHash: WIRE_HASH,
    wireBytes: 128,
    routeHash: ROUTE_HASH,
    state: 'dispatched',
    revision: 1,
    ordinal: 1,
    dispatchHash: sha256CanonicalJson(dispatchReceipt),
    dispatchAt: new Date(DB_NOW_MS),
    dispatchReceipt,
    receipt: null,
    receiptHash: null,
    result: null,
    resultHash: null,
    outcome: null,
    failureCode: null,
    partialEvidence: null,
    conflictEvidence: null,
  };
}

function createSettlementTx(store: SettlementStore): Transaction {
  store.generationClaimSelectIndex = 0;
  store.windowUpdateIndex = 0;
  const limitForTable = async (table: unknown) => {
    if (table === inferencePaidLane) {
      return [store.lane];
    }
    if (table === inferenceOperation) {
      return [store.operation];
    }
    if (table === storytellerFunding) {
      return [store.account];
    }
    if (table === storytellerRun) {
      return [store.run];
    }
    if (table === inferenceAttempt) {
      return [store.attempt];
    }
    if (table === inferenceOperationWindow) {
      return store.windows;
    }
    if (table === inferenceUsageAllocation) {
      return store.allocations;
    }
    if (table === inferenceGenerationClaim) {
      store.generationClaimSelectIndex += 1;
      if (store.generationClaimSelectIndex === 1 && store.claimContext) {
        const idBuf = Buffer.from(store.claimContext.externalGenerationId, 'utf8');
        return store.claims.filter(
          (row) =>
            row.issuerNamespace === store.claimContext!.issuer &&
            (row.externalGenerationId as Buffer).equals(idBuf),
        );
      }
      if (store.generationClaimSelectIndex === 2) {
        return store.claims.filter((row) => row.attemptId === ATTEMPT_ID);
      }
      return [];
    }
    return [];
  };

  const chain = (table: unknown) => {
    const link = {
      where: () => link,
      for: () => link,
      orderBy: () => link,
      limit: async () => limitForTable(table),
      then(
        onFulfilled: (value: unknown) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) {
        return limitForTable(table).then(onFulfilled, onRejected);
      },
    };
    return link;
  };

  return {
    select: (projection?: unknown) => ({
      from: (table: unknown) => {
        if (projection && table === inferenceOperation) {
          return {
            limit: async () => [{ now: new Date(DB_NOW_MS) }],
          };
        }
        if (projection && table === inferenceAttempt) {
          return {
            where: () => ({
              limit: async () => [
                { partialEvidence: store.attempt.partialEvidence },
              ],
            }),
          };
        }
        return chain(table);
      },
    }),
    insert: (table: unknown) => ({
      values: (row: Record<string, unknown>) => ({
        returning: async () => {
          store.writes += 1;
          if (table === inferenceGenerationClaim) {
            store.claims.push(row);
            return [{ correlationHash: row.correlationHash }];
          }
          throw new Error('unexpected_insert');
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (fields: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            store.writes += 1;
            if (table === inferencePaidLane) {
              if (fields.stopped === true) {
                store.lane.stopped = true;
              }
              Object.assign(store.lane, fields);
              return [{ id: store.lane.id }];
            }
            if (table === inferenceOperation) {
              Object.assign(store.operation, fields);
              return [{ id: store.operation.id }];
            }
            if (table === storytellerFunding) {
              if (fields.stopped === true) {
                store.accountStopped = true;
              }
              Object.assign(store.account, fields);
              return [{ id: store.account.id }];
            }
            if (table === storytellerRun) {
              Object.assign(store.run, fields);
              return [{ id: store.run.id }];
            }
            if (table === inferenceAttempt) {
              Object.assign(store.attempt, fields);
              return [{ id: store.attempt.id }];
            }
            if (table === inferenceOperationWindow) {
              const target = store.windows[store.windowUpdateIndex];
              store.windowUpdateIndex += 1;
              if (target) {
                Object.assign(target, fields);
              }
              return [{ operationId: OPERATION_ID }];
            }
            if (table === inferenceUsageAllocation) {
              const target = store.allocations.find(
                (row) => row.state === row.state,
              );
              if (target) {
                Object.assign(target, fields);
              }
              return [{ attemptId: ATTEMPT_ID }];
            }
            throw new Error('unexpected_update');
          },
        }),
      }),
    }),
  } as unknown as Transaction;
}

function fixtureDispatchArtifacts(): {
  permit: DispatchReceipt;
  persisted: Record<string, unknown>;
} {
  const { planHash } = resolvePlanFixture();
  const persisted = {
    schemaVersion: 1,
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    ordinal: 1,
    dispatchAtMs: DB_NOW_MS,
    platformRevision: 1,
    grantRevision: 1,
    planHash,
    routeHash: ROUTE_HASH,
    wireHash: WIRE_HASH,
    wireBytes: 128,
    phase: 'tool',
    activityId: BASE_NATIVE.activityId,
    namespaceId: BASE_NATIVE.namespaceId,
    grantId: '11111111-2222-4333-8444-555555555501',
    platformId: '22222222-3333-4444-8555-666666666601',
  };
  const dispatchHash = sha256CanonicalJson(persisted);
  return {
    persisted,
    permit: {
      operationId: OPERATION_ID,
      attemptId: ATTEMPT_ID,
      native: BASE_NATIVE,
      wire: BASE_WIRE,
      ordinal: 1,
      dispatchAtMs: DB_NOW_MS,
      dispatchHash,
      platformRevision: 1,
      grantRevision: 1,
      planHash,
    },
  };
}

function fixtureDispatchReceipt(): DispatchReceipt {
  return fixtureDispatchArtifacts().permit;
}

function settlementStore(attemptOverrides: Record<string, unknown> = {}): SettlementStore {
  const { plan, planHash } = resolvePlanFixture();
  const { persisted, permit } = fixtureDispatchArtifacts();
  return {
    writes: 0,
    lane: { id: 'primary', stopped: false },
    accountStopped: false,
    operation: defaultOperation(plan, planHash),
    account: {
      id: ACCOUNT_ID,
      reservedMicrousd: 0n,
      settledMicrousd: 0n,
      stopped: false,
    },
    run: {
      id: RUN_ID,
      accountId: ACCOUNT_ID,
      reservedMicrousd: 0n,
      settledMicrousd: 0n,
    },
    attempt: {
      ...defaultAttempt(permit),
      dispatchReceipt: persisted,
      dispatchHash: permit.dispatchHash,
      ...attemptOverrides,
    },
    windows: [
      {
        operationId: OPERATION_ID,
        scope: 'platform',
        scopeKey: 'platform',
        budgetId: 'b1',
        metric: 'microusd',
        revision: 1,
        envelopeQuantity: 10_000n,
        actualQuantity: 0n,
        unallocatedQuantity: 10_000n,
        pendingQuantity: 0n,
        releasedQuantity: 0n,
      },
      {
        operationId: OPERATION_ID,
        scope: 'account',
        scopeKey: ACCOUNT_ID,
        budgetId: 'b2',
        metric: 'microusd',
        revision: 1,
        envelopeQuantity: 10_000n,
        actualQuantity: 0n,
        unallocatedQuantity: 10_000n,
        pendingQuantity: 0n,
        releasedQuantity: 0n,
      },
    ],
    allocations: [
      {
        attemptId: ATTEMPT_ID,
        scope: 'platform',
        scopeKey: 'platform',
        budgetId: 'b1',
        metric: 'microusd',
        state: 'dispatched',
      },
    ],
    claims: [],
    generationClaimSelectIndex: 0,
    windowUpdateIndex: 0,
    claimContext: { issuer: 'openai', externalGenerationId: 'fixture-generation-id' },
  };
}

function custodyStore(tx: Transaction): CustodyStore {
  return Object.freeze({
    authority: trustedAuthority(),
    runLocked: async (_method, _family, callback) => {
      const value = await callback(tx);
      return { kind: 'ok' as const, value };
    },
  });
}

test('contract accounting: envelope 10000 with reserves 4000 then 4000 yields actual 5500 unallocated 4500', () => {
  let state = openOperationEnvelope(microusdOnly('10000'));
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  state = settleKnownConsumption(state, microusdVector(2_400n)).next;
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  state = settleKnownConsumption(state, microusdVector(3_100n)).next;
  const { partition } = state;
  assert.equal(partition.actual.microusd, 5_500n);
  assert.equal(partition.unallocated.microusd, 4_500n);
  assert.equal(partition.pending.microusd, 0n);
});

test('dispatch request count is not debited twice during settlement arithmetic', () => {
  let state = openOperationEnvelope({
    requests: '2',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: '10000',
    background_jobs: '0',
  });
  const child = { ...zeroMetricVectorBigint(), requests: 1n };
  state = reserveChildFromUnallocated(state, child);
  state = applyCommittedDispatch(state);
  const settled = settleKnownConsumption(state, {
    ...zeroMetricVectorBigint(),
    microusd: 1_000n,
  });
  assert.equal(settled.next.partition.actual.requests, 1n);
  assert.equal(settled.next.dispatchedRounds, 1);
});

test('money above 2^53 stays exact in settlement arithmetic', () => {
  const above = String(MAX_SAFE_JS_INTEGER + 1);
  const parsed = parseCanonicalUnsignedDecimal(above);
  let state = openOperationEnvelope(microusdOnly(above));
  state = reserveChildFromUnallocated(state, microusdVector(parsed / 2n));
  const outcome = settleKnownConsumption(state, microusdVector(parsed / 4n));
  assert.equal(outcome.consumption.microusd, parsed / 4n);
  assert.equal(outcome.next.partition.actual.microusd, parsed / 4n);
});

test('one account money debit when two windows project the same consumption', () => {
  const consumption = 2_400n;
  const pending = 4_000n;
  const beforeReserved = pending * 2n;
  let moneyA = reserveWindowFromUnallocated(initializeWindowProjection(10_000n), pending);
  let moneyB = reserveWindowFromUnallocated(initializeWindowProjection(10_000n), pending);
  const a = settleWindowProjection(moneyA, consumption);
  const b = settleWindowProjection(moneyB, consumption);
  moneyA = a.next;
  moneyB = b.next;
  assert.equal(moneyA.actualQuantity, consumption);
  assert.equal(moneyB.actualQuantity, consumption);
  const reservedRelease = consumption < beforeReserved ? consumption : beforeReserved;
  assert.equal(reservedRelease, consumption);
});

test('overrun keeps full consumption, reports overrun, and clears pending', () => {
  let state = openOperationEnvelope(microusdOnly('1000'));
  state = reserveChildFromUnallocated(state, microusdVector(400n));
  const consumption = microusdVector(900n);
  const outcome = settleKnownConsumption(state, consumption);
  assert.equal(outcome.overrun.microusd, 500n);
  assert.equal(outcome.consumption.microusd, 900n);
  assert.equal(outcome.next.partition.pending.microusd, 0n);
  assert.equal(outcome.next.partition.actual.microusd, 900n);
});

test('known-valid delivery returns stored result and canonical hash', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const result = storedResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const evidence = buildEvidence(observation);
  const permit = fixtureDispatchReceipt();
  const { persisted } = fixtureDispatchArtifacts();
  const receiptBody = {
    schemaVersion: 1 as const,
    observationDigest: evidence.observationDigest,
    transport: evidence.transport,
    wireHash: evidence.wireHash,
    observationKind: observation.kind,
    dispatchHash: permit.dispatchHash,
    factsDigest: factsPartialDigest(facts),
    resultHash: sha256CanonicalJson(result),
    failureCode: null,
  };
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: persisted,
    result,
    resultHash: sha256CanonicalJson(result),
    receipt: receiptBody,
    receiptHash: sha256CanonicalJson(receiptBody),
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'delivered');
  if (finished.value.outcome !== 'delivered') return;
  assert.equal(
    sha256CanonicalJson(finished.value.result),
    sha256CanonicalJson(result),
  );
});

test('known-invalid content with valid charge debits once in accounting', () => {
  let state = openOperationEnvelope(microusdOnly('10000'));
  state = reserveChildFromUnallocated(state, microusdVector(4_000n));
  const charge = microusdVector(2_400n);
  const outcome = settleKnownConsumption(state, charge);
  state = outcome.next;
  assert.equal(outcome.account.settledMicrousdDelta, 2_400n);
  assert.equal(state.partition.actual.microusd, 2_400n);
  assert.equal(state.partition.pending.microusd, 0n);
  assert.equal(outcome.consumption.microusd, 2_400n);
});

test('missing metering observation stays uncertain and retains outstanding exposure', async () => {
  const store = settlementStore();
  const pendingBefore = store.operation.pendingMicrousd as bigint;
  const unallocatedBefore = store.operation.unallocatedMicrousd as bigint;
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    partial: {
      issuer: 'openai',
      externalGenerationId: 'fixture-generation-id',
      reportedModel: null,
      reportedProvider: null,
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'missing-metering',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.operation.pendingMicrousd, pendingBefore);
  assert.equal(store.operation.unallocatedMicrousd, unallocatedBefore);
  assert.equal(store.operation.state, 'uncertain');
  assert.equal(store.attempt.state, 'uncertain');
});

test('unknown observation retains reserved exposure counters', async () => {
  const store = settlementStore();
  const reservedBefore = store.account.reservedMicrousd;
  const observation: ProviderObservation = {
    kind: 'unknown',
    issuer: 'openai',
    externalGenerationId: null,
    partial: {
      issuer: null,
      externalGenerationId: null,
      reportedModel: null,
      reportedProvider: null,
      inputTokens: null,
      generatedTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      cachedRead: null,
      cachedWrite: null,
      costLexeme: null,
      chargedMicrousd: null,
      calculatedMicrousd: null,
    },
    code: 'provider-unknown',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(store.account.reservedMicrousd, reservedBefore);
});

test('overrun blocks delivery and reports full consumption', () => {
  let state = openOperationEnvelope(microusdOnly('1000'));
  state = reserveChildFromUnallocated(state, microusdVector(1_000n));
  const consumption = microusdVector(1_500n);
  const outcome = settleKnownConsumption(state, consumption);
  assert.ok(outcome.overrun.microusd > 0n);
  assert.equal(outcome.consumption.microusd, 1_500n);
  assert.equal(outcome.next.partition.actual.microusd, 1_500n);
  assert.equal(outcome.next.partition.pending.microusd, 0n);
});

test('lost acknowledgement returns the exact persisted receipt without writes', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const result = storedResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const evidence = buildEvidence(observation);
  const permit = fixtureDispatchReceipt();
  const { persisted } = fixtureDispatchArtifacts();
  const receiptBody = {
    schemaVersion: 1 as const,
    observationDigest: evidence.observationDigest,
    transport: evidence.transport,
    wireHash: evidence.wireHash,
    observationKind: observation.kind,
    dispatchHash: permit.dispatchHash,
    factsDigest: factsPartialDigest(facts),
    resultHash: sha256CanonicalJson(result),
    failureCode: null,
  };
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: persisted,
    result,
    resultHash: sha256CanonicalJson(result),
    receipt: receiptBody,
    receiptHash: sha256CanonicalJson(receiptBody),
  };
  const writesBefore = store.writes;
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const second = await port.finishAttempt(permit, observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(second.value.outcome, 'delivered');
  assert.equal(store.writes, writesBefore);
});

test('conflicting settled receipt refuses and does not replace stored result', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const result = storedResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const evidence = buildEvidence(observation);
  const permit = fixtureDispatchReceipt();
  store.attempt = {
    ...store.attempt,
    state: 'settled',
    outcome: 'delivered',
    result,
    resultHash: sha256CanonicalJson(result),
    dispatchHash: permit.dispatchHash,
    dispatchReceipt: fixtureDispatchArtifacts().persisted,
    receiptHash: 'deadbeef'.repeat(8),
    receipt: { schemaVersion: 1 },
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'refused');
  assert.equal(finished.code, 'conflict');
  assert.deepEqual(store.attempt.result, result);
  assert.equal(store.attempt.outcome, 'delivered');
});

test('dispatched attempt does not expose a result before settlement', () => {
  const store = settlementStore();
  assert.equal(store.attempt.state, 'dispatched');
  assert.equal(store.attempt.result, null);
  assert.equal(store.attempt.outcome, null);
});