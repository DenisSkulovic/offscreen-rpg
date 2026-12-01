import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { DatabaseTransactionError } from '@offscreen/db';
import { resolveEffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy-resolution';
import {
  assessOwnerGrantAvailability,
  parseStorytellerCurrentOwnerGrantRow,
  parseStorytellerCurrentPlatformPolicyRow,
} from '@offscreen/usage-policy/dispatch-authority-policy';
import type { BudgetScopeSnapshotV1, MetricVectorV1 } from '@offscreen/usage-policy/budget-policy';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import {
  E1_SOURCE_DIGEST,
  assembleScopePointerVector,
  buildGrantApprovalTuple,
  computeExecutionPolicyDigest,
  computeGrantApprovalHash,
  resolveAllocationPlanFromAuthority,
  verifyIssuedGrantApproval,
  verifyRouteMapEntry,
  verifyTrustedRouteDigests,
  type GrantBindingRecord,
} from '../src/authority.js';
import {
  computeScopeSnapshotHash,
  isExplicitEmptySnapshot,
  parseScopeSnapshotInput,
  publishScopeSnapshot,
  semanticDefinitionKey,
} from '../src/scope-policies.js';
import { usageBudgetScopeCurrent, usageBudgetScopeRevision } from '../src/schema/authority.js';
import type {
  ProtectedTargetIdentity,
  RouteAuthority,
  TrustedAuthority,
} from '../src/contracts.js';
import {
  createCustodyStore,
  validateProtectedSession,
  type ProtectedSessionSnapshot,
} from '../src/storage.js';
import {
  MAX_SAFE_JS_INTEGER,
  parseCanonicalUnsignedDecimal,
  PG_BIGINT_MAX,
  sha256CanonicalJson,
} from '../src/encoding.js';

const nodeRequire = createRequire(path.join(__dirname, '../package.json'));
const legacyModulePath = path.resolve(
  __dirname,
  '../../../../story-engine/dist/storyteller/dispatch-authority-policy.js',
);
const { parseStorytellerCurrentOwnerGrantRow: legacyParseGrant } = nodeRequire(
  legacyModulePath,
) as typeof import('@offscreen/usage-policy/dispatch-authority-policy');

const TARGET: ProtectedTargetIdentity = {
  databaseName: 'offscreen_fixture',
  databaseOid: 16_384,
  runtimeRole: 'if_e1_runtime',
  operatorRole: 'if_e1_operator',
  grantIssuerId: 'fixture-issuer',
  namespaceName: 'fixture-ns',
  namespaceId: '11111111-2222-4333-8444-555555555555',
};

const ROUTE_ID = 'fake:economy';
const ACCOUNT_A = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const ACCOUNT_B = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff';
const STORY_ID = '11111111-2222-4333-8444-555555555555';
const MODEL = 'fixture-model-v1';
const PROVIDER = 'fixture-provider';
const PURPOSE = 'fixture-purpose';

const vector: MetricVectorV1 = {
  requests: '1',
  input_tokens: '400',
  generated_tokens: '0',
  microusd: '500',
  background_jobs: '0',
};

function vectorClone(source: MetricVectorV1 = vector): MetricVectorV1 {
  return {
    requests: source.requests,
    input_tokens: source.input_tokens,
    generated_tokens: source.generated_tokens,
    microusd: source.microusd,
    background_jobs: source.background_jobs,
  };
}

function routeAuthority(overrides?: Partial<RouteAuthority>): RouteAuthority {
  const perAttempt = vectorClone();
  const base: RouteAuthority = {
    routeId: ROUTE_ID,
    routeRevision: 1,
    priceVersion: 'fixture.v1',
    routeHash: 'ab'.repeat(32),
    executionPolicyDigest: '',
    sourceDigest: E1_SOURCE_DIGEST,
    model: MODEL,
    provider: PROVIDER,
    issuer: 'fixture-issuer',
    perAttempt,
    recipeEnvelopes: {
      'direct.v1': vectorClone(perAttempt),
      'read-then-result.v1': vectorClone(perAttempt),
    },
    maxWireBytes: 64_000,
    validUntilMs: Date.now() + 600_000,
  };
  const digest = computeExecutionPolicyDigest(base);
  return { ...base, executionPolicyDigest: digest, ...overrides };
}

const RUNTIME_INSERT = new Set([
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
]);

const OPERATOR_INSERT = new Set([
  'usage_budget_scope_revision',
  'usage_budget_scope_current',
  'inference_grant_binding',
]);

const OPERATOR_ONLY_MUTABLE: Record<string, readonly string[]> = {
  usage_budget_scope_current: ['revision'],
};

const FINANCE_TABLES = [
  'inference_paid_lane',
  'usage_budget_scope_revision',
  'usage_budget_scope_current',
  'inference_grant_binding',
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
  'storyteller_funding',
  'storyteller_run',
  'storyteller_operation',
  'storyteller_attempt',
  'storyteller_usage_allocation',
  'storyteller_current_platform_policy',
  'storyteller_current_owner_grant',
  'generation',
] as const;

const MUTABLE_COLUMNS: Record<string, readonly string[]> = {
  storyteller_funding: ['reserved_microusd', 'settled_microusd', 'stopped'],
  storyteller_run: ['reserved_microusd', 'settled_microusd', 'admitted_attempts'],
  inference_paid_lane: ['stopped', 'revision', 'updated_at'],
  inference_operation: [
    'state',
    'revision',
    'updated_at',
    'admitted_attempts',
    'dispatched_rounds',
    'close_receipt',
    'close_hash',
    'closed_at',
    'unallocated_requests',
    'pending_requests',
    'actual_requests',
    'unallocated_input_tokens',
    'pending_input_tokens',
    'actual_input_tokens',
    'unallocated_generated_tokens',
    'pending_generated_tokens',
    'actual_generated_tokens',
    'unallocated_background_jobs',
    'pending_background_jobs',
    'actual_background_jobs',
    'unallocated_microusd',
    'pending_microusd',
    'actual_microusd',
  ],
  inference_attempt: [
    'state',
    'revision',
    'updated_at',
    'dispatch_at',
    'settled_at',
    'dispatch_receipt',
    'dispatch_hash',
    'receipt',
    'receipt_hash',
    'result',
    'result_hash',
    'partial_evidence',
    'conflict_evidence',
    'outcome',
    'failure_code',
    'actual_requests',
    'actual_input_tokens',
    'actual_generated_tokens',
    'actual_background_jobs',
    'actual_microusd',
  ],
  inference_operation_window: [
    'unallocated_quantity',
    'pending_quantity',
    'actual_quantity',
    'released_quantity',
    'revision',
  ],
  inference_usage_allocation: [
    'actual_quantity',
    'state',
    'dispatch_at',
    'settled_at',
  ],
};

function relationPrivilege(
  relname: string,
  role: 'runtime' | 'operator',
): ProtectedSessionSnapshot['relations'][number] {
  const insert =
    (role === 'runtime' ? RUNTIME_INSERT : OPERATOR_INSERT).has(relname);
  return {
    relname,
    relkind: 'r',
    privileges: {
      SELECT: relname !== 'story' && relname !== 'user',
      INSERT: insert,
      UPDATE: false,
      DELETE: false,
      TRUNCATE: false,
      REFERENCES: false,
      TRIGGER: false,
      MAINTAIN: false,
    },
  };
}

function mutableColumnsForTable(
  relname: string,
  role: 'runtime' | 'operator',
): readonly string[] {
  const shared = MUTABLE_COLUMNS[relname] ?? [];
  if (role === 'operator') {
    return [...shared, ...(OPERATOR_ONLY_MUTABLE[relname] ?? [])];
  }
  return shared;
}

function columnRowsForTable(
  relname: string,
  role: 'runtime' | 'operator',
): ProtectedSessionSnapshot['columns'] {
  if (relname === 'story') {
    return [
      {
        relname: 'story',
        attname: 'id',
        attnum: 1,
        privileges: { SELECT: true, INSERT: false, UPDATE: false, REFERENCES: false },
      },
      {
        relname: 'story',
        attname: 'owner_id',
        attnum: 2,
        privileges: { SELECT: true, INSERT: false, UPDATE: false, REFERENCES: false },
      },
    ];
  }
  if (relname === 'user') {
    return [
      {
        relname: 'user',
        attname: 'id',
        attnum: 1,
        privileges: { SELECT: true, INSERT: false, UPDATE: false, REFERENCES: false },
      },
    ];
  }
  const mutable = mutableColumnsForTable(relname, role);
  const insert =
    (role === 'runtime' ? RUNTIME_INSERT : OPERATOR_INSERT).has(relname);
  return mutable.map((attname, index) => ({
    relname,
    attname,
    attnum: index + 1,
    privileges: {
      SELECT: false,
      INSERT: insert,
      UPDATE: true,
      REFERENCES: false,
    },
  }));
}

function baseSessionSnapshot(
  role: 'runtime' | 'operator',
): ProtectedSessionSnapshot {
  const roleName = role === 'runtime' ? TARGET.runtimeRole : TARGET.operatorRole;
  const relations = [
    ...FINANCE_TABLES.map((table) => relationPrivilege(table, role)),
    relationPrivilege('story', role),
    relationPrivilege('user', role),
  ];
  const columns = [
    ...FINANCE_TABLES.flatMap((table) => columnRowsForTable(table, role)),
    ...columnRowsForTable('story', role),
    ...columnRowsForTable('user', role),
  ];
  return {
    currentDatabase: TARGET.databaseName,
    databaseOid: TARGET.databaseOid,
    sessionUser: roleName,
    currentUser: roleName,
    inRecovery: false,
    tempSchema: null,
    roleCanLogin: true,
    roleSuper: false,
    roleCreateRole: false,
    roleCreateDb: false,
    roleReplication: false,
    roleBypassRls: false,
    crossProtectedMembership: false,
    ownsDatabase: false,
    ownsPublicSchema: false,
    ownsUserRelation: false,
    canCreateDb: false,
    canTempDb: false,
    canCreatePublic: false,
    canConnect: true,
    canUsagePublic: true,
    relations,
    columns,
    sequences: [],
    publicFinanceGrants: [],
    grantOptionOnFinance: false,
    unauthorizedSecurityDefinerCount: 0,
    relationOverflow: false,
    columnOverflow: false,
    queryFailed: false,
  };
}

function platformProfile() {
  const limits = {
    maxInputTokensPerRequest: 8_000,
    maxSerializedBytesPerRequest: 50_000,
    maxGeneratedTokensPerRequest: 4_000,
    maxReasoningTokensPerRequest: 2_000,
    maxInputTokensPerOperation: 30_000,
    maxGeneratedTokensPerOperation: 8_000,
    maxModelRoundsPerOperation: 5,
    maxReadsPerOperation: 10,
    maxRetainedReadBytes: 100_000,
    maxMicrousdPerOperation: '1000',
    maxInFlightDispatches: 20,
    maxBackgroundJobsPerWindow: 100,
  };
  return {
    schemaVersion: 1 as const,
    id: 'fixture-platform.v1',
    revision: 1,
    enabled: true,
    allowedRoutes: [ROUTE_ID],
    defaultRoute: ROUTE_ID,
    fundingModes: ['prepaid'] as const,
    recovery: 'auto-resume' as const,
    limits,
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
  const limits = {
    maxInputTokensPerRequest: 6_000,
    maxSerializedBytesPerRequest: 50_000,
    maxGeneratedTokensPerRequest: 4_000,
    maxReasoningTokensPerRequest: 2_000,
    maxInputTokensPerOperation: 24_000,
    maxGeneratedTokensPerOperation: 8_000,
    maxModelRoundsPerOperation: 5,
    maxReadsPerOperation: 10,
    maxRetainedReadBytes: 100_000,
    maxMicrousdPerOperation: '500',
    maxInFlightDispatches: 20,
    maxBackgroundJobsPerWindow: 100,
  };
  return {
    schemaVersion: 1 as const,
    id: 'fixture-entitlement.v1',
    revision: 1,
    enabled: true,
    allowedRoutes: [ROUTE_ID],
    defaultRoute: ROUTE_ID,
    fundingModes: ['prepaid'] as const,
    recovery: 'auto-resume' as const,
    limits,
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
  assert.equal(resolved.kind, 'allowed');
  if (resolved.kind !== 'allowed') {
    throw new Error('policy_fixture_denied');
  }
  return resolved.policy;
}

function bindingRecord(
  tuple: ReturnType<typeof buildGrantApprovalTuple>,
  expiresAt: Date,
): GrantBindingRecord {
  const approvalHash = computeGrantApprovalHash(tuple);
  return {
    operationId: tuple.operationId,
    grantId: tuple.grantId,
    grantRevision: tuple.grantRevision,
    ownerId: tuple.ownerId,
    accountId: tuple.accountId,
    runId: tuple.runId,
    purpose: tuple.purpose,
    routeId: tuple.routeId,
    recipeId: tuple.recipeId,
    storyId: tuple.storyId,
    expiresAt,
    approvalIdentity: `inference-e1:${approvalHash}`,
    approvalHash,
  };
}

function trustedAuthority(role: 'runtime' | 'operator'): TrustedAuthority {
  return {
    target: TARGET,
    role,
    route: routeAuthority(),
    fixtureActivation: null,
    verifyAdmission: async () => {
      throw new Error('unexpected');
    },
    verifyTerminal: async () => null,
    verifyLegacyFact: () => ({ kind: 'unproved' }),
  };
}

test('story-engine dispatch-authority-policy forwards usage-policy parsers', () => {
  const grant = {
    id: randomUUID(),
    revision: 1,
    userId: 'owner-a',
    accountId: ACCOUNT_A,
    runId: randomUUID(),
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: true,
    expiresAt: null,
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: TARGET.grantIssuerId,
    approvalIdentity: 'inference-e1:placeholder',
  };
  assert.deepEqual(
    legacyParseGrant(grant),
    parseStorytellerCurrentOwnerGrantRow(grant),
  );
});

test('same owner new grant keeps allocation stable keys and limits', () => {
  const policy = effectivePolicy();
  const classification = {
    capability: 'text.generate' as const,
    route: ROUTE_ID,
    model: MODEL,
    provider: PROVIDER,
    purpose: PURPOSE,
    accountId: ACCOUNT_A,
    storyId: STORY_ID,
  };
  const grantA = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_A),
    envelope: vector,
  });
  const grantB = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: randomUUID(), revision: 2 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_A),
    envelope: vector,
  });
  assert.equal(grantA.kind, 'allowed');
  assert.equal(grantB.kind, 'allowed');
  if (grantA.kind !== 'allowed' || grantB.kind !== 'allowed') return;
  const keysA = grantA.plan.entries.map((e) => e.budgetId).sort();
  const keysB = grantB.plan.entries.map((e) => e.budgetId).sort();
  assert.deepEqual(keysA, keysB);
  assert.notDeepEqual(grantA.plan.grant, grantB.plan.grant);
});

test('mandatory empty snapshot differs from absent pointer', () => {
  const emptyStory = { kind: 'present' as const, revision: 1, snapshot: {
    schemaVersion: 1 as const,
    scope: 'story' as const,
    scopeKey: STORY_ID,
    revision: 1,
    definitions: [],
    retired: [],
  }, snapshotHash: 'aa'.repeat(32) };
  const presentPlatform = { kind: 'present' as const, revision: 1, snapshot: snapshotsForAccount(ACCOUNT_A)[0]!, snapshotHash: 'bb'.repeat(32) };
  const presentAccount = { kind: 'present' as const, revision: 1, snapshot: snapshotsForAccount(ACCOUNT_A)[1]!, snapshotHash: 'cc'.repeat(32) };

  const withEmpty = assembleScopePointerVector({
    accountId: ACCOUNT_A,
    storyId: STORY_ID,
    platform: presentPlatform,
    account: presentAccount,
    story: emptyStory,
  });
  assert.equal(withEmpty.kind, 'ok');

  const missingStory = assembleScopePointerVector({
    accountId: ACCOUNT_A,
    storyId: STORY_ID,
    platform: presentPlatform,
    account: presentAccount,
    story: { kind: 'missing' },
  });
  assert.equal(missingStory.kind, 'refused');
  assert.equal(missingStory.code, 'invalid-history');

  assert.equal(
    isExplicitEmptySnapshot({ kind: 'ok', value: emptyStory }),
    true,
  );
  assert.equal(
    isExplicitEmptySnapshot({ kind: 'ok', value: { kind: 'missing' } }),
    false,
  );
});

test('wrong scope key and missing mandatory story scope deny allocation', () => {
  const policy = effectivePolicy();
  const classification = {
    capability: 'text.generate' as const,
    route: ROUTE_ID,
    model: MODEL,
    provider: PROVIDER,
    purpose: PURPOSE,
    accountId: ACCOUNT_A,
    storyId: STORY_ID,
  };
  const wrongAccount = snapshotsForAccount(ACCOUNT_A);
  wrongAccount[1] = { ...wrongAccount[1]!, scopeKey: ACCOUNT_B };
  const wrongScope = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: wrongAccount,
    envelope: vector,
  });
  assert.deepEqual(wrongScope, { kind: 'denied', code: 'invalid-budget-authority' });

  const missingStory = snapshotsForAccount(ACCOUNT_A).filter(
    (row) => row.scope !== 'story',
  );
  const missing = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: missingStory,
    envelope: vector,
  });
  assert.deepEqual(missing, { kind: 'denied', code: 'invalid-budget-authority' });
});

test('conflicting definition version and route registry digest refuse', () => {
  const snapshots = snapshotsForAccount(ACCOUNT_A);
  snapshots[0] = {
    ...snapshots[0]!,
    definitions: [
      {
        id: 'plat-money',
        version: 2,
        scope: 'platform',
        metric: 'requests',
        limit: '1',
        window: { kind: 'rolling', durationSeconds: 86_400 },
      },
    ],
  };
  const incompatible = resolveAllocationPlanFromAuthority({
    classification: {
      capability: 'text.generate',
      route: ROUTE_ID,
      model: MODEL,
      provider: PROVIDER,
      purpose: PURPOSE,
      accountId: ACCOUNT_A,
      storyId: STORY_ID,
    },
    policy: effectivePolicy(),
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: snapshots,
    envelope: vector,
  });
  assert.deepEqual(incompatible, { kind: 'denied', code: 'incompatible-budget' });

  const route = routeAuthority();
  assert.equal(verifyTrustedRouteDigests(route), true);
  assert.equal(
    verifyTrustedRouteDigests({ ...route, sourceDigest: 'ff'.repeat(32) }),
    false,
  );
  const entry = {
    route: ROUTE_ID,
    model: MODEL,
    provider: PROVIDER,
    priceVersion: route.priceVersion,
    fundingModes: ['prepaid'] as ['prepaid'],
    executionPolicyDigest: route.executionPolicyDigest,
    sourceDigest: E1_SOURCE_DIGEST,
  };
  assert.equal(verifyRouteMapEntry(entry, route), true);
  assert.equal(
    verifyRouteMapEntry({ ...entry, route: 'fake:other' }, route),
    false,
  );
});

test('expired grant and missing approval identity refuse verification', () => {
  const route = routeAuthority();
  const grant = parseStorytellerCurrentOwnerGrantRow({
    id: randomUUID(),
    revision: 1,
    userId: 'owner-a',
    accountId: ACCOUNT_A,
    runId: randomUUID(),
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: false,
    expiresAt: '2020-01-01T00:00:00.000Z',
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: TARGET.grantIssuerId,
    approvalIdentity: 'inference-e1:deadbeef',
  });
  assert.equal(
    assessOwnerGrantAvailability(grant, new Date('2030-01-01T00:00:00.000Z')),
    'grant_expired',
  );

  const freshGrant = {
    ...grant,
    noExpiry: true,
    expiresAt: null,
    approvalIdentity: 'inference-e1:missing',
  };
  const binding = bindingRecord(
    buildGrantApprovalTuple({
      binding: {
        operationId: randomUUID(),
        grantId: freshGrant.id,
        grantRevision: 1,
        ownerId: freshGrant.userId,
        accountId: freshGrant.accountId,
        runId: freshGrant.runId,
        purpose: PURPOSE,
        routeId: ROUTE_ID,
        recipeId: 'direct.v1',
        storyId: STORY_ID,
        expiresAt: new Date(Date.now() + 60_000),
        approvalIdentity: 'inference-e1:missing',
        approvalHash: 'aa'.repeat(32),
      },
      grant: freshGrant,
      route,
    }),
    new Date(Date.now() + 60_000),
  );
  const missingIdentity = verifyIssuedGrantApproval({
    grant: freshGrant,
    binding,
    route,
    target: TARGET,
  });
  assert.equal(missingIdentity.kind, 'refused');
  assert.equal(missingIdentity.code, 'not-authorized');
});

test('two accounts share one platform cap projection', () => {
  const policy = effectivePolicy();
  const classification = {
    capability: 'text.generate' as const,
    route: ROUTE_ID,
    model: MODEL,
    provider: PROVIDER,
    purpose: PURPOSE,
    accountId: ACCOUNT_A,
    storyId: STORY_ID,
  };
  const first = resolveAllocationPlanFromAuthority({
    classification,
    policy,
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_A),
    envelope: vector,
  });
  const second = resolveAllocationPlanFromAuthority({
    classification: { ...classification, accountId: ACCOUNT_B },
    policy,
    grant: { id: randomUUID(), revision: 1 },
    scopeSnapshots: snapshotsForAccount(ACCOUNT_B),
    envelope: vector,
  });
  assert.equal(first.kind, 'allowed');
  assert.equal(second.kind, 'allowed');
  if (first.kind !== 'allowed' || second.kind !== 'allowed') return;
  const platA = first.plan.entries.find((e) => e.budgetId === 'plat-shared');
  const platB = second.plan.entries.find((e) => e.budgetId === 'plat-shared');
  assert.ok(platA);
  assert.ok(platB);
  assert.equal(platA.limit, platB.limit);
  assert.equal(platA.scope, 'platform');
  assert.equal(platB.scope, 'platform');
});

test('lowered grant microusd cap is below the fixture envelope', () => {
  const lowered = resolveEffectiveUsagePolicy({
    platform: platformProfile(),
    entitlement: {
      ...entitlementProfile(),
      limits: {
        ...entitlementProfile().limits,
        maxMicrousdPerOperation: '100',
      },
    },
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
  });
  assert.equal(lowered.kind, 'allowed');
  if (lowered.kind !== 'allowed') return;
  assert.equal(lowered.policy.limits.maxMicrousdPerOperation, '100');
  assert.ok(
    Number(vector.microusd) > Number(lowered.policy.limits.maxMicrousdPerOperation),
  );
});

test('scope publication parsing rejects wrong scope and policy revision drift', () => {
  const snapshot = snapshotsForAccount(ACCOUNT_A)[0]!;
  const parsed = parseScopeSnapshotInput('platform', 'platform', snapshot);
  assert.equal(parsed.kind, 'ok');
  const wrongScope = parseScopeSnapshotInput('account', ACCOUNT_A, snapshot);
  assert.equal(wrongScope.kind, 'refused');
  assert.equal(wrongScope.code, 'invalid-history');
  const hash = computeScopeSnapshotHash(snapshot);
  assert.equal(hash, sha256CanonicalJson(snapshot));

  const next = {
    ...snapshot,
    revision: 2,
    definitions: snapshot.definitions.map((d) =>
      d.id === 'plat-shared' ? { ...d, version: 2, limit: '80000' } : d,
    ),
  };
  assert.notEqual(computeScopeSnapshotHash(snapshot), computeScopeSnapshotHash(next));
});

test('altered approved payer purpose and source digest refuse grant verification', () => {
  const route = routeAuthority();
  const grant = parseStorytellerCurrentOwnerGrantRow({
    id: randomUUID(),
    revision: 1,
    userId: 'owner-a',
    accountId: ACCOUNT_A,
    runId: randomUUID(),
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: true,
    expiresAt: null,
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: 'wrong-issuer',
    approvalIdentity: 'inference-e1:wrong-issuer',
  });
  const binding = bindingRecord(
    buildGrantApprovalTuple({
      binding: {
        operationId: randomUUID(),
        grantId: grant.id,
        grantRevision: 1,
        ownerId: grant.userId,
        accountId: grant.accountId,
        runId: grant.runId,
        purpose: PURPOSE,
        routeId: ROUTE_ID,
        recipeId: 'direct.v1',
        storyId: STORY_ID,
        expiresAt: new Date(Date.now() + 60_000),
        approvalIdentity: grant.approvalIdentity,
        approvalHash: 'aa'.repeat(32),
      },
      grant,
      route,
    }),
    new Date(Date.now() + 60_000),
  );
  const wrongIssuer = verifyIssuedGrantApproval({ grant, binding, route, target: TARGET });
  assert.equal(wrongIssuer.kind, 'refused');
  if (wrongIssuer.kind !== 'refused') return;
  assert.equal(wrongIssuer.code, 'not-authorized');

  const purposeGrant = { ...grant, operatorId: TARGET.grantIssuerId };
  const purposeBinding = {
    ...binding,
    purpose: 'altered-purpose',
    approvalHash: computeGrantApprovalHash(
      buildGrantApprovalTuple({
        binding: { ...binding, purpose: 'altered-purpose' },
        grant: purposeGrant,
        route,
      }),
    ),
    approvalIdentity: `inference-e1:${'bb'.repeat(32)}`,
  };
  const wrongPurpose = verifyIssuedGrantApproval({
    grant: purposeGrant,
    binding: purposeBinding,
    route,
    target: TARGET,
  });
  assert.equal(wrongPurpose.kind, 'refused');
  if (wrongPurpose.kind !== 'refused') return;
  assert.equal(wrongPurpose.code, 'not-authorized');

  const driftRoute = { ...route, sourceDigest: 'cc'.repeat(32) };
  const wrongDigest = verifyIssuedGrantApproval({
    grant: purposeGrant,
    binding,
    route: driftRoute,
    target: TARGET,
  });
  assert.equal(wrongDigest.kind, 'refused');
  if (wrongDigest.kind !== 'refused') return;
  assert.equal(wrongDigest.code, 'authority-drift');
});

test('parseCanonicalUnsignedDecimal compares values above 2^53 exactly', () => {
  const above = String(MAX_SAFE_JS_INTEGER + 1);
  const parsed = parseCanonicalUnsignedDecimal(above);
  assert.equal(parsed, 9_007_199_254_740_992n);
  assert.equal(parsed > BigInt(MAX_SAFE_JS_INTEGER), true);
  assert.throws(() => parseCanonicalUnsignedDecimal(String(PG_BIGINT_MAX) + '1'));
});

test('validateProtectedSession matrix: targeted negatives refuse', () => {
  const baseline = baseSessionSnapshot('runtime');

  const wrongOid = {
    ...baseline,
    databaseOid: TARGET.databaseOid + 1,
  };
  assert.equal(validateProtectedSession(wrongOid, TARGET, 'runtime'), 'not-authorized');

  const wrongRole = {
    ...baseline,
    sessionUser: TARGET.operatorRole,
  };
  assert.equal(validateProtectedSession(wrongRole, TARGET, 'runtime'), 'not-authorized');

  const extraTable = {
    ...baseline,
    relations: [
      ...baseline.relations,
      {
        relname: 'scratch_table',
        relkind: 'r',
        privileges: { SELECT: true },
      },
    ],
  };
  assert.equal(validateProtectedSession(extraTable, TARGET, 'runtime'), 'not-authorized');

  const publicGrant = {
    ...baseline,
    publicFinanceGrants: [
      { relname: 'inference_operation', attname: null, privilege: 'SELECT', grantable: false },
    ],
  };
  assert.equal(validateProtectedSession(publicGrant, TARGET, 'runtime'), 'not-authorized');

  const member = {
    ...baseline,
    crossProtectedMembership: true,
  };
  assert.equal(validateProtectedSession(member, TARGET, 'runtime'), 'not-authorized');

  const owner = {
    ...baseline,
    ownsDatabase: true,
  };
  assert.equal(validateProtectedSession(owner, TARGET, 'runtime'), 'not-authorized');

  const missingPrivilege = {
    ...baseline,
    relations: baseline.relations.map((row) =>
      row.relname === 'inference_operation'
        ? {
            ...row,
            privileges: { ...row.privileges, SELECT: false },
          }
        : row,
    ),
  };
  assert.equal(
    validateProtectedSession(missingPrivilege, TARGET, 'runtime'),
    'not-authorized',
  );

  const excessColumn = {
    ...baseline,
    columns: [
      ...baseline.columns,
      {
        relname: 'story',
        attname: 'title',
        attnum: 9,
        privileges: { SELECT: true, INSERT: false, UPDATE: false, REFERENCES: false },
      },
    ],
  };
  assert.equal(validateProtectedSession(excessColumn, TARGET, 'runtime'), 'not-authorized');
});

test('runLocked method gate and commit-unknown are distinct from confirmed refusal', async () => {
  let callbackInvoked = false;
  const store = createCustodyStore(
    {
      transaction: async () => {
        throw new Error('transaction must not run for disallowed method');
      },
    },
    trustedAuthority('runtime'),
  );

  const wrongMethod = await store.runLocked(
    'publishScopeSnapshot',
    'admission',
    async () => {
      callbackInvoked = true;
      return 1;
    },
  );
  assert.equal(wrongMethod.kind, 'refused');
  assert.equal(wrongMethod.code, 'not-authorized');
  assert.equal(callbackInvoked, false);

  const operatorStore = createCustodyStore(
    {
      transaction: async () => {
        throw new Error('transaction must not run for runtime dispatch');
      },
    },
    trustedAuthority('operator'),
  );
  const operatorWrong = await operatorStore.runLocked(
    'authorizeDispatch',
    'dispatch',
    async () => 1,
  );
  assert.equal(operatorWrong.kind, 'refused');
  assert.equal(operatorWrong.code, 'not-authorized');

  const ambiguous = createCustodyStore(
    {
      transaction: async () => {
        throw new DatabaseTransactionError('commit-unknown', 'ambiguous commit');
      },
    },
    trustedAuthority('runtime'),
  );
  const unknown = await ambiguous.runLocked('inspectOperation', 'inspection', async () => 1);
  assert.equal(unknown.kind, 'unknown');
  assert.equal(unknown.code, 'commit-unknown');

  const confirmed = createCustodyStore(
    {
      transaction: async () => {
        throw new DatabaseTransactionError('application', 'definite rollback');
      },
    },
    trustedAuthority('runtime'),
  );
  const refused = await confirmed.runLocked('inspectOperation', 'inspection', async () => 1);
  assert.equal(refused.kind, 'refused');
  assert.notEqual(refused.code, 'commit-unknown');
});

test('platform policy parser accepts enabled fixture row', () => {
  const route = routeAuthority();
  const row = parseStorytellerCurrentPlatformPolicyRow({
    revision: 1,
    profile: platformProfile(),
    routeMap: {
      schemaVersion: 1,
      revision: 1,
      routes: [
        {
          route: ROUTE_ID,
          provider: PROVIDER,
          model: MODEL,
          priceVersion: route.priceVersion,
          fundingModes: ['prepaid'],
          executionPolicyDigest: route.executionPolicyDigest,
          sourceDigest: E1_SOURCE_DIGEST,
        },
      ],
    },
    enabled: true,
  });
  assert.equal(row.enabled, true);
});

// ---- IF-E1-19 T01: permanent tombstone transition (mocked publish) ----

const RETIRE_ACCOUNT = '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const DB_NOW = new Date('2026-12-01T10:00:00.123Z');
const OLD_RETIRED_AT = '2026-06-01T00:00:00.000Z';

function acctDef(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    version: 1,
    scope: 'account' as const,
    metric: 'requests' as const,
    limit: '100',
    window: { kind: 'rolling' as const, durationSeconds: 3600 },
    ...over,
  } as BudgetScopeSnapshotV1['definitions'][number];
}

function acctSnap(
  revision: number,
  definitions: BudgetScopeSnapshotV1['definitions'],
  retired: BudgetScopeSnapshotV1['retired'] = [],
): BudgetScopeSnapshotV1 {
  return {
    schemaVersion: 1,
    scope: 'account',
    scopeKey: RETIRE_ACCOUNT,
    revision,
    definitions,
    retired,
  };
}

function platSnap(
  revision: number,
  definitions: BudgetScopeSnapshotV1['definitions'],
  retired: BudgetScopeSnapshotV1['retired'] = [],
): BudgetScopeSnapshotV1 {
  return {
    schemaVersion: 1,
    scope: 'platform',
    scopeKey: 'platform',
    revision,
    definitions: definitions.map((d) => ({ ...d, scope: 'platform' as const })),
    retired: retired.map((r) => ({
      ...r,
      definition: { ...r.definition, scope: 'platform' as const },
    })),
  };
}

function publishMock(current: BudgetScopeSnapshotV1 | null) {
  const inserts: Array<{ table: unknown; values: any }> = [];
  const updates: unknown[] = [];
  const chain = (rows: unknown[]) => {
    const q: any = {
      from(table: unknown) {
        q.table = table;
        return q;
      },
      where: () => q,
      limit: () => q,
      for: () => q,
      then: (res: (v: unknown[]) => unknown, rej?: (e: unknown) => unknown) => {
        const out =
          q.table === usageBudgetScopeCurrent
            ? current
              ? [{ revision: current.revision }]
              : []
            : current
              ? [
                  {
                    snapshot: current,
                    snapshotHash: computeScopeSnapshotHash(current),
                  },
                ]
              : [];
        void rows;
        return Promise.resolve(out).then(res, rej);
      },
    };
    return q;
  };
  const tx: any = {
    select: () => chain([]),
    insert: (table: unknown) => ({
      values: (values: any) => {
        inserts.push({ table, values });
        return { returning: async () => [{ revision: values.revision }] };
      },
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => {
            updates.push(1);
            return [{ revision: 1 }];
          },
        }),
      }),
    }),
  };
  return { tx, inserts, updates };
}

async function publish(
  current: BudgetScopeSnapshotV1 | null,
  next: unknown,
  expectedRevision: number | null,
  scope: 'account' | 'platform' = 'account',
) {
  const mock = publishMock(current);
  let historyCalls = 0;
  let historyRequest: any = null;
  const result = await publishScopeSnapshot(
    mock.tx,
    {
      scope,
      scopeKey: scope === 'platform' ? 'platform' : RETIRE_ACCOUNT,
      expectedRevision,
      snapshot: next,
      operatorRole: 'if_e1_operator',
      verifyHistory: async (_tx, request) => {
        historyCalls += 1;
        historyRequest = request;
        return { kind: 'ok', value: undefined };
      },
    },
    DB_NOW,
  );
  return { result, ...mock, historyCalls, historyRequest };
}

function assertNoWrite(r: Awaited<ReturnType<typeof publish>>) {
  assert.equal(r.inserts.length, 0);
  assert.equal(r.updates.length, 0);
}

test('account retirement: explicit marker is DB-stamped, prior markers byte-exact, receipt carries retired', async () => {
  const prior = { definition: acctDef('old-one'), retiredAt: OLD_RETIRED_AT };
  const current = acctSnap(2, [acctDef('keep'), acctDef('gone')], [prior]);
  const next = acctSnap(
    3,
    [acctDef('keep')],
    [
      prior,
      { definition: acctDef('gone'), retiredAt: '2000-01-01T00:00:00.000Z' },
    ],
  );
  const r = await publish(current, next, 2);
  assert.equal(r.result.kind, 'ok');
  if (r.result.kind !== 'ok') return;
  const stamped = {
    definition: acctDef('gone'),
    retiredAt: DB_NOW.toISOString(),
  };
  assert.deepEqual(r.result.value.retired, [stamped]);
  const normalized = acctSnap(3, [acctDef('keep')], [prior, stamped]);
  assert.equal(r.result.value.snapshotHash, computeScopeSnapshotHash(normalized));
  assert.equal(r.inserts.length >= 1, true);
  assert.equal(r.inserts[0]!.table, usageBudgetScopeRevision);
  assert.equal(
    JSON.stringify(r.inserts[0]!.values.snapshot),
    JSON.stringify(normalized),
  );
  assert.equal(r.inserts[0]!.values.snapshotHash, r.result.value.snapshotHash);
  assert.equal(r.historyCalls, 1);
  assert.equal(r.historyRequest.dbNowMs, DB_NOW.getTime());
  assert.equal(
    JSON.stringify(r.historyRequest.nextSnapshot),
    JSON.stringify(normalized),
  );
  assert.equal(r.result.value.publicationReceipt.snapshotHash, r.result.value.snapshotHash);
});

test('no retirement keeps the receipt shape without a retired field', async () => {
  const current = acctSnap(1, [acctDef('keep')]);
  const next = acctSnap(2, [acctDef('keep', { version: 2, limit: '200' })]);
  const r = await publish(current, next, 1);
  assert.equal(r.result.kind, 'ok');
  if (r.result.kind !== 'ok') return;
  assert.equal('retired' in r.result.value, false);
});

test('platform retirement is invalid-history before history and writes', async () => {
  const current = platSnap(1, [acctDef('cap')]);
  const next = platSnap(
    2,
    [],
    [{ definition: acctDef('cap'), retiredAt: DB_NOW.toISOString() }],
  );
  const r = await publish(current, next, 1, 'platform');
  assert.deepEqual(r.result, { kind: 'refused', code: 'invalid-history' });
  assert.equal(r.historyCalls, 0);
  assertNoWrite(r);
});

test('existing platform tombstone is carried unchanged without restamp', async () => {
  const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
  const current = platSnap(1, [acctDef('cap')], [prior]);
  const next = platSnap(2, [acctDef('cap')], [prior]);
  const r = await publish(current, next, 1, 'platform');
  assert.equal(r.result.kind, 'ok');
  if (r.result.kind !== 'ok') return;
  assert.equal('retired' in r.result.value, false);
  assert.equal(r.inserts[0]!.values.snapshot.retired[0].retiredAt, OLD_RETIRED_AT);
});

const negatives: Array<[string, () => { current: BudgetScopeSnapshotV1; next: unknown; expected: number }]> = [
  [
    'omitted prior tombstone',
    () => {
      const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
      return {
        current: acctSnap(1, [acctDef('keep')], [prior]),
        next: acctSnap(2, [acctDef('keep')]),
        expected: 1,
      };
    },
  ],
  [
    'changed prior marker timestamp',
    () => {
      const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
      return {
        current: acctSnap(1, [acctDef('keep')], [prior]),
        next: acctSnap(2, [acctDef('keep')], [
          { ...prior, retiredAt: '2026-06-02T00:00:00.000Z' },
        ]),
        expected: 1,
      };
    },
  ],
  [
    'changed prior marker definition',
    () => {
      const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
      return {
        current: acctSnap(1, [acctDef('keep')], [prior]),
        next: acctSnap(2, [acctDef('keep')], [
          { ...prior, definition: acctDef('old', { limit: '101' }) },
        ]),
        expected: 1,
      };
    },
  ],
  [
    'same-ID reuse as active after retirement',
    () => {
      const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
      return {
        current: acctSnap(1, [acctDef('keep')], [prior]),
        next: acctSnap(2, [acctDef('keep'), acctDef('old', { version: 2 })], [prior]),
        expected: 1,
      };
    },
  ],
  [
    'same-ID reuse with marker dropped',
    () => {
      const prior = { definition: acctDef('old'), retiredAt: OLD_RETIRED_AT };
      return {
        current: acctSnap(1, [acctDef('keep')], [prior]),
        next: acctSnap(2, [acctDef('keep'), acctDef('old')]),
        expected: 1,
      };
    },
  ],
  [
    'omission of active without tombstone',
    () => ({
      current: acctSnap(1, [acctDef('keep'), acctDef('gone')]),
      next: acctSnap(2, [acctDef('keep')]),
      expected: 1,
    }),
  ],
  [
    'invented tombstone for never-active ID',
    () => ({
      current: acctSnap(1, [acctDef('keep')]),
      next: acctSnap(2, [acctDef('keep')], [
        { definition: acctDef('ghost'), retiredAt: DB_NOW.toISOString() },
      ]),
      expected: 1,
    }),
  ],
  [
    'tombstone whose definition differs from previous active',
    () => ({
      current: acctSnap(1, [acctDef('keep'), acctDef('gone')]),
      next: acctSnap(2, [acctDef('keep')], [
        { definition: acctDef('gone', { limit: '5' }), retiredAt: DB_NOW.toISOString() },
      ]),
      expected: 1,
    }),
  ],
  [
    'initial publication inventing a retired marker',
    () => ({
      current: null as unknown as BudgetScopeSnapshotV1,
      next: acctSnap(1, [acctDef('keep')], [
        { definition: acctDef('ghost'), retiredAt: OLD_RETIRED_AT },
      ]),
      expected: null as unknown as number,
    }),
  ],
  [
    'same-revision alias of a retired definition under a new ID',
    () => ({
      current: acctSnap(1, [acctDef('keep'), acctDef('gone')]),
      next: acctSnap(
        2,
        [acctDef('keep'), acctDef('fresh', { limit: '999' })],
        [{ definition: acctDef('gone'), retiredAt: DB_NOW.toISOString() }],
      ),
      expected: 1,
    }),
  ],
  [
    'revision number mismatch',
    () => ({
      current: acctSnap(1, [acctDef('keep')]),
      next: acctSnap(3, [acctDef('keep')]),
      expected: 1,
    }),
  ],
  [
    'same-limit version bump',
    () => ({
      current: acctSnap(1, [acctDef('keep')]),
      next: acctSnap(2, [acctDef('keep', { version: 2 })]),
      expected: 1,
    }),
  ],
  [
    'limit change without version bump',
    () => ({
      current: acctSnap(1, [acctDef('keep')]),
      next: acctSnap(2, [acctDef('keep', { limit: '5' })]),
      expected: 1,
    }),
  ],
];

for (const [name, build] of negatives) {
  test(`retirement integrity refuses invalid-history: ${name}`, async () => {
    const { current, next, expected } = build();
    const r = await publish(current, next, expected);
    assert.deepEqual(r.result, { kind: 'refused', code: 'invalid-history' });
    assert.equal(r.historyCalls, 0);
    assertNoWrite(r);
  });
}

test('stale expectedRevision is a conflict with no insert and no history call', async () => {
  const current = acctSnap(2, [acctDef('keep'), acctDef('gone')]);
  const next = acctSnap(
    3,
    [acctDef('keep')],
    [{ definition: acctDef('gone'), retiredAt: DB_NOW.toISOString() }],
  );
  const r = await publish(current, next, 1);
  assert.deepEqual(r.result, { kind: 'refused', code: 'conflict' });
  assert.equal(r.historyCalls, 0);
  assertNoWrite(r);
});

test('history refusal leaves no write and exact refusal code', async () => {
  const mock = publishMock(acctSnap(1, [acctDef('keep'), acctDef('gone')]));
  const result = await publishScopeSnapshot(
    mock.tx,
    {
      scope: 'account',
      scopeKey: RETIRE_ACCOUNT,
      expectedRevision: 1,
      snapshot: acctSnap(
        2,
        [acctDef('keep')],
        [{ definition: acctDef('gone'), retiredAt: DB_NOW.toISOString() }],
      ),
      operatorRole: 'if_e1_operator',
      verifyHistory: async () => ({ kind: 'refused', code: 'unresolved-liability' }),
    },
    DB_NOW,
  );
  assert.deepEqual(result, { kind: 'refused', code: 'unresolved-liability' });
  assert.equal(mock.inserts.length, 0);
});

test('semanticDefinitionKey ignores ID, version and limit but not metric, selector or period', () => {
  const a = acctDef('a');
  assert.equal(
    semanticDefinitionKey(a),
    semanticDefinitionKey(acctDef('b', { version: 9, limit: '1' })),
  );
  assert.notEqual(semanticDefinitionKey(a), semanticDefinitionKey(acctDef('a', { metric: 'microusd' })));
  assert.notEqual(
    semanticDefinitionKey(a),
    semanticDefinitionKey(acctDef('a', { selector: { route: 'r1' } })),
  );
  assert.notEqual(
    semanticDefinitionKey(a),
    semanticDefinitionKey(acctDef('a', { window: { kind: 'rolling', durationSeconds: 60 } })),
  );
});
