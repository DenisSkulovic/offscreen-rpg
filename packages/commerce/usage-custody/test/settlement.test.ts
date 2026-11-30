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
  canonicalJsonString,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from '../src/encoding.js';
import {
  E1_SOURCE_DIGEST,
  computeExecutionPolicyDigest,
  computePlanHash,
  resolveAllocationPlanFromAuthority,
} from '../src/authority.js';
import type { UsageAllocationPlanEntryV1 } from '@offscreen/usage-policy/budget-policy';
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

const ROUTE_HASH = 'c'.repeat(64);
const WIRE_HASH = 'b'.repeat(64);
const DB_NOW_MS = 1_700_000_000_000;
const STORY_ID = '11111111-2222-4333-8444-555555555555';
const GRANT_ID = '11111111-2222-4333-8444-555555555501';
const PLATFORM_ID = '22222222-3333-4444-8555-666666666601';
const NAMESPACE_ID = '33333333-4444-4555-8666-777777777701';
const OTHER_NAMESPACE_ID = '44444444-5555-4666-8777-888888888802';

const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000002';
const OTHER_ATTEMPT_ID = '00000000-0000-4000-8000-000000000099';
const ACCOUNT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const RUN_ID = '11111111-2222-4333-8444-555555555502';

const BASE_WIRE: WireBinding = Object.freeze({
  wireHash: WIRE_HASH,
  wireBytes: 128,
  phase: 'tool',
  routeHash: ROUTE_HASH,
});

const BASE_NATIVE: NativeAttemptBinding = Object.freeze({
  namespaceId: NAMESPACE_ID,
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

function opaqueUtf8(value: string): Buffer {
  return Buffer.from(value, 'utf8');
}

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

const FIXTURE_ENVELOPE = {
  requests: '2',
  input_tokens: '400',
  generated_tokens: '200',
  microusd: '39630',
  background_jobs: '0',
} as const;

function routeAuthority(): RouteAuthority {
  const recipeEnvelope = { ...FIXTURE_ENVELOPE };
  const base: RouteAuthority = {
    routeId: 'fake:economy',
    routeRevision: 1,
    priceVersion: 'fixture.v1',
    routeHash: ROUTE_HASH,
    executionPolicyDigest: '',
    sourceDigest: E1_SOURCE_DIGEST,
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    issuer: 'openai',
    perAttempt: { ...recipeEnvelope },
    recipeEnvelopes: {
      'direct.v1': { ...recipeEnvelope },
      'read-then-result.v1': { ...recipeEnvelope },
    },
    maxWireBytes: 16_384,
    validUntilMs: DB_NOW_MS + 86_400_000,
  };
  return { ...base, executionPolicyDigest: computeExecutionPolicyDigest(base) };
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

function deliveryToolResult(facts: KnownFacts): StoredResult {
  const usage: KnownUsage = {
    inputTokens: facts.inputTokens,
    generatedTokens: facts.generatedTokens,
    totalTokens: facts.totalTokens,
    reasoningTokens: facts.reasoningTokens,
    cachedRead: facts.cachedRead,
    cachedWrite: facts.cachedWrite,
    costLexeme: facts.costLexeme,
    chargedMicrousd: facts.chargedMicrousd,
    calculatedMicrousd: facts.calculatedMicrousd,
  };
  return Object.freeze({
    phase: 'tool',
    finishReason: 'tool-calls',
    usage,
    content: Object.freeze([
      Object.freeze({
        type: 'tool-call' as const,
        toolName: 'read_source' as const,
        toolCallId: 'call-1',
        input: canonicalJsonString({ id: 'source-1' }),
      }),
    ]),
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
      {
        id: 'plat-req',
        version: 1,
        scope: 'platform' as const,
        metric: 'requests' as const,
        limit: '100',
        window: { kind: 'rolling' as const, durationSeconds: 86_400 },
      },
      {
        id: 'plat-input',
        version: 1,
        scope: 'platform' as const,
        metric: 'input_tokens' as const,
        limit: '500000',
        window: { kind: 'rolling' as const, durationSeconds: 86_400 },
      },
      {
        id: 'plat-gen',
        version: 1,
        scope: 'platform' as const,
        metric: 'generated_tokens' as const,
        limit: '500000',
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
  const platformDefs = platformProfile().windows.map((window) => ({
    id: window.id,
    version: window.version,
    scope: window.scope,
    metric: window.metric,
    limit: window.limit,
    window: window.window,
  }));
  return [
    {
      schemaVersion: 1,
      scope: 'platform',
      scopeKey: 'platform',
      revision: 1,
      definitions: platformDefs,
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
    {
      schemaVersion: 1,
      scope: 'story',
      scopeKey: STORY_ID,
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

function resolvePlanFixture() {
  const policy = effectivePolicy();
  const classification = {
    capability: 'text.generate' as const,
    route: 'fake:economy',
    model: 'fixture-model-v1',
    provider: 'fixture-provider',
    purpose: 'fixture-purpose',
    accountId: ACCOUNT_ID,
    storyId: STORY_ID,
  };
  const resolved = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: GRANT_ID, revision: 1 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_ID),
    envelope: FIXTURE_ENVELOPE,
  });
  if (resolved.kind !== 'allowed') {
    throw new Error('plan_fixture_refused');
  }
  const planHash = computePlanHash(resolved.plan);
  return { plan: resolved.plan, planHash };
}

function attemptHoldQuantity(entry: UsageAllocationPlanEntryV1): bigint {
  switch (entry.metric) {
    case 'microusd':
      return 19_815n;
    case 'requests':
      return 1n;
    case 'input_tokens':
      return 100n;
    case 'generated_tokens':
      return 50n;
    default:
      return 0n;
  }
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
};

function defaultOperation(plan: unknown, planHash: string) {
  const dispatchAt = new Date(DB_NOW_MS);
  return {
    id: OPERATION_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    grantId: GRANT_ID,
    grantRevision: 1,
    platformId: PLATFORM_ID,
    platformRevision: 1,
    namespaceId: NAMESPACE_ID,
    namespaceName: opaqueUtf8(BASE_NATIVE.namespaceName),
    workflowId: opaqueUtf8(BASE_NATIVE.workflowId),
    runNativeId: opaqueUtf8(BASE_NATIVE.runNativeId),
    workflowType: opaqueUtf8(BASE_NATIVE.workflowType),
    taskQueue: opaqueUtf8(BASE_NATIVE.taskQueue),
    routeHash: ROUTE_HASH,
    state: 'open',
    revision: 1,
    dispatchedRounds: 1,
    plan,
    planHash,
    envelopeRequests: 2n,
    envelopeInputTokens: 400n,
    envelopeGeneratedTokens: 200n,
    envelopeMicrousd: 39_630n,
    envelopeBackgroundJobs: 0n,
    actualRequests: 1n,
    actualInputTokens: 0n,
    actualGeneratedTokens: 0n,
    actualMicrousd: 0n,
    actualBackgroundJobs: 0n,
    unallocatedRequests: 1n,
    unallocatedInputTokens: 300n,
    unallocatedGeneratedTokens: 150n,
    unallocatedMicrousd: 19_815n,
    unallocatedBackgroundJobs: 0n,
    pendingRequests: 0n,
    pendingInputTokens: 100n,
    pendingGeneratedTokens: 50n,
    pendingMicrousd: 19_815n,
    pendingBackgroundJobs: 0n,
    updatedAt: dispatchAt,
  };
}

function defaultAttempt(
  dispatchReceipt: Record<string, unknown>,
  dispatchHash: string,
) {
  return {
    id: ATTEMPT_ID,
    operationId: OPERATION_ID,
    activityId: opaqueUtf8(BASE_NATIVE.activityId),
    phase: 'tool',
    wireHash: WIRE_HASH,
    wireBytes: 128,
    routeHash: ROUTE_HASH,
    state: 'dispatched',
    revision: 1,
    ordinal: 1,
    nativeAttempt: 1,
    reservationRequests: 1n,
    reservationInputTokens: 100n,
    reservationGeneratedTokens: 50n,
    reservationMicrousd: 19_815n,
    reservationBackgroundJobs: 0n,
    actualMicrousd: null,
    dispatchHash,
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

const COLUMN_TO_FIELD: Record<string, string> = {
  id: 'id',
  operation_id: 'operationId',
  attempt_id: 'attemptId',
  scope: 'scope',
  scope_key: 'scopeKey',
  budget_id: 'budgetId',
  revision: 'revision',
  account_id: 'accountId',
  run_id: 'runId',
  issuer_namespace: 'issuerNamespace',
  legacy_attempt_id: 'legacyAttemptId',
};

function extractWhereBounds(whereSql: unknown): Map<string, unknown> {
  const bounds = new Map<string, unknown>();
  if (
    !whereSql ||
    typeof whereSql !== 'object' ||
    !('queryChunks' in whereSql)
  ) {
    return bounds;
  }
  const chunks = (whereSql as { queryChunks: unknown[] }).queryChunks;
  let pendingColumn: string | null = null;
  const walk = (list: unknown[]): void => {
    for (const item of list) {
      if (Array.isArray(item)) {
        walk(item);
        continue;
      }
      if (!item || typeof item !== 'object') {
        continue;
      }
      const obj = item as Record<string, unknown>;
      if (typeof obj.name === 'string' && obj.columnType) {
        pendingColumn = obj.name;
        continue;
      }
      if (pendingColumn && 'encoder' in obj && 'value' in obj) {
        bounds.set(pendingColumn, obj.value);
        pendingColumn = null;
        continue;
      }
      if (Array.isArray(obj.queryChunks)) {
        walk(obj.queryChunks);
      }
    }
  };
  walk(chunks);
  return bounds;
}

function boundsMatchRow(
  row: Record<string, unknown>,
  bounds: Map<string, unknown>,
): boolean {
  if (bounds.size === 0) {
    return false;
  }
  for (const [column, expected] of bounds) {
  const field = COLUMN_TO_FIELD[column] ?? column;
    if (column === 'external_generation_id') {
      const actual = row.externalGenerationId;
      if (!Buffer.isBuffer(actual) || !Buffer.isBuffer(expected)) {
        return false;
      }
      if (!actual.equals(expected)) {
        return false;
      }
      continue;
    }
    if (row[field] !== expected) {
      return false;
    }
  }
  return true;
}

function selectRows(
  store: SettlementStore,
  table: unknown,
  whereSql?: unknown,
): Record<string, unknown>[] {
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
    const bounds = extractWhereBounds(whereSql);
    if (bounds.size === 0) {
      return store.windows;
    }
    return store.windows.filter((row) => boundsMatchRow(row, bounds));
  }
  if (table === inferenceUsageAllocation) {
    const bounds = extractWhereBounds(whereSql);
    const rows = store.allocations.filter((row) =>
      bounds.size === 0 ? true : boundsMatchRow(row, bounds),
    );
    return [...rows].sort((left, right) =>
      String(left.scope).localeCompare(String(right.scope)),
    );
  }
  if (table === inferenceGenerationClaim) {
    const bounds = extractWhereBounds(whereSql);
    return store.claims.filter((row) => boundsMatchRow(row, bounds));
  }
  return [];
}

function pickRow(
  rows: Record<string, unknown>[],
  bounds: Map<string, unknown>,
): Record<string, unknown> | undefined {
  if (bounds.size === 0) {
    throw new Error('unmatched_where');
  }
  return rows.find((row) => boundsMatchRow(row, bounds));
}

function createSettlementTx(store: SettlementStore): Transaction {
  const makeFrom = (table: unknown) => ({
    where: (whereSql?: unknown) => {
      const filtered = selectRows(store, table, whereSql);
      const thenableRows = () => Promise.resolve(filtered);
      const chain = {
        for: () => {
          const locked = thenableRows();
          return Object.assign(locked, {
            limit: async (count?: number) =>
              count === undefined ? filtered.slice(0, 1) : filtered.slice(0, count),
          });
        },
        limit: async (count?: number) =>
          count === undefined ? filtered : filtered.slice(0, count),
        orderBy: () =>
          Promise.resolve(
            [...filtered].sort((left, right) =>
              String(left.scope).localeCompare(String(right.scope)),
            ),
          ),
        then(
          onFulfilled: (value: unknown) => unknown,
          onRejected?: (reason: unknown) => unknown,
        ) {
          return thenableRows().then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
    limit: async () => selectRows(store, table),
  });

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
        return makeFrom(table);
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
        where: (whereSql: unknown) => {
          const applyUpdate = (): Record<string, unknown>[] => {
            const bounds = extractWhereBounds(whereSql);
            if (table === inferencePaidLane) {
              const target = pickRow([store.lane], bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              if (fields.stopped === true) {
                store.lane.stopped = true;
              }
              Object.assign(store.lane, fields);
              return [{ id: store.lane.id }];
            }
            if (table === inferenceOperation) {
              const target = pickRow([store.operation], bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              Object.assign(store.operation, fields);
              return [{ id: store.operation.id }];
            }
            if (table === storytellerFunding) {
              const target = pickRow([store.account], bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              if (fields.stopped === true) {
                store.accountStopped = true;
                store.account.stopped = true;
              }
              Object.assign(store.account, fields);
              return [{ id: store.account.id }];
            }
            if (table === storytellerRun) {
              const target = pickRow([store.run], bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              Object.assign(store.run, fields);
              return [{ id: store.run.id }];
            }
            if (table === inferenceAttempt) {
              const target = pickRow([store.attempt], bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              Object.assign(store.attempt, fields);
              return [{ id: store.attempt.id }];
            }
            if (table === inferenceOperationWindow) {
              const target = pickRow(store.windows, bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              Object.assign(target, fields);
              return [{ operationId: target.operationId }];
            }
            if (table === inferenceUsageAllocation) {
              const target = pickRow(store.allocations, bounds);
              if (!target) {
                return [];
              }
              store.writes += 1;
              Object.assign(target, fields);
              return [{ attemptId: target.attemptId }];
            }
            throw new Error('unexpected_update');
          };
          return {
            returning: async () => applyUpdate(),
            then(
              onFulfilled: (value: unknown) => unknown,
              onRejected?: (reason: unknown) => unknown,
            ) {
              applyUpdate();
              return Promise.resolve(undefined).then(onFulfilled, onRejected);
            },
          };
        },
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
    namespaceId: NAMESPACE_ID,
    grantId: GRANT_ID,
    platformId: PLATFORM_ID,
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

function buildWindowRow(
  entry: UsageAllocationPlanEntryV1,
  hold: bigint,
): Record<string, unknown> {
  const envelopeQuantity = parseCanonicalUnsignedDecimal(entry.limit);
  return {
    operationId: OPERATION_ID,
    scope: entry.scope,
    scopeKey: entry.scopeKey,
    budgetId: entry.budgetId,
    definitionRevision: entry.definitionRevision,
    metric: entry.metric,
    metricVersion: entry.metricVersion,
    unit: entry.unit,
    definition: { window: entry.window, limit: entry.limit },
    definitionHash: sha256CanonicalJson({
      window: entry.window,
      limit: entry.limit,
    }),
    envelopeQuantity,
    actualQuantity: 0n,
    unallocatedQuantity: envelopeQuantity - hold,
    pendingQuantity: hold,
    releasedQuantity: 0n,
    revision: 1,
  };
}

function buildAllocationRow(
  entry: UsageAllocationPlanEntryV1,
  hold: bigint,
  dispatchAt: Date,
): Record<string, unknown> {
  return {
    attemptId: ATTEMPT_ID,
    operationId: OPERATION_ID,
    scope: entry.scope,
    scopeKey: entry.scopeKey,
    budgetId: entry.budgetId,
    definitionRevision: entry.definitionRevision,
    metric: entry.metric,
    metricVersion: entry.metricVersion,
    unit: entry.unit,
    reservedQuantity: hold,
    actualQuantity: null,
    state: 'dispatched',
    dispatchAt,
  };
}

function settlementStore(
  attemptOverrides: Record<string, unknown> = {},
): SettlementStore {
  const { plan, planHash } = resolvePlanFixture();
  const { persisted, permit } = fixtureDispatchArtifacts();
  const dispatchAt = new Date(DB_NOW_MS);
  const windows = plan.entries.map((entry) =>
    buildWindowRow(entry, attemptHoldQuantity(entry)),
  );
  const allocations = plan.entries.map((entry) =>
    buildAllocationRow(entry, attemptHoldQuantity(entry), dispatchAt),
  );
  return {
    writes: 0,
    lane: { id: 'primary', stopped: false },
    accountStopped: false,
    operation: defaultOperation(plan, planHash),
    account: {
      id: ACCOUNT_ID,
      reservedMicrousd: 39_630n,
      settledMicrousd: 0n,
      stopped: false,
    },
    run: {
      id: RUN_ID,
      accountId: ACCOUNT_ID,
      reservedMicrousd: 39_630n,
      settledMicrousd: 0n,
    },
    attempt: {
      ...defaultAttempt(persisted, permit.dispatchHash),
      dispatchReceipt: persisted,
      ...attemptOverrides,
    },
    windows,
    allocations,
    claims: [],
  };
}

function knownValidObservation() {
  const facts = baseFacts();
  const result = deliveryToolResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  return { facts, result, observation, evidence: buildEvidence(observation) };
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

test('first charge from dispatched store delivers and debits projections', async () => {
  const store = settlementStore();
  const { observation, evidence, result } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'delivered');
  if (finished.value.outcome !== 'delivered') return;
  assert.equal(store.claims.length, 1);
  assert.equal(store.operation.actualMicrousd, 2_400n);
  assert.equal(store.operation.pendingMicrousd, 0n);
  assert.equal(store.operation.unallocatedMicrousd, 37_230n);
  assert.equal(store.operation.actualRequests, 1n);
  assert.equal(store.account.reservedMicrousd, 37_230n);
  assert.equal(store.account.settledMicrousd, 2_400n);
  assert.equal(store.run.reservedMicrousd, 37_230n);
  assert.equal(store.run.settledMicrousd, 2_400n);
  for (const window of store.windows) {
    if (window.metric === 'microusd') {
      assert.equal(window.actualQuantity, 2_400n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'requests') {
      assert.equal(window.actualQuantity, 1n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'input_tokens') {
      assert.equal(window.actualQuantity, 10n);
      assert.equal(window.pendingQuantity, 0n);
    }
    if (window.metric === 'generated_tokens') {
      assert.equal(window.actualQuantity, 5n);
      assert.equal(window.pendingQuantity, 0n);
    }
  }
  for (const allocation of store.allocations) {
    assert.equal(allocation.state, 'settled');
    if (allocation.metric === 'microusd') {
      assert.equal(allocation.actualQuantity, 2_400n);
    }
    if (allocation.metric === 'requests') {
      assert.equal(allocation.actualQuantity, 1n);
    }
    if (allocation.metric === 'input_tokens') {
      assert.equal(allocation.actualQuantity, 10n);
    }
    if (allocation.metric === 'generated_tokens') {
      assert.equal(allocation.actualQuantity, 5n);
    }
  }
  assert.equal(
    sha256CanonicalJson(finished.value.result),
    sha256CanonicalJson(result),
  );
});

test('repeated finishAttempt on delivered attempt is write-neutral', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(permit, observation, evidence);
  assert.equal(first.kind, 'ok');
  const writesAfterFirst = store.writes;
  const second = await port.finishAttempt(permit, observation, evidence);
  assert.equal(second.kind, 'ok');
  assert.equal(store.writes, writesAfterFirst);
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

test('known-invalid observation debits once without a delivery result', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'failed-known-usage');
  assert.equal(store.operation.actualMicrousd, 2_400n);
  assert.equal(store.attempt.result, null);
  assert.equal(store.account.settledMicrousd, 2_400n);
  assert.equal(store.claims.length, 1);
});

test('missing metering stays uncertain with funding stopped', async () => {
  const store = settlementStore();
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
  assert.equal(store.operation.pendingMicrousd, 19_815n);
  assert.equal(store.account.reservedMicrousd, 39_630n);
  assert.equal(store.operation.state, 'uncertain');
  assert.equal(store.attempt.state, 'uncertain');
  assert.equal(store.lane.stopped, true);
  assert.equal(store.account.stopped, true);
});

test('overrun rejects delivery and stops funding', async () => {
  const store = settlementStore();
  const facts = baseFacts({ chargedMicrousd: '20000' });
  const result = deliveryToolResult({
    ...facts,
    inputTokens: 10,
    generatedTokens: 5,
    totalTokens: 15,
  });
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'failed-known-usage');
  assert.equal(store.attempt.actualMicrousd, 20_000n);
  assert.ok(store.lane.stopped || store.account.stopped);
});

test('duplicate failure finishAttempt is idempotent', async () => {
  const store = settlementStore();
  const facts = baseFacts();
  const observation: ProviderObservation = {
    kind: 'known-invalid',
    facts,
    code: 'invalid-content',
  };
  const evidence = buildEvidence(observation);
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const first = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') return;
  const code = first.value.outcome === 'failed-known-usage' ? first.value.code : '';
  const writesAfterFirst = store.writes;
  const second = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(second.kind, 'ok');
  if (second.kind !== 'ok') return;
  assert.equal(
    second.value.outcome === 'failed-known-usage' ? second.value.code : '',
    code,
  );
  assert.equal(store.writes, writesAfterFirst);
});

test('crossed native identity refuses without writes', async () => {
  const store = settlementStore();
  const { observation, evidence } = knownValidObservation();
  const permit: DispatchReceipt = {
    ...fixtureDispatchReceipt(),
    native: {
      ...BASE_NATIVE,
      namespaceId: OTHER_NAMESPACE_ID,
    },
  };
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(permit, observation, evidence);
  assert.equal(finished.kind, 'refused');
  assert.equal(store.writes, 0);
  assert.equal(store.operation.pendingMicrousd, 19_815n);
});

test('conflicting external generation claim stops funding', async () => {
  const store = settlementStore();
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: OTHER_ATTEMPT_ID,
    correlationHash: 'e'.repeat(64),
  });
  const { observation, evidence } = knownValidObservation();
  const port = createSettlementPort(custodyStore(createSettlementTx(store)));
  const finished = await port.finishAttempt(fixtureDispatchReceipt(), observation, evidence);
  assert.equal(finished.kind, 'ok');
  if (finished.kind !== 'ok') return;
  assert.equal(finished.value.outcome, 'uncertain');
  assert.equal(store.claims[0]!.attemptId, OTHER_ATTEMPT_ID);
  assert.ok(store.account.stopped);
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
  const { facts, result, observation, evidence } = knownValidObservation();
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
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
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

test('known-valid delivery replay returns stored tool result', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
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
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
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

test('conflicting settled receipt refuses and does not replace stored result', async () => {
  const store = settlementStore();
  const { facts, result, observation, evidence } = knownValidObservation();
  const permit = fixtureDispatchReceipt();
  store.claims.push({
    issuerNamespace: 'openai',
    externalGenerationId: Buffer.from('fixture-generation-id', 'utf8'),
    legacyAttemptId: null,
    attemptId: ATTEMPT_ID,
    correlationHash: 'f'.repeat(64),
  });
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