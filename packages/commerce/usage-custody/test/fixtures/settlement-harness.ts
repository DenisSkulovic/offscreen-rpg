import { AffectedRowConflictError, type Transaction } from '@offscreen/db';
import type { BudgetScopeSnapshotV1 } from '@offscreen/usage-policy/budget-policy';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import { resolveEffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy-resolution';
import {
  parseStorytellerCurrentOwnerGrantRow,
  parseStorytellerCurrentPlatformPolicyRow,
} from '@offscreen/usage-policy/dispatch-authority-policy';
import { story } from '@offscreen/story-persistence/stories';
import { generation as legacyGeneration } from '@offscreen/story-persistence/generations';
import {
  storytellerAttempt,
  storytellerCurrentOwnerGrant,
  storytellerCurrentPlatformPolicy,
  storytellerOperation as legacyStorytellerOperation,
} from '@offscreen/story-persistence/storyteller';
import type {
  LegacyFactEvidence,
  KnownFacts,
  KnownUsage,
  NativeAttemptBinding,
  ObservationEvidence,
  PartialFacts,
  ProviderObservation,
  ReservedAttempt,
  Result,
  RouteAuthority,
  StoredResult,
  TrustedAuthority,
  WireBinding,
} from '../../src/contracts.js';
import {
  zeroMetricVectorBigint,
} from '../../src/accounting/accounting.js';
import {
  canonicalJsonString,
  parseCanonicalUnsignedDecimal,
  sha256CanonicalJson,
} from '../../src/encoding.js';
import {
  E1_SOURCE_DIGEST,
  buildGrantApprovalTuple,
  computeExecutionPolicyDigest,
  computeGrantApprovalHash,
  computePlanHash,
  resolveAllocationPlanFromAuthority,
} from '../../src/authority/authority.js';
import type { ReserveHandle } from '../../src/execution/attempts.js';
import { digestLegacyRow, type LegacyRowFacts } from '../../src/history/legacy-cutover.js';
import { computeScopeSnapshotHash } from '../../src/authority/scope-policies.js';
import type { UsageAllocationPlanEntryV1 } from '@offscreen/usage-policy/budget-policy';
import type { DispatchReceipt } from '../../src/execution/permits.js';
import {
  inferenceGenerationClaim,
  inferenceOperationWindow,
  inferenceUsageAllocation,
} from '../../src/schema/allocations.js';
import {
  inferenceAttempt,
  inferenceOperation,
} from '../../src/schema/operations.js';
import {
  inferenceGrantBinding,
  inferencePaidLane,
  usageBudgetScopeCurrent,
  usageBudgetScopeRevision,
} from '../../src/schema/authority.js';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type { CustodyStore } from '../../src/persistence/storage.js';

export const ROUTE_HASH = 'c'.repeat(64);
export const WIRE_HASH = 'b'.repeat(64);
export const DB_NOW_MS = 1_700_000_000_000;
export const STORY_ID = '11111111-2222-4333-8444-555555555555';
export const GRANT_ID = '11111111-2222-4333-8444-555555555501';
export const PLATFORM_ID = '22222222-3333-4444-8555-666666666601';
export const NAMESPACE_ID = '33333333-4444-4555-8666-777777777701';
export const OTHER_NAMESPACE_ID = '44444444-5555-4666-8777-888888888802';

export const OPERATION_ID = '00000000-0000-4000-8000-000000000001';
export const ATTEMPT_ID = '00000000-0000-4000-8000-000000000002';
export const OTHER_ATTEMPT_ID = '00000000-0000-4000-8000-000000000099';
export const ACCOUNT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
export const RUN_ID = '11111111-2222-4333-8444-555555555502';
export const OWNER_ID = 'owner-fixture-user';
export const PURPOSE = 'fixture-purpose';
export const GRANT_ISSUER = 'fixture-issuer';
export const FIXTURE_ACTIVATION = {
  runId: RUN_ID,
  sourceSha: 'fixture-source-sha-0123456789abcdef',
  verifiedEvidenceDigest: 'dd'.repeat(32),
} as const;

export const BASE_WIRE: WireBinding = Object.freeze({
  wireHash: WIRE_HASH,
  wireBytes: 128,
  phase: 'tool',
  routeHash: ROUTE_HASH,
});

export const BASE_NATIVE: NativeAttemptBinding = Object.freeze({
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

export function opaqueUtf8(value: string): Buffer {
  return Buffer.from(value, 'utf8');
}

export function microusdOnly(amount: string) {
  return {
    requests: '0',
    input_tokens: '0',
    generated_tokens: '0',
    microusd: amount,
    background_jobs: '0',
  };
}

export function microusdVector(amount: bigint) {
  return { ...zeroMetricVectorBigint(), microusd: amount };
}

export const FIXTURE_ENVELOPE = {
  requests: '2',
  input_tokens: '400',
  generated_tokens: '200',
  microusd: '39630',
  background_jobs: '0',
} as const;

export function routeAuthority(): RouteAuthority {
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

export function trustedAuthority(): TrustedAuthority {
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
    verifyLegacyFact: () => ({ kind: 'unproved' }),
  };
}

export function baseUsage(overrides: Partial<KnownUsage> = {}): KnownUsage {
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

export function baseFacts(overrides: Partial<KnownFacts> = {}): KnownFacts {
  return {
    ...baseUsage(),
    issuer: 'openai',
    externalGenerationId: 'fixture-generation-id',
    reportedModel: 'fixture-model-v1',
    reportedProvider: 'fixture-provider',
    ...overrides,
  };
}

export function factsPartialDigest(facts: KnownFacts): string {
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

export function deliveryToolResult(facts: KnownFacts): StoredResult {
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

export const ROUTE_ID = 'fake:economy';

export function platformProfile() {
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

export function entitlementProfile() {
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

export function snapshotsForAccount(accountId: string): BudgetScopeSnapshotV1[] {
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

export function effectivePolicy(): EffectiveUsagePolicy {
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

export function resolvePlanFixture() {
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

export function attemptHoldQuantity(entry: UsageAllocationPlanEntryV1): bigint {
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

export function observationDigest(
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

export function buildEvidence(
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

export type SettlementStore = {
  writes: number;
  lane: Record<string, unknown>;
  accountStopped: boolean;
  operation: Record<string, unknown>;
  account: { id: string; reservedMicrousd: bigint; settledMicrousd: bigint; stopped: boolean };
  run: Record<string, unknown>;
  attempt: Record<string, unknown>;
  windows: Array<Record<string, unknown>>;
  allocations: Array<Record<string, unknown>>;
  claims: Array<Record<string, unknown>>;
  grantBinding: Record<string, unknown> | null;
  platformPolicies: Array<Record<string, unknown>>;
  ownerGrants: Array<Record<string, unknown>>;
  scopeCurrents: Array<Record<string, unknown>>;
  scopeRevisions: Array<Record<string, unknown>>;
  storyRow: { id: string; ownerId: string } | null;
  legacyAttempts: Array<Record<string, unknown>>;
  /** Optional predicate-aware additions (admission/history tests). */
  clock?: Array<number | Date | string | null>;
  /** When true the DB clock sequence is exact: an exhausted sequence throws (no default instant). */
  clockStrict?: boolean;
  clockReads?: number;
  operationAbsent?: boolean;
  /** Additional inference_operation rows (e.g. a foreign active operation). Single-operation behavior is unchanged when absent/empty. */
  extraOperations?: Array<Record<string, unknown>>;
  newAttempts?: Array<{ attempt: Record<string, unknown>; operation: Record<string, unknown> }>;
  legacyGenerations?: Array<Record<string, unknown>>;
  legacyOperations?: Array<Record<string, unknown>>;
};

export function defaultOperation(plan: unknown, planHash: string) {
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
    routeId: ROUTE_ID,
    routeRevision: 1,
    ownerId: OWNER_ID,
    storyId: STORY_ID,
    purpose: PURPOSE,
    recipeId: 'direct.v1',
    authorityVector: { schemaVersion: 1, sourceDigest: E1_SOURCE_DIGEST },
    admissionHash: 'aa'.repeat(64),
    deadline: new Date(DB_NOW_MS + 3_600_000),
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

export function defaultAttempt(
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

export const COLUMN_TO_FIELD: Record<string, string> = {
  id: 'id',
  operation_id: 'operationId',
  attempt_id: 'attemptId',
  scope: 'scope',
  scope_key: 'scopeKey',
  budget_id: 'budgetId',
  revision: 'revision',
  account_id: 'accountId',
  run_id: 'runId',
  user_id: 'userId',
  enabled: 'enabled',
  issuer_namespace: 'issuerNamespace',
  legacy_attempt_id: 'legacyAttemptId',
  generation_id: 'generationId',
};

export function extractWhereBounds(whereSql: unknown): Map<string, unknown> {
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

export function boundsMatchRow(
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

function whereColumnsAndParams(whereSql: unknown): { columns: Set<string>; params: unknown[] } {
  const columns = new Set<string>();
  const params: unknown[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') {
      return;
    }
    const obj = node as Record<string, unknown>;
    if (typeof obj.name === 'string' && obj.columnType) {
      columns.add(obj.name);
      return;
    }
    if ('encoder' in obj && 'value' in obj) {
      params.push(obj.value);
      return;
    }
    if (Array.isArray(obj.queryChunks)) {
      walk(obj.queryChunks);
    }
  };
  walk(whereSql);
  return { columns, params };
}

/** Predicate-aware join rows for scope filters (account_id / story_id / platform). */
export function newAttemptRows(
  store: SettlementStore,
  whereSql: unknown,
): Array<{ attempt: Record<string, unknown>; operation: Record<string, unknown> }> {
  if (store.operationAbsent === true) {
    return [];
  }
  const all = store.newAttempts ?? [
    { attempt: store.attempt, operation: store.operation },
  ];
  const bounds = extractWhereBounds(whereSql);
  return all.filter(({ operation }) => {
    const account = bounds.get('account_id');
    if (account !== undefined && operation.accountId !== account) {
      return false;
    }
    const storyKey = bounds.get('story_id');
    if (
      storyKey !== undefined &&
      operation.storyId !== storyKey &&
      operation.storyId !== null
    ) {
      return false;
    }
    return true;
  });
}

export function selectRows(
  store: SettlementStore,
  table: unknown,
  whereSql?: unknown,
): Record<string, unknown>[] {
  if (table === inferencePaidLane) {
    return [store.lane];
  }
  if (table === inferenceOperation) {
    if (store.operationAbsent === true) {
      return [];
    }
    const extras = store.extraOperations ?? [];
    if (extras.length === 0) {
      return [store.operation];
    }
    // Predicate-aware: an id equality bound filters by id, a state IN-list filters by state.
    const { columns, params } = whereColumnsAndParams(whereSql);
    const flat = params.flat();
    return [store.operation, ...extras].filter((row) => {
      if (columns.has('id') && !flat.includes(row.id)) {
        return false;
      }
      if (columns.has('state') && !flat.includes(row.state)) {
        return false;
      }
      return true;
    });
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
  if (table === inferenceGrantBinding) {
    return store.grantBinding ? [store.grantBinding] : [];
  }
  if (table === storytellerCurrentPlatformPolicy) {
    const bounds = extractWhereBounds(whereSql);
    if (bounds.size === 0) {
      return store.platformPolicies;
    }
    const matched = store.platformPolicies.filter((row) =>
      boundsMatchRow(row, bounds),
    );
    if (matched.length > 0) {
      return matched;
    }
    return store.platformPolicies.filter((row) => row.enabled === true);
  }
  if (table === storytellerCurrentOwnerGrant) {
    const bounds = extractWhereBounds(whereSql);
    if (bounds.size === 0) {
      return store.ownerGrants;
    }
    const matched = store.ownerGrants.filter((row) => boundsMatchRow(row, bounds));
    if (matched.length > 0) {
      return matched;
    }
    return store.ownerGrants;
  }
  if (table === usageBudgetScopeCurrent) {
    const bounds = extractWhereBounds(whereSql);
    if (bounds.size === 0) {
      return store.scopeCurrents;
    }
    return store.scopeCurrents.filter((row) => boundsMatchRow(row, bounds));
  }
  if (table === usageBudgetScopeRevision) {
    const bounds = extractWhereBounds(whereSql);
    return store.scopeRevisions.filter((row) => boundsMatchRow(row, bounds));
  }
  if (table === storytellerAttempt) {
    const { columns, params } = whereColumnsAndParams(whereSql);
    if (columns.has('state')) {
      return store.legacyAttempts.filter((row) => params.includes(row.state));
    }
    return store.legacyAttempts;
  }
  if (table === legacyGeneration) {
    const bounds = extractWhereBounds(whereSql);
    return (store.legacyGenerations ?? []).filter((row) =>
      boundsMatchRow(row, bounds),
    );
  }
  if (table === legacyStorytellerOperation) {
    const bounds = extractWhereBounds(whereSql);
    return (store.legacyOperations ?? []).filter((row) =>
      boundsMatchRow(row, bounds),
    );
  }
  if (table === story) {
    return store.storyRow ? [store.storyRow] : [];
  }
  return [];
}

export function pickRow(
  rows: Record<string, unknown>[],
  bounds: Map<string, unknown>,
): Record<string, unknown> | undefined {
  if (bounds.size === 0) {
    throw new Error('unmatched_where');
  }
  return rows.find((row) => boundsMatchRow(row, bounds));
}

export function createSettlementTx(store: SettlementStore): Transaction {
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
        orderBy: () => {
          const sorted = [...filtered].sort((left, right) =>
            String(left.scope ?? left.id).localeCompare(String(right.scope ?? right.id)),
          );
          const base = Promise.resolve(sorted);
          return Object.assign(base, {
            limit: async (count?: number) =>
              count === undefined ? sorted : sorted.slice(0, count),
          });
        },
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
    execute: async () => {
      store.clockReads = (store.clockReads ?? 0) + 1;
      if (store.clock !== undefined && store.clock.length > 0) {
        const next = store.clock.shift()!;
        if (next === null) {
          return { rows: [] };
        }
        return { rows: [{ now: typeof next === 'number' ? new Date(next) : next }] };
      }
      if (store.clockStrict === true) {
        throw new Error('db_clock_sequence_exhausted');
      }
      return { rows: [{ now: new Date(DB_NOW_MS) }] };
    },
    select: (projection?: unknown) => ({
      from: (table: unknown) => {
        if (
          projection &&
          table === inferenceOperation &&
          'now' in (projection as Record<string, unknown>)
        ) {
          return {
            limit: async () => [{ now: new Date(DB_NOW_MS) }],
          };
        }
        if (projection && table === inferenceAttempt) {
          const shape = projection as Record<string, unknown>;
          if ('attempt' in shape && 'operation' in shape) {
            return {
              innerJoin: () => ({
                where: (whereSql?: unknown) => ({
                  limit: async (count?: number) =>
                    newAttemptRows(store, whereSql).slice(0, count),
                }),
              }),
            };
          }
          if ('partialEvidence' in shape) {
            return {
              where: () => ({
                limit: async () => [
                  { partialEvidence: store.attempt.partialEvidence },
                ],
              }),
            };
          }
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
          if (table === inferenceOperation) {
            store.operation = { ...row, updatedAt: new Date(DB_NOW_MS) };
            store.operationAbsent = false;
            return [{ id: row.id }];
          }
          if (table === inferenceOperationWindow) {
            store.windows.push({ ...row });
            return [{ operationId: row.operationId }];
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

export function fixtureDispatchArtifacts(): {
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

export function fixtureDispatchReceipt(): DispatchReceipt {
  return fixtureDispatchArtifacts().permit;
}

export function buildWindowRow(
  entry: UsageAllocationPlanEntryV1,
  hold: bigint,
): Record<string, unknown> {
  const envelopeQuantity = parseCanonicalUnsignedDecimal(entry.reservedQuantity);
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

export function buildAllocationRow(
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

export function settlementStore(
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
    lane: { id: 'primary', mode: 'legacy-retained', stopped: false, activationReceipt: null },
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
      enabled: true,
    },
    attempt: {
      ...defaultAttempt(persisted, permit.dispatchHash),
      dispatchReceipt: persisted,
      ...attemptOverrides,
    },
    windows,
    allocations,
    claims: [],
    grantBinding: null,
    platformPolicies: [],
    ownerGrants: [],
    scopeCurrents: [],
    scopeRevisions: [],
    storyRow: null,
    legacyAttempts: [],
  };
}

export function knownValidObservation() {
  const facts = baseFacts();
  const result = deliveryToolResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  return { facts, result, observation, evidence: buildEvidence(observation) };
}

export function custodyStore(
  tx: Transaction,
  authority: TrustedAuthority = trustedAuthority(),
): CustodyStore {
  return Object.freeze({
    authority,
    runLocked: async (_method, _family, callback) => {
      const value = await callback(tx);
      return { kind: 'ok' as const, value };
    },
  });
}

export function dispatchTrustedAuthority(route: RouteAuthority = routeAuthority()): TrustedAuthority {
  return {
    target: {
      databaseName: 'fixture',
      databaseOid: 16_384,
      runtimeRole: 'if_e1_runtime',
      operatorRole: 'if_e1_operator',
      grantIssuerId: GRANT_ISSUER,
      namespaceName: BASE_NATIVE.namespaceName,
      namespaceId: NAMESPACE_ID,
    },
    role: 'runtime',
    route,
    fixtureActivation: FIXTURE_ACTIVATION,
    verifyAdmission: async () => {
      throw new Error('unexpected_admission_verify');
    },
    verifyTerminal: async () => null,
    verifyLegacyFact: () => ({ kind: 'unproved' }),
  };
}

export function buildScopeAuthorityRows(
  snapshots: BudgetScopeSnapshotV1[] = snapshotsForAccount(ACCOUNT_ID),
): {
  scopeCurrents: Array<Record<string, unknown>>;
  scopeRevisions: Array<Record<string, unknown>>;
} {
  const scopeCurrents: Array<Record<string, unknown>> = [];
  const scopeRevisions: Array<Record<string, unknown>> = [];
  const publicationReceipt = { schemaVersion: 1, kind: 'fixture' };
  for (const snapshot of snapshots) {
    const snapshotHash = computeScopeSnapshotHash(snapshot);
    scopeRevisions.push({
      scope: snapshot.scope,
      scopeKey: snapshot.scopeKey,
      revision: snapshot.revision,
      snapshot,
      snapshotHash,
      effectiveAt: new Date(DB_NOW_MS),
      operatorRole: 'if_e1_operator',
      publicationReceipt,
    });
    scopeCurrents.push({
      scope: snapshot.scope,
      scopeKey: snapshot.scopeKey,
      revision: snapshot.revision,
    });
  }
  return { scopeCurrents, scopeRevisions };
}

export function buildDispatchGrantArtifacts(route: RouteAuthority): {
  grantBinding: Record<string, unknown>;
  ownerGrants: Array<Record<string, unknown>>;
  platformPolicies: Array<Record<string, unknown>>;
} {
  const grantParsed = parseStorytellerCurrentOwnerGrantRow({
    id: GRANT_ID,
    revision: 1,
    userId: OWNER_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: true,
    expiresAt: null,
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: GRANT_ISSUER,
    approvalIdentity: 'inference-e1:placeholder',
  });
  const bindingDraft = {
    operationId: OPERATION_ID,
    grantId: GRANT_ID,
    grantRevision: 1,
    ownerId: OWNER_ID,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    purpose: PURPOSE,
    routeId: ROUTE_ID,
    recipeId: 'direct.v1' as const,
    storyId: STORY_ID,
    expiresAt: new Date(DB_NOW_MS + 86_400_000),
    approvalIdentity: '',
    approvalHash: '',
  };
  const tuple = buildGrantApprovalTuple({
    binding: bindingDraft,
    grant: grantParsed,
    route,
  });
  const approvalHash = computeGrantApprovalHash(tuple);
  const approvalIdentity = `inference-e1:${approvalHash}`;
  const grantBinding = {
    ...bindingDraft,
    approvalHash,
    approvalIdentity,
  };
  const ownerGrants = [
    {
      id: GRANT_ID,
      revision: grantParsed.revision,
      userId: OWNER_ID,
      accountId: ACCOUNT_ID,
      runId: RUN_ID,
      entitlementProfile: grantParsed.entitlementProfile,
      restrictions: grantParsed.restrictions,
      enabled: true,
      revokedAt: null,
      noExpiry: true,
      expiresAt: null,
      requestedRoute: ROUTE_ID,
      requestedFundingMode: 'prepaid',
      operatorId: GRANT_ISSUER,
      approvalIdentity,
    },
  ];
  const routeMap = {
    schemaVersion: 1 as const,
    revision: 1,
    routes: [
      {
        route: ROUTE_ID,
        provider: 'fixture-provider',
        model: 'fixture-model-v1',
        priceVersion: route.priceVersion,
        fundingModes: ['prepaid'] as const,
        executionPolicyDigest: route.executionPolicyDigest,
        sourceDigest: E1_SOURCE_DIGEST,
      },
    ],
  };
  parseStorytellerCurrentPlatformPolicyRow({
    revision: 1,
    profile: platformProfile(),
    routeMap,
    enabled: true,
  });
  const platformPolicies = [
    {
      id: PLATFORM_ID,
      revision: 1,
      profile: platformProfile(),
      routeMap,
      enabled: true,
    },
  ];
  return { grantBinding, ownerGrants, platformPolicies };
}

export function reservedAttemptBinding(): ReservedAttempt {
  return Object.freeze({
    operationId: OPERATION_ID,
    attemptId: ATTEMPT_ID,
    operationRevision: 1,
    attemptRevision: 1,
    native: BASE_NATIVE,
    wire: BASE_WIRE,
    ordinal: 1,
  });
}

export function buildReservedAllocationRow(
  entry: UsageAllocationPlanEntryV1,
  hold: bigint,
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
    state: 'reserved',
    dispatchAt: null,
  };
}

export function dispatchAuthorizeStore(): SettlementStore {
  const route = routeAuthority();
  const { plan, planHash } = resolvePlanFixture();
  const { scopeCurrents, scopeRevisions } = buildScopeAuthorityRows();
  const { grantBinding, ownerGrants, platformPolicies } =
    buildDispatchGrantArtifacts(route);
  const holdFor = (entry: UsageAllocationPlanEntryV1) => attemptHoldQuantity(entry);
  const windows = plan.entries.map((entry) =>
    buildWindowRow(entry, holdFor(entry)),
  );
  const allocations = plan.entries.map((entry) =>
    buildReservedAllocationRow(entry, holdFor(entry)),
  );
  const attempt = {
    id: ATTEMPT_ID,
    operationId: OPERATION_ID,
    activityId: opaqueUtf8(BASE_NATIVE.activityId),
    phase: 'tool',
    wireHash: WIRE_HASH,
    wireBytes: 128,
    routeHash: ROUTE_HASH,
    state: 'reserved',
    revision: 1,
    ordinal: 1,
    nativeAttempt: 1,
    reservationRequests: 1n,
    reservationInputTokens: 100n,
    reservationGeneratedTokens: 50n,
    reservationMicrousd: 19_815n,
    reservationBackgroundJobs: 0n,
    dispatchAt: null,
    dispatchHash: null,
    dispatchReceipt: null,
    receipt: null,
    receiptHash: null,
    result: null,
    resultHash: null,
    outcome: null,
    failureCode: null,
    partialEvidence: null,
    conflictEvidence: null,
    actualMicrousd: null,
  };
  return {
    writes: 0,
    lane: {
      id: 'primary',
      mode: 'new-exclusive',
      stopped: false,
      activationReceipt: { ...FIXTURE_ACTIVATION },
    },
    accountStopped: false,
    operation: {
      ...defaultOperation(plan, planHash),
      ownerId: OWNER_ID,
      storyId: STORY_ID,
      purpose: PURPOSE,
      recipeId: 'direct.v1',
      routeId: ROUTE_ID,
      routeRevision: route.routeRevision,
      deadline: new Date(DB_NOW_MS + 3_600_000),
      authorityVector: { schemaVersion: 1, sourceDigest: E1_SOURCE_DIGEST },
      admissionHash: 'aa'.repeat(64),
      dispatchedRounds: 0,
      actualRequests: 0n,
      unallocatedRequests: 1n,
      pendingRequests: 1n,
      pendingInputTokens: 100n,
      pendingGeneratedTokens: 50n,
      pendingMicrousd: 19_815n,
      pendingBackgroundJobs: 0n,
    },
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
      enabled: true,
    },
    attempt,
    windows,
    allocations,
    claims: [],
    grantBinding,
    platformPolicies,
    ownerGrants,
    scopeCurrents,
    scopeRevisions,
    storyRow: { id: STORY_ID, ownerId: OWNER_ID },
    legacyAttempts: [],
  };
}

export function dispatchNowBudget(): {
  activityDeadlineMs: number;
  monotonicRemainingMs: number;
  signal: AbortSignal;
} {
  return {
    activityDeadlineMs: DB_NOW_MS + 3_600_000,
    monotonicRemainingMs: 120_000,
    signal: new AbortController().signal,
  };
}

export function mockReservationOnce(
  reservation: ReservedAttempt = reservedAttemptBinding(),
): { consumeReserveHandleOnce: (handle: ReserveHandle) => Result<ReservedAttempt> } {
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

export function openAiRouteAuthority(): RouteAuthority {
  const recipeEnvelope = { ...FIXTURE_ENVELOPE };
  const base: RouteAuthority = {
    routeId: 'fake:economy',
    routeRevision: 1,
    priceVersion: 'fixture.v1',
    routeHash: ROUTE_HASH,
    executionPolicyDigest: '',
    sourceDigest: E1_SOURCE_DIGEST,
    model: 'openai/gpt-4o-mini',
    provider: 'openai',
    issuer: 'openrouter:production',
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

export function openAiTrustedAuthority(): TrustedAuthority {
  return { ...trustedAuthority(), route: openAiRouteAuthority() };
}

export function openAiKnownValidObservation() {
  const facts = baseFacts({
    issuer: 'openrouter:production',
    reportedModel: 'openai/gpt-4o-mini',
    reportedProvider: 'OpenAI',
  });
  const result = deliveryToolResult(facts);
  const observation: ProviderObservation = {
    kind: 'known-valid',
    facts,
    result,
  };
  return { facts, result, observation, evidence: buildEvidence(observation) };
}

export function emptyPartialFields(): PartialFacts {
  return {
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
  };
}

/** Genuine complete legacy row witness (attempt + generation + operation + claim). */
export function legacyHistoricalWitness(input: {
  dispatchAtMs: number;
  chargedMicrousd?: bigint;
}): {
  attempt: Record<string, unknown>;
  generationRow: Record<string, unknown>;
  operationRow: Record<string, unknown>;
  claim: Record<string, unknown>;
  facts: LegacyRowFacts;
  evidence: LegacyFactEvidence;
} {
  const charged = input.chargedMicrousd ?? 400n;
  const dispatchAt = new Date(input.dispatchAtMs);
  const id = '99999999-aaaa-4aaa-8aaa-000000000001';
  const generationId = '99999999-bbbb-4bbb-8bbb-000000000001';
  const attempt: typeof storytellerAttempt.$inferSelect = {
    id,
    generationId,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    ownerId: OWNER_ID,
    storyId: STORY_ID,
    draftId: null,
    purpose: PURPOSE,
    storytellerProfileId: 'profile',
    storytellerProfileRevision: 1,
    taskInputVersion: 1,
    promptVersion: 'v1',
    recipeVersion: 'v1',
    resourcePolicyVersion: 'v1',
    requestedModel: 'fixture-model-v1',
    requestedProvider: 'fixture-provider',
    priceVersion: 'v1',
    attribution: { source: 'test' },
    state: 'settled',
    reservedMicrousd: 0n,
    reservedInputTokens: 0,
    reservedGeneratedTokens: 0,
    reservedReasoningTokens: 0,
    estimatedMicrousd: 0n,
    estimatedInputTokens: 0,
    estimationMethod: 'fixed',
    chargedMicrousd: charged,
    calculatedMicrousd: charged,
    reconciliation: 'matched',
    requestBytes: 100,
    promptTokens: 2000,
    completionTokens: 166,
    reasoningTokens: null,
    cachedTokens: null,
    cacheWriteTokens: null,
    totalTokens: 2166,
    policy: { routeId: ROUTE_ID },
    providerId: 'gen-legacy-witness',
    reportedModel: 'fixture-model-v1',
    finishReason: 'stop',
    httpStatus: 200,
    durationMs: 1,
    dispatchedAt: dispatchAt,
    settledAt: new Date(input.dispatchAtMs + 1000),
    createdAt: dispatchAt,
    dispatchAuthorityGrantId: null,
    dispatchPlatformRevision: null,
    dispatchGrantRevision: null,
  };
  const generationRow: typeof legacyGeneration.$inferSelect = {
    id: generationId,
    ownerId: OWNER_ID,
    kind: PURPOSE,
    statusRevision: 0,
    input: { source: 'test' },
    state: 'succeeded',
    attemptId: id,
    output: { text: 'ok' },
    failureCode: null,
    repairCandidate: null,
    repairDiagnostic: null,
    createdAt: dispatchAt,
    updatedAt: dispatchAt,
  };
  const operationRow: typeof legacyStorytellerOperation.$inferSelect = {
    generationId,
    accountId: ACCOUNT_ID,
    runId: RUN_ID,
    ownerId: OWNER_ID,
    purpose: PURPOSE,
    resources: {},
    state: 'complete',
    maxModelRounds: 1,
    reservedRounds: 0,
    dispatchedRounds: 1,
    maxInputTokens: 5000,
    reservedInputTokens: 0,
    consumedInputTokens: 2000,
    maxGeneratedTokens: 5000,
    reservedGeneratedTokens: 0,
    consumedGeneratedTokens: 166,
    maxReasoningTokens: 0,
    reservedReasoningTokens: 0,
    consumedReasoningTokens: 0,
    maxMicrousd: 1000n,
    reservedMicrousd: 0n,
    consumedMicrousd: charged,
    createdAt: dispatchAt,
    updatedAt: dispatchAt,
  };
  const facts: LegacyRowFacts = { attempt, generation: generationRow, operation: operationRow };
  const evidence: LegacyFactEvidence = {
    legacyAttemptId: id,
    originalRowDigest: digestLegacyRow(facts),
    classification: {
      capability: 'text.generate',
      route: ROUTE_ID,
      model: 'fixture-model-v1',
      provider: 'fixture-provider',
      purpose: PURPOSE,
      accountId: ACCOUNT_ID,
      storyId: STORY_ID,
    },
    dispatchAtMs: input.dispatchAtMs,
    actual: {
      requests: '1',
      input_tokens: '2000',
      generated_tokens: '166',
      microusd: String(charged),
      background_jobs: '0',
    },
    provenanceDigest: 'aa'.repeat(32),
    issuer: 'openrouter:production',
    externalGenerationId: 'gen-legacy-witness',
  };
  const claim = {
    issuerNamespace: 'openrouter:production',
    externalGenerationId: Buffer.from('gen-legacy-witness', 'utf8'),
    legacyAttemptId: id,
    attemptId: null,
    observedAt: dispatchAt,
    provenance: evidence,
    correlationHash: sha256CanonicalJson(evidence),
  };
  return {
    attempt: attempt as unknown as Record<string, unknown>,
    generationRow: generationRow as unknown as Record<string, unknown>,
    operationRow: operationRow as unknown as Record<string, unknown>,
    claim,
    facts,
    evidence,
  };
}
