import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { DatabaseTransactionError, type Database } from '@offscreen/db';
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
import { inferenceOperation as inferenceOperationForNames } from '../src/schema/operations.js';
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
import {
  baseSessionSnapshot as fixtureSnapshot,
  FINANCE_TABLE_NAMES,
  mutableColumns,
  OPERATOR_INSERT_TABLES,
  realColumnNames,
  realTableColumns,
  RUNTIME_INSERT_TABLES,
  UNRELATED,
  withColumnFlag,
  withoutColumn,
  withRelationFlag,
  withRelationPatch,
  type ColumnFlag,
  type RelationFlag,
  type Role,
} from './fixture/protected-session.js';
import {
  EXPECTED_ORDER,
  fakeDatabase,
  positiveTranscript,
  type Row,
  type StatementKind,
  type Transcript,
} from './fixture/catalog-transcript.js';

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

function baseSessionSnapshot(role: 'runtime' | 'operator'): ProtectedSessionSnapshot {
  return fixtureSnapshot(role, TARGET);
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

const ROLES: readonly Role[] = ['runtime', 'operator'];
const RELATION_FLAGS: readonly RelationFlag[] = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
];
const COLUMN_FLAGS: readonly ColumnFlag[] = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'];

function verdict(snapshot: ProtectedSessionSnapshot, role: Role = 'runtime') {
  return validateProtectedSession(snapshot, TARGET, role);
}

function assertRefused(snapshot: ProtectedSessionSnapshot, label: string, role: Role = 'runtime') {
  assert.equal(verdict(snapshot, role), 'not-authorized', label);
}

function malformed(value: unknown): ProtectedSessionSnapshot {
  return value as ProtectedSessionSnapshot;
}

test('validateProtectedSession accepts the realistic effective matrix for both roles', () => {
  for (const role of ROLES) {
    const snapshot = baseSessionSnapshot(role);
    assert.equal(verdict(snapshot, role), 'ok', role);

    // Realistic effective inheritance: immutable columns are SELECT-able and
    // (where the table allows INSERT) INSERT-able, but never UPDATE-able.
    const relations = snapshot.relations;
    const columns = snapshot.columns;
    assert.equal(relations.length >= 19, true);
    for (const table of FINANCE_TABLE_NAMES) {
      const row = relations.find((r) => r.schemaName === 'public' && r.relname === table);
      const insert = (role === 'runtime' ? RUNTIME_INSERT_TABLES : OPERATOR_INSERT_TABLES).has(table);
      assert.equal(row?.privileges.SELECT, true, `${role} ${table} table SELECT`);
      assert.equal(row?.privileges.INSERT, insert, `${role} ${table} table INSERT`);
      const mutable = mutableColumns(table, role);
      for (const column of columns.filter((c) => c.schemaName === 'public' && c.relname === table)) {
        assert.equal(column.privileges.SELECT, true);
        assert.equal(column.privileges.INSERT, insert);
        assert.equal(column.privileges.UPDATE, mutable.includes(column.attname));
        assert.equal(column.privileges.REFERENCES, false);
      }
    }
  }
});

test('validateProtectedSession fixture mutable and identity columns exist in the real schema', () => {
  const real = realTableColumns();
  assert.equal(real.size, 19);
  for (const table of FINANCE_TABLE_NAMES) {
    const names = real.get(table);
    assert.ok(names && names.length > 0, table);
    for (const role of ROLES) {
      for (const column of mutableColumns(table, role)) {
        assert.ok(names.includes(column), `${table}.${column}`);
      }
    }
  }
  assert.ok(real.get('story')?.includes('id'));
  assert.ok(real.get('story')?.includes('owner_id'));
  assert.ok((real.get('story')?.length ?? 0) > 2);
  assert.deepEqual(real.get('user'), ['id', 'name', 'email', 'email_verified']);
  assert.ok(realColumnNames(inferenceOperationForNames).includes('id'));
});

test('validateProtectedSession role-specific INSERT rights are not interchangeable', () => {
  assertRefused(baseSessionSnapshot('runtime'), 'runtime facts as operator', 'operator');
  assertRefused(baseSessionSnapshot('operator'), 'operator facts as runtime', 'runtime');
});

test('validateProtectedSession matrix: session, target, role, ownership and schema negatives refuse', () => {
  const baseline = baseSessionSnapshot('runtime');
  const cases: ReadonlyArray<readonly [string, Partial<Record<string, unknown>>]> = [
    ['wrong oid', { databaseOid: TARGET.databaseOid + 1 }],
    ['wrong database name', { currentDatabase: 'postgres' }],
    ['wrong session user', { sessionUser: TARGET.operatorRole }],
    ['wrong current user', { currentUser: TARGET.operatorRole }],
    ['query failed', { queryFailed: true }],
    ['relation overflow', { relationOverflow: true }],
    ['column overflow', { columnOverflow: true }],
    ['in recovery', { inRecovery: true }],
    ['temp schema', { tempSchema: 'pg_temp_3' }],
    ['cannot login', { roleCanLogin: false }],
    ['superuser', { roleSuper: true }],
    ['createrole', { roleCreateRole: true }],
    ['createdb role', { roleCreateDb: true }],
    ['replication', { roleReplication: true }],
    ['bypassrls', { roleBypassRls: true }],
    ['cross membership', { crossProtectedMembership: true }],
    ['owns database', { ownsDatabase: true }],
    ['owns public schema', { ownsPublicSchema: true }],
    ['owns user relation', { ownsUserRelation: true }],
    ['database CREATE', { canCreateDb: true }],
    ['database TEMP', { canTempDb: true }],
    ['public CREATE', { canCreatePublic: true }],
    ['unexpected schema privilege', { unexpectedSchemaPrivilege: true }],
    ['unexpected schema privilege absent', { unexpectedSchemaPrivilege: undefined }],
    ['no connect', { canConnect: false }],
    ['no public usage', { canUsagePublic: false }],
    ['grant option', { grantOptionOnFinance: true }],
    ['security definer', { unauthorizedSecurityDefinerCount: 1 }],
    ['non-boolean flag', { ownsDatabase: 0 }],
    [
      'public ACL permitted-right row',
      {
        publicFinanceGrants: [
          { relname: 'inference_operation', attname: null, privilege: 'SELECT', grantable: false },
        ],
      },
    ],
    [
      'public ACL column row',
      {
        publicFinanceGrants: [
          { relname: 'generation', attname: 'id', privilege: 'SELECT', grantable: false },
        ],
      },
    ],
    ['public ACL empty-privilege row', { publicFinanceGrants: [{ relname: 'generation', attname: null, privilege: '', grantable: false }] }],
  ];
  for (const [label, patch] of cases) {
    assertRefused(malformed({ ...baseline, ...patch }), label);
  }
});

test('validateProtectedSession refuses every wrong table flag on every relation for both roles', () => {
  for (const role of ROLES) {
    const baseline = baseSessionSnapshot(role);
    assert.equal(verdict(baseline, role), 'ok');
    for (const relation of baseline.relations) {
      for (const flag of RELATION_FLAGS) {
        const flipped = withRelationFlag(
          baseline,
          relation.schemaName,
          relation.relname,
          flag,
          !relation.privileges[flag],
        );
        assertRefused(flipped, `${role} ${relation.schemaName}.${relation.relname} table ${flag}`, role);
      }
    }
  }
});

test('validateProtectedSession refuses every wrong column flag on every column for both roles', () => {
  for (const role of ROLES) {
    const baseline = baseSessionSnapshot(role);
    for (const column of baseline.columns) {
      for (const flag of COLUMN_FLAGS) {
        const flipped = withColumnFlag(
          baseline,
          column.schemaName,
          column.relname,
          column.attname,
          flag,
          !column.privileges[flag],
        );
        assertRefused(
          flipped,
          `${role} ${column.schemaName}.${column.relname}.${column.attname} column ${flag}`,
          role,
        );
      }
    }
  }
});

test('validateProtectedSession refuses table UPDATE even when every column is updatable', () => {
  for (const role of ROLES) {
    const baseline = baseSessionSnapshot(role);
    const table = 'inference_operation';
    let snapshot = withRelationFlag(baseline, 'public', table, 'UPDATE', true);
    for (const column of snapshot.columns.filter((c) => c.relname === table && c.schemaName === 'public')) {
      snapshot = withColumnFlag(snapshot, 'public', table, column.attname, 'UPDATE', true);
    }
    assertRefused(snapshot, `${role} full table update`, role);
  }
});

test('validateProtectedSession refuses extra rights on permitted and unrelated columns and relations', () => {
  const baseline = baseSessionSnapshot('runtime');
  assertRefused(
    withColumnFlag(baseline, 'public', 'inference_operation', 'id', 'REFERENCES', true),
    'REFERENCES on permitted select column',
  );
  assertRefused(
    withColumnFlag(baseline, 'public', 'storyteller_run', 'reserved_microusd', 'INSERT', true),
    'INSERT on permitted update column of non-insert table',
  );
  assertRefused(
    withColumnFlag(baseline, 'public', 'user', 'email', 'SELECT', true),
    'identity email SELECT',
  );
  assertRefused(
    withColumnFlag(baseline, 'public', 'story', 'owner_id', 'UPDATE', true),
    'story owner_id UPDATE',
  );
  assertRefused(
    withRelationFlag(baseline, 'public', 'user', 'SELECT', true),
    'identity table SELECT',
  );
  assertRefused(
    withRelationFlag(baseline, UNRELATED.sameNameElsewhere.schemaName, 'inference_operation', 'SELECT', true),
    'same-name nonpublic relation SELECT',
  );
  assertRefused(
    withRelationFlag(baseline, 'public', UNRELATED.zeroColumn.relname, 'SELECT', true),
    'zero-column relation SELECT',
  );
  assertRefused(
    withColumnFlag(baseline, 'public', UNRELATED.publicTable.relname, 'payload', 'SELECT', true),
    'unrelated column SELECT',
  );
});

test('validateProtectedSession refuses missing, duplicate, orphan, malformed and miscounted rows', () => {
  for (const role of ROLES) {
    const baseline = baseSessionSnapshot(role);
    const dropColumn = (relname: string, attname: string) =>
      withRelationPatch(
        withoutColumn(baseline, 'public', relname, attname),
        'public',
        relname,
        {
          columnCount:
            (baseline.relations.find((r) => r.schemaName === 'public' && r.relname === relname)
              ?.columnCount ?? 0) - 1,
        },
      );
    // Missing named mutable columns / identity columns, with a consistent count so the
    // refusal is attributable to the missing required column and not only the count.
    assertRefused(dropColumn('inference_operation', 'revision'), `${role} missing mutable`, role);
    assertRefused(dropColumn('storyteller_funding', 'stopped'), `${role} missing mutable 2`, role);
    assertRefused(dropColumn('story', 'owner_id'), `${role} missing story owner_id`, role);
    assertRefused(dropColumn('story', 'id'), `${role} missing story id`, role);
    assertRefused(dropColumn('user', 'id'), `${role} missing user id`, role);
    if (role === 'operator') {
      assertRefused(dropColumn('usage_budget_scope_current', 'revision'), 'missing operator-only', role);
    }
    // Missing relation.
    assertRefused(
      malformed({
        ...baseline,
        relations: baseline.relations.filter((r) => r.relname !== 'generation'),
        columns: baseline.columns.filter((c) => c.relname !== 'generation'),
      }),
      `${role} missing relation`,
      role,
    );
    // Count mismatch both directions and without removing rows.
    for (const delta of [1, -1]) {
      const count =
        baseline.relations.find((r) => r.schemaName === 'public' && r.relname === 'generation')!
          .columnCount + delta;
      assertRefused(withRelationPatch(baseline, 'public', 'generation', { columnCount: count }), `${role} count ${delta}`, role);
    }
    assertRefused(
      withRelationPatch(baseline, 'public', UNRELATED.zeroColumn.relname, { columnCount: 1 }),
      `${role} zero-column count mismatch`,
      role,
    );
    // Required relation with zero columns or wrong kind.
    assertRefused(withRelationPatch(baseline, 'public', 'user', { relkind: 'v' }), `${role} view user`, role);
    assertRefused(
      withRelationPatch(baseline, 'public', 'generation', { relkind: 'z' }),
      `${role} unknown kind`,
      role,
    );
    // Duplicate relation identity.
    assertRefused(
      malformed({ ...baseline, relations: [...baseline.relations, baseline.relations[0]] }),
      `${role} duplicate relation`,
      role,
    );
    // Duplicate column name and duplicate attnum.
    const firstColumn = baseline.columns[0]!;
    assertRefused(
      malformed({ ...baseline, columns: [...baseline.columns, firstColumn] }),
      `${role} duplicate column`,
      role,
    );
    const sameRelation = baseline.columns.filter(
      (c) => c.schemaName === firstColumn.schemaName && c.relname === firstColumn.relname,
    );
    const attnumClash = baseline.columns.map((c) =>
      c === sameRelation[1] ? { ...c, attnum: sameRelation[0]!.attnum } : c,
    );
    assertRefused(malformed({ ...baseline, columns: attnumClash }), `${role} duplicate attnum`, role);
    // Orphan column in unknown relation and same name in wrong schema.
    assertRefused(
      malformed({
        ...baseline,
        columns: [
          ...baseline.columns,
          { ...firstColumn, relname: 'ghost_table', attname: 'x', attnum: 1 },
        ],
      }),
      `${role} orphan column`,
      role,
    );
    assertRefused(
      malformed({
        ...baseline,
        columns: baseline.columns.map((c, i) => (i === 0 ? { ...c, schemaName: 'ghost_schema' } : c)),
      }),
      `${role} column wrong schema`,
      role,
    );
    // Malformed identifiers, numbers and flags.
    const col0 = baseline.columns[0]!;
    const rel0 = baseline.relations[0]!;
    const withCol0 = (patch: Record<string, unknown>) =>
      malformed({ ...baseline, columns: baseline.columns.map((c, i) => (i === 0 ? { ...c, ...patch } : c)) });
    const withRel0 = (patch: Record<string, unknown>) =>
      malformed({ ...baseline, relations: baseline.relations.map((r, i) => (i === 0 ? { ...r, ...patch } : r)) });
    for (const attnum of [0, -1, 1.5, Number.NaN, '1', undefined]) {
      assertRefused(withCol0({ attnum }), `${role} attnum ${String(attnum)}`, role);
    }
    for (const attname of ['', undefined, 5, 'a\u0000b', 'x'.repeat(64)]) {
      assertRefused(withCol0({ attname }), `${role} attname ${String(attname)}`, role);
    }
    for (const schemaName of ['', undefined, 5]) {
      assertRefused(withCol0({ schemaName }), `${role} column schema ${String(schemaName)}`, role);
      assertRefused(withRel0({ schemaName }), `${role} relation schema ${String(schemaName)}`, role);
    }
    for (const relname of ['', undefined]) {
      assertRefused(withRel0({ relname }), `${role} relname ${String(relname)}`, role);
    }
    for (const columnCount of [-1, 1.5, Number.NaN, '3', undefined, 10_001]) {
      assertRefused(withRel0({ columnCount }), `${role} columnCount ${String(columnCount)}`, role);
    }
    const missingFlagColumn = { ...col0.privileges } as Record<string, unknown>;
    delete missingFlagColumn.REFERENCES;
    assertRefused(withCol0({ privileges: missingFlagColumn }), `${role} column missing flag`, role);
    assertRefused(withCol0({ privileges: { ...col0.privileges, SELECT: 1 } }), `${role} column non-boolean`, role);
    assertRefused(withCol0({ privileges: { ...col0.privileges, EXTRA: false } }), `${role} column extra key`, role);
    assertRefused(withCol0({ privileges: undefined }), `${role} column no privileges`, role);
    const missingFlagRelation = { ...rel0.privileges } as Record<string, unknown>;
    delete missingFlagRelation.MAINTAIN;
    assertRefused(withRel0({ privileges: missingFlagRelation }), `${role} relation missing flag`, role);
    assertRefused(withRel0({ privileges: { ...rel0.privileges, TRIGGER: 'f' } }), `${role} relation non-boolean`, role);
    // Overflow of actual arrays.
    assertRefused(
      malformed({ ...baseline, columns: Array.from({ length: 10_001 }, () => firstColumn) }),
      `${role} column array overflow`,
      role,
    );
    assertRefused(
      malformed({ ...baseline, relations: Array.from({ length: 10_001 }, () => rel0) }),
      `${role} relation array overflow`,
      role,
    );
    assertRefused(malformed({ ...baseline, columns: undefined }), `${role} columns absent`, role);
  }
});

test('validateProtectedSession refuses any sequence right, duplicate or malformed sequence', () => {
  const baseline = baseSessionSnapshot('runtime');
  const sequence = baseline.sequences[0]!;
  for (const flag of ['usage', 'select', 'update'] as const) {
    assertRefused(
      malformed({ ...baseline, sequences: [{ ...sequence, [flag]: true }] }),
      `sequence ${flag}`,
    );
  }
  assertRefused(malformed({ ...baseline, sequences: [sequence, sequence] }), 'duplicate sequence');
  assertRefused(
    malformed({ ...baseline, sequences: [{ ...sequence, schemaName: '' }] }),
    'sequence blank schema',
  );
  assertRefused(
    malformed({ ...baseline, sequences: [{ ...sequence, usage: undefined }] }),
    'sequence missing flag',
  );
  assertRefused(
    malformed({ ...baseline, sequences: [{ ...sequence, relname: 'generation', schemaName: 'public' }] }),
    'sequence colliding with relation identity',
  );
  assertRefused(
    malformed({ ...baseline, sequences: [{ ...sequence, relname: 'other_seq', schemaName: 'app_private', usage: true }] }),
    'nonpublic sequence usage',
  );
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

// ---- Actual runLocked + strict catalog producer against a pg-shaped transcript ----
// SQL semantics are NOT RUN here: the transcript is a fake of realistic pg rows.

const CATALOG_KINDS: readonly StatementKind[] = EXPECTED_ORDER.slice(2);

async function drive(
  role: Role,
  mutate: (transcript: Transcript) => void = () => undefined,
  override: Parameters<typeof fakeDatabase>[1] = {},
) {
  const transcript = positiveTranscript(role, TARGET);
  mutate(transcript);
  const harness = fakeDatabase(transcript, override);
  const store = createCustodyStore(harness.database, trustedAuthority(role));
  let calls = 0;
  const result = await store.runLocked('inspectOperation', 'inspection', async () => {
    calls += 1;
    return 'reached';
  });
  return { result, calls, harness };
}

function patchRows(transcript: Transcript, kind: StatementKind, fn: (rows: Row[]) => Row[]) {
  (transcript as Record<StatementKind, readonly Row[]>)[kind] = fn(
    transcript[kind].map((row) => ({ ...row })),
  );
}

function patchFirst(transcript: Transcript, kind: StatementKind, patch: Row) {
  patchRows(transcript, kind, (rows) => [{ ...(rows[0] as Row), ...patch }, ...rows.slice(1)]);
}

function assertNotAuthorized(outcome: Awaited<ReturnType<typeof drive>>, label: string) {
  assert.deepEqual(
    { kind: outcome.result.kind, code: (outcome.result as { code?: string }).code, calls: outcome.calls },
    { kind: 'refused', code: 'not-authorized', calls: 0 },
    label,
  );
}

for (const role of ROLES) {
  test(`runLocked ${role}: positive transcript reaches the callback once after lock and every catalog read`, async () => {
    const outcome = await drive(role);
    assert.deepEqual(outcome.result, { kind: 'ok', value: 'reached' });
    assert.equal(outcome.calls, 1);
    assert.deepEqual(
      outcome.harness.recorded.map((entry) => entry.kind),
      EXPECTED_ORDER,
    );
    assert.equal(outcome.harness.policies.length, 1);
  });
}

test('catalog SQL: temp NULLIF, either-endpoint membership, ownership scope, grant option, census scope', async () => {
  const { harness } = await drive('runtime');
  const byKind = new Map(harness.recorded.map((entry) => [entry.kind, entry]));
  const text = (kind: StatementKind) => (byKind.get(kind) as { sql: string }).sql;

  assert.match(text('session'), /NULLIF\(pg_my_temp_schema\(\), 0::oid\)::text AS temp_schema/);

  const membership = byKind.get('membership') as { sql: string; params: readonly unknown[] };
  assert.match(membership.sql, /member_role\.rolname IN \(\$1, \$2\)\s+OR parent_role\.rolname IN \(\$3, \$4\)/);
  assert.deepEqual(membership.params, [
    TARGET.runtimeRole,
    TARGET.operatorRole,
    TARGET.runtimeRole,
    TARGET.operatorRole,
  ]);
  assert.match(membership.sql, /pg_auth_members/);

  const ownership = text('ownership');
  assert.match(ownership, /pg_catalog\.pg_namespace n[\s\S]*nspowner/);
  assert.match(ownership, /pg_catalog\.pg_proc p[\s\S]*proowner/);
  assert.match(ownership, /pg_catalog\.pg_class c[\s\S]*relowner/);
  assert.match(ownership, /pg_catalog\.pg_database d[\s\S]*datdba/);

  for (const kind of ['ownership', 'privileges', 'relations', 'columns', 'sequences'] as const) {
    const sqlText = text(kind);
    assert.match(sqlText, /n\.nspname NOT IN \('pg_catalog', 'information_schema', 'pg_toast'\)/, kind);
    assert.match(sqlText, /\^pg_\(temp\|toast_temp\)_\[0-9\]\+\$/, kind);
    assert.doesNotMatch(sqlText, /NOT LIKE 'pg_%'/, kind);
    assert.doesNotMatch(sqlText, /n\.nspname = 'public'\s+AND c\.relkind/, kind);
  }
  assert.match(text('privileges'), /has_schema_privilege\(current_user, n\.oid, 'CREATE'\)/);
  assert.match(text('privileges'), /n\.nspname <> 'public'[\s\S]*'USAGE'/);

  const relations = text('relations');
  assert.match(relations, /n\.nspname::text AS nspname/);
  assert.match(relations, /c\.relkind IN \('r', 'p', 'v', 'm', 'f'\)/);
  assert.match(relations, /attnum > 0\s+AND NOT a\.attisdropped/);
  assert.match(relations, /ORDER BY n\.nspname, c\.relname\s+LIMIT 10001/);
  for (const right of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) {
    assert.match(relations, new RegExp(`has_table_privilege\\(current_user, c\\.oid, '${right}'\\)`));
  }
  assert.match(text('columns'), /ORDER BY n\.nspname, c\.relname, a\.attnum\s+LIMIT 10001/);
  for (const right of ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES']) {
    assert.match(text('columns'), new RegExp(`has_column_privilege\\(current_user, a\\.attrelid, a\\.attnum, '${right}'\\)`));
  }
  assert.match(text('sequences'), /LIMIT 10001/);

  const grant = text('grant-option');
  assert.match(grant, /has_database_privilege\(current_user, current_database\(\), 'CONNECT WITH GRANT OPTION'\)/);
  assert.match(grant, /has_schema_privilege\(current_user, 'public', 'USAGE WITH GRANT OPTION'\)/);
  for (const right of ['SELECT', 'INSERT', 'UPDATE']) {
    assert.match(grant, new RegExp(`has_table_privilege\\(current_user, c\\.oid, '${right} WITH GRANT OPTION'\\)`));
    assert.match(grant, new RegExp(`has_column_privilege\\(current_user, a\\.attrelid, a\\.attnum, '${right} WITH GRANT OPTION'\\)`));
  }
  assert.match(grant, /EXISTS/);
  assert.match(text('public-acl'), /acl\.grantee = 0/);
  assert.equal(
    harness.recorded.filter((entry) => entry.kind === 'relations').length,
    1,
    'set-based: one relation query, not one per relation',
  );
});

type Negative = [string, (transcript: Transcript) => void, Role?];

const catalogNegatives: Negative[] = [
  ['nonzero temp schema', (t) => patchFirst(t, 'session', { temp_schema: '16500' })],
  ['temp schema zero string', (t) => patchFirst(t, 'session', { temp_schema: '0' })],
  ['temp schema key missing', (t) => patchRows(t, 'session', (rows) => rows.map(({ temp_schema: _omit, ...rest }) => rest))],
  ['temp schema non-canonical', (t) => patchFirst(t, 'session', { temp_schema: '016500' })],
  ['temp schema out of range', (t) => patchFirst(t, 'session', { temp_schema: '4294967296' })],
  ['temp schema numeric type', (t) => patchFirst(t, 'session', { temp_schema: 16500 })],
  ['missing bool flag (in_recovery)', (t) => patchRows(t, 'session', (rows) => rows.map(({ in_recovery: _omit, ...rest }) => rest))],
  ['string-typed bool (t)', (t) => patchFirst(t, 'session', { role_can_login: 't' })],
  ['numeric-typed bool', (t) => patchFirst(t, 'privileges', { can_connect: 1 })],
  ['null bool', (t) => patchFirst(t, 'ownership', { owns_database: null })],
  ['relation flag missing', (t) => patchRows(t, 'relations', (rows) => rows.map(({ maintain: _omit, ...rest }, i) => (i === 0 ? rest : rows[i] as Row)))],
  ['column flag non-bool', (t) => patchRows(t, 'columns', (rows) => rows.map((row, i) => (i === 0 ? { ...row, ref: 'f' } : row)))],
  ['malformed database oid', (t) => patchFirst(t, 'session', { database_oid: 'abc' })],
  ['zero database oid', (t) => patchFirst(t, 'session', { database_oid: '0' })],
  ['database oid out of range', (t) => patchFirst(t, 'session', { database_oid: '4294967296' })],
  ['database oid noncanonical', (t) => patchFirst(t, 'session', { database_oid: '016384' })],
  ['database oid mismatch', (t) => patchFirst(t, 'session', { database_oid: '16385' })],
  ['negative attnum', (t) => patchRows(t, 'columns', (rows) => rows.map((row, i) => (i === 0 ? { ...row, attnum: -1 } : row)))],
  ['fractional column_count', (t) => patchRows(t, 'relations', (rows) => rows.map((row, i) => (i === 0 ? { ...row, column_count: 1.5 } : row)))],
  ['empty relname', (t) => patchRows(t, 'relations', (rows) => rows.map((row, i) => (i === 0 ? { ...row, relname: '' } : row)))],
  ['duplicate session row', (t) => patchRows(t, 'session', (rows) => [...rows, ...rows])],
  ['zero session rows (role absent)', (t) => patchRows(t, 'session', () => [])],
  ['duplicate membership row', (t) => patchRows(t, 'membership', (rows) => [...rows, ...rows])],
  ['zero ownership rows', (t) => patchRows(t, 'ownership', () => [])],
  ['duplicate grant-option row', (t) => patchRows(t, 'grant-option', (rows) => [...rows, ...rows])],
  ['duplicate relation row', (t) => patchRows(t, 'relations', (rows) => [...rows, rows[0] as Row])],
  ['duplicate column row', (t) => patchRows(t, 'columns', (rows) => [...rows, rows[0] as Row])],
  ['duplicate sequence row', (t) => patchRows(t, 'sequences', (rows) => [...rows, rows[0] as Row])],
  ['relation row dropped (count mismatch)', (t) => patchRows(t, 'columns', (rows) => rows.slice(1))],
  ['third-party membership (either direction, one EXISTS)', (t) => patchFirst(t, 'membership', { cross_membership: true })],
  ['owns database', (t) => patchFirst(t, 'ownership', { owns_database: true })],
  ['owns public schema', (t) => patchFirst(t, 'ownership', { owns_public_schema: true })],
  ['owns object or schema outside public', (t) => patchFirst(t, 'ownership', { owns_user_relation: true })],
  ['extra schema access', (t) => patchFirst(t, 'privileges', { unexpected_schema_privilege: true })],
  ['database CREATE', (t) => patchFirst(t, 'privileges', { can_create_db: true })],
  ['public CREATE', (t) => patchFirst(t, 'privileges', { can_create_public: true })],
  ['grant option anywhere', (t) => patchFirst(t, 'grant-option', { grant_option_on_finance: true })],
  ['security definer routine', (t) => patchFirst(t, 'security-definer', { count: 1 })],
  ['security definer count string non-canonical', (t) => patchFirst(t, 'security-definer', { count: '01' })],
  ['public finance ACL row', (t) => patchRows(t, 'public-acl', () => [{ relname: 'inference_operation', attname: null, privilege: 'SELECT', grantable: false }])],
  ['public ACL malformed row', (t) => patchRows(t, 'public-acl', () => [{ relname: 'inference_operation', privilege: 'SELECT', grantable: false }])],
  ['nonpublic relation with table SELECT', (t) => patchRows(t, 'relations', (rows) => rows.map((row) => (row.nspname === 'app_private' ? { ...row, sel: true } : row)))],
  ['nonpublic sequence usage', (t) => patchRows(t, 'sequences', (rows) => [...rows, { nspname: 'app_private', relname: 'x_seq', usage: true, select: false, update: false }])],
  ['required relation missing', (t) => patchRows(t, 'relations', (rows) => rows.filter((row) => row.relname !== 'generation'))],
];

for (const role of ROLES) {
  for (const [name, mutate] of catalogNegatives) {
    test(`runLocked ${role} refuses not-authorized with callback zero: ${name}`, async () => {
      assertNotAuthorized(await drive(role, mutate), name);
    });
  }
}

test('runLocked refuses a malformed pg result envelope without dropping rows', async () => {
  const envelopes: Array<[string, unknown]> = [
    ['rows undefined', {}],
    ['rows not array', { rows: 'x' }],
    ['null result', null],
    ['null row element', { rows: [null] }],
    ['array row element', { rows: [[]] }],
    ['primitive row element', { rows: [1] }],
  ];
  for (const kind of CATALOG_KINDS) {
    for (const [label, envelope] of envelopes) {
      assertNotAuthorized(await drive('runtime', () => undefined, { [kind]: envelope }), `${kind}: ${label}`);
    }
  }
  // A garbage row among valid relation rows must refuse, not be silently skipped.
  assertNotAuthorized(
    await drive('runtime', (t) => patchRows(t, 'relations', (rows) => [...rows, null as unknown as Row])),
    'null among relation rows',
  );
});

test('runLocked refuses not-authorized when any catalog query fails; later queries do not run', async () => {
  for (const kind of CATALOG_KINDS) {
    const outcome = await drive('runtime', () => undefined, {
      [kind]: () => {
        throw new Error('simulated query failure');
      },
    });
    assertNotAuthorized(outcome, `query failure at ${kind}`);
    const last = outcome.harness.recorded[outcome.harness.recorded.length - 1];
    assert.equal(last?.kind, kind, `no query after the failing ${kind}`);
  }
});

test('runLocked: SET LOCAL and lock failures never reach catalog or callback', async () => {
  for (const kind of ['set-local', 'advisory-lock'] as const) {
    const outcome = await drive('runtime', () => undefined, {
      [kind]: () => {
        throw new Error('simulated');
      },
    });
    assert.equal(outcome.calls, 0);
    assert.equal(outcome.result.kind, 'refused');
    assert.ok(!outcome.harness.recorded.some((entry) => entry.kind === 'session'));
  }
});

test('runLocked wrong-role session identity and wrong target refuse with the actual loader', async () => {
  assertNotAuthorized(
    await drive('runtime', (t) => patchFirst(t, 'session', { current_user: TARGET.operatorRole, session_user: TARGET.operatorRole })),
    'runtime transcript presenting operator identity',
  );
  assertNotAuthorized(
    await drive('operator', (t) => patchFirst(t, 'session', { current_database: 'other_db' })),
    'wrong database name',
  );
});

test('every expected catalog read is required: positive transcript queries each kind exactly once', async () => {
  const { harness } = await drive('operator');
  for (const kind of EXPECTED_ORDER) {
    assert.equal(harness.recorded.filter((entry) => entry.kind === kind).length, 1, kind);
  }
});

// ---- IF-E1-24: protected-session refusal survives the REAL database error classifier ----
// The real db transaction wrapper rolls back and rethrows classifyDatabaseError(error) (an application-category DatabaseTransactionError whose
// cause is the original exception). The fake transaction above propagates callback exceptions directly, which concealed that seam. This
// wrapper passes the callback exception through the compiled classifier exactly as db/src/transaction/attempt.ts does. SQL semantics NOT RUN.

const dbErrors = nodeRequire(
  path.resolve(__dirname, '../../../foundation/db/dist/src/transaction/errors.js'),
) as { classifyDatabaseError: (error: unknown) => DatabaseTransactionError };

function classifyingDatabase(
  transcript: Transcript,
  captured: { thrown: unknown[] } = { thrown: [] },
) {
  const harness = fakeDatabase(transcript);
  const database = {
    transaction: async (policy: unknown, fn: (t: unknown) => Promise<unknown>) => {
      try {
        return await (harness.database.transaction as (p: unknown, f: (t: unknown) => Promise<unknown>) => Promise<unknown>)(policy, fn);
      } catch (error) {
        const classified = dbErrors.classifyDatabaseError(error);
        captured.thrown.push(error);
        throw classified;
      }
    },
  } as unknown as Pick<Database, 'transaction'>;
  return { database, harness, captured };
}

async function driveClassified(role: Role, mutate: (t: Transcript) => void = () => undefined) {
  const transcript = positiveTranscript(role, TARGET);
  mutate(transcript);
  const wrapped = classifyingDatabase(transcript);
  const store = createCustodyStore(wrapped.database, trustedAuthority(role));
  let calls = 0;
  const result = await store.runLocked('inspectOperation', 'inspection', async () => {
    calls += 1;
    return 'reached';
  });
  return { result, calls, wrapped };
}

const plantUserName = (t: Transcript) =>
  patchRows(t, 'columns', (rows) =>
    rows.map((row) => (row.nspname === 'public' && row.relname === 'user' && row.attname === 'name' ? { ...row, sel: true } : row)),
  );

for (const role of ROLES) {
  test(`IF-E1-24 ${role}: positive baseline through the real classifier reaches the callback once`, async () => {
    const outcome = await driveClassified(role);
    assert.deepEqual(outcome.result, { kind: 'ok', value: 'reached' });
    assert.equal(outcome.calls, 1);
    assert.equal(outcome.wrapped.captured.thrown.length, 0);
  });

  test(`IF-E1-24 ${role}: excessive public.user.name SELECT is refused not-authorized with zero callbacks after real classification`, async () => {
    const outcome = await driveClassified(role, plantUserName);
    const thrown = outcome.wrapped.captured.thrown;
    assert.equal(thrown.length, 1, 'the refusal crossed the real classifier exactly once');
    const classified = dbErrors.classifyDatabaseError(thrown[0]);
    assert.ok(classified instanceof DatabaseTransactionError);
    assert.equal(classified.category, 'application', 'wrapped as application-category, cause = original refusal');
    assert.deepEqual(
      { kind: outcome.result.kind, code: (outcome.result as { code?: string }).code, calls: outcome.calls },
      { kind: 'refused', code: 'not-authorized', calls: 0 },
    );
  });
}

test('IF-E1-24 wrapped refusal mapping is exact: lookalikes, deeper causes, unrelated and transport failures keep their mappings', async () => {
  const grabRefusal = async () => {
    const outcome = await driveClassified('runtime', plantUserName);
    return outcome.wrapped.captured.thrown[0] as Error;
  };
  const refusal = await grabRefusal();
  const run = async (thrownByTransaction: unknown) => {
    const store = createCustodyStore(
      {
        transaction: async () => {
          throw thrownByTransaction;
        },
      },
      trustedAuthority('runtime'),
    );
    let calls = 0;
    const result = await store.runLocked('inspectOperation', 'inspection', async () => {
      calls += 1;
      return 1;
    });
    return { result, calls };
  };
  const expectRefused = (r: Awaited<ReturnType<typeof run>>, code: string, label: string) =>
    assert.deepEqual({ ...r.result, calls: r.calls }, { kind: 'refused', code, calls: 0 }, label);

  expectRefused(await run(refusal), 'not-authorized', 'direct refusal');
  expectRefused(await run(new DatabaseTransactionError('application', 'wrapped', refusal)), 'not-authorized', 'immediate cause');
  expectRefused(
    await run(new DatabaseTransactionError('application', 'wrapped', Object.assign(new Error('x'), { name: refusal.name, message: refusal.message }))),
    'invalid-state',
    'message/name lookalike is not matched',
  );
  expectRefused(
    await run(new DatabaseTransactionError('application', 'outer', new DatabaseTransactionError('application', 'inner', refusal))),
    'invalid-state',
    'no arbitrary cause traversal',
  );
  expectRefused(await run(new DatabaseTransactionError('application', 'unrelated', new Error('boom'))), 'invalid-state', 'unrelated application failure');
  expectRefused(await run(new DatabaseTransactionError('constraint', 'wrapped', refusal)), 'invalid-state', 'non-application category is not rewritten');
  expectRefused(await run(new DatabaseTransactionError('unavailable', 'down', refusal)), 'db-unavailable', 'unavailable keeps precedence mapping');
  expectRefused(await run(new DatabaseTransactionError('unavailable', 'down')), 'db-unavailable', 'unavailable');
  expectRefused(await run(new DatabaseTransactionError('timeout', 'slow')), 'db-unavailable', 'timeout');
  const unknown = await run(new DatabaseTransactionError('commit-unknown', 'ambiguous'));
  assert.deepEqual(unknown.result, { kind: 'unknown', code: 'commit-unknown' });
  const classifiedUnavailable = await run(dbErrors.classifyDatabaseError(Object.assign(new Error('conn'), { code: '08006' })));
  expectRefused(classifiedUnavailable, 'db-unavailable', 'real-classified connection failure');
});
