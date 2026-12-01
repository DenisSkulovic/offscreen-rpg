import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { Transaction } from '@offscreen/db';
import { getTableName } from 'drizzle-orm';
import { parseStorytellerCurrentOwnerGrantRow } from '@offscreen/usage-policy/dispatch-authority-policy';
import {
  storytellerCurrentOwnerGrant,
  storytellerCurrentPlatformPolicy,
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import { sha256CanonicalJson } from '../src/encoding.js';
import {
  usageBudgetScopeCurrent,
  usageBudgetScopeRevision,
} from '../src/schema/authority.js';
import { platformProfile, snapshotsForAccount } from './fixture/settlement-harness.js';
import {
  bindGrantInTransaction,
  createUsageCustodyOperator,
  type BindGrantRequest,
} from '../src/operator.js';
import {
  approvalIdentityFromHash,
  buildGrantApprovalTuple,
  computeExecutionPolicyDigest,
  computeGrantApprovalHash,
  E1_SOURCE_DIGEST,
  type GrantBindingRecord,
} from '../src/authority.js';
import type {
  ProtectedTargetIdentity,
  RouteAuthority,
  TrustedAuthority,
} from '../src/contracts.js';
import { inferenceGrantBinding } from '../src/schema/authority.js';
import { inferenceOperation } from '../src/schema/operations.js';
import { createUsageCustody } from '../src/runtime-factory.js';
import {
  createCustodyStore,
  validateProtectedSession,
  type ProtectedSessionSnapshot,
} from '../src/storage.js';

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
const PURPOSE = 'fixture-purpose';
const MODEL = 'fixture-model-v1';
const PROVIDER = 'fixture-provider';

const vector = {
  requests: '1',
  input_tokens: '400',
  generated_tokens: '0',
  microusd: '500',
  background_jobs: '0',
};

function routeAuthority(overrides?: Partial<RouteAuthority>): RouteAuthority {
  const perAttempt = { ...vector };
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
      'direct.v1': { ...perAttempt },
      'read-then-result.v1': { ...perAttempt },
    },
    maxWireBytes: 64_000,
    validUntilMs: Date.now() + 600_000,
  };
  const digest = computeExecutionPolicyDigest(base);
  return { ...base, executionPolicyDigest: digest, ...overrides };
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
      maxMicrousdPerOperation: '500',
      maxInFlightDispatches: 20,
      maxBackgroundJobsPerWindow: 100,
    },
    windows: [],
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
  const insert =
    (role === 'runtime' ? RUNTIME_INSERT : OPERATOR_INSERT).has(relname);
  return [];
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

type FakeTxPlan = Readonly<{
  dbNow: Date;
  grantRows: readonly unknown[];
  operationRows?: readonly unknown[];
  bindingByOperation?: readonly unknown[];
  bindingByGrant?: readonly unknown[];
  platformRows?: readonly unknown[];
  fundingRows?: readonly unknown[];
  runRows?: readonly unknown[];
  /** Consumed in call order: platform pointer, account pointer. */
  scopeCurrentRows?: readonly (readonly unknown[])[];
  /** Consumed in call order: platform revision, account revision. */
  scopeRevisionRows?: readonly (readonly unknown[])[];
}>;

function healthyPlatformRows() {
  const route = routeAuthority();
  return [
    {
      id: '22222222-3333-4444-8555-666666666601',
      revision: 1,
      profile: platformProfile(),
      routeMap: {
        schemaVersion: 1 as const,
        revision: 1,
        routes: [
          {
            route: ROUTE_ID,
            provider: PROVIDER,
            model: MODEL,
            priceVersion: route.priceVersion,
            fundingModes: ['prepaid'] as const,
            executionPolicyDigest: route.executionPolicyDigest,
            sourceDigest: E1_SOURCE_DIGEST,
          },
        ],
      },
      enabled: true,
    },
  ];
}

function healthyScopeRows() {
  const [platform, account] = snapshotsForAccount(ACCOUNT_A);
  const pairs = [platform, account].map((snapshot) => ({
    current: [
      { scope: snapshot!.scope, scopeKey: snapshot!.scopeKey, revision: 1 },
    ],
    revision: [
      {
        scope: snapshot!.scope,
        scopeKey: snapshot!.scopeKey,
        revision: 1,
        snapshot,
        snapshotHash: sha256CanonicalJson(snapshot),
      },
    ],
  }));
  return {
    current: pairs.map((pair) => pair.current),
    revision: pairs.map((pair) => pair.revision),
  };
}

type FakeTxTrace = {
  insertCalls: Array<{ table: string; values: unknown }>;
};

function chainableSelect(
  table: unknown,
  plan: FakeTxPlan,
  trace: FakeTxTrace,
): Promise<unknown[]> {
  const name = getTableName(table as Parameters<typeof getTableName>[0]);
  if (name === getTableName(storytellerCurrentOwnerGrant)) {
    const limited = plan.grantRows;
    return Promise.resolve([...limited]);
  }
  if (name === getTableName(storytellerCurrentPlatformPolicy)) {
    return Promise.resolve([...(plan.platformRows ?? healthyPlatformRows())]);
  }
  if (name === getTableName(storytellerFunding)) {
    return Promise.resolve([
      ...(plan.fundingRows ?? [{ id: ACCOUNT_A, stopped: false }]),
    ]);
  }
  if (name === getTableName(storytellerRun)) {
    return Promise.resolve([
      ...(plan.runRows ?? [{ id: 'run', enabled: true }]),
    ]);
  }
  if (
    name === getTableName(usageBudgetScopeCurrent) ||
    name === getTableName(usageBudgetScopeRevision)
  ) {
    const healthy = healthyScopeRows();
    const isCurrent = name === getTableName(usageBudgetScopeCurrent);
    const state = trace as FakeTxTrace & { scopePass: [number, number] };
    const index = isCurrent ? 0 : 1;
    const pass = state.scopePass[index]!;
    state.scopePass[index] = pass + 1;
    const rows = isCurrent
      ? (plan.scopeCurrentRows ?? healthy.current)
      : (plan.scopeRevisionRows ?? healthy.revision);
    return Promise.resolve([...(rows[pass] ?? [])]);
  }
  if (name === getTableName(inferenceOperation)) {
    return Promise.resolve([...(plan.operationRows ?? [])]);
  }
  if (name === getTableName(inferenceGrantBinding)) {
    const state = trace as FakeTxTrace & { bindingPass: number };
    const pass = state.bindingPass;
    state.bindingPass = pass + 1;
    if (pass === 0) {
      return Promise.resolve([...(plan.bindingByOperation ?? [])]);
    }
    return Promise.resolve([...(plan.bindingByGrant ?? [])]);
  }
  return Promise.resolve([]);
}

function createFakeTransaction(
  plan: FakeTxPlan,
  trace: FakeTxTrace = { insertCalls: [] },
): Transaction {
  const bindingState = { bindingPass: 0, scopePass: [0, 0] as [number, number] };
  const mergedTrace = Object.assign(trace, bindingState);

  const selectChain = () => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    chain.from = (fromTable: unknown) => {
      table = fromTable;
      return chain;
    };
    const attach = (method: string) => {
      chain[method] = () => chain;
    };
    attach('where');
    attach('orderBy');
    attach('limit');
    chain.then = (resolve: (v: unknown[]) => void, reject: (e: unknown) => void) =>
      chainableSelect(table, plan, mergedTrace).then(resolve, reject);
    return chain;
  };

  return {
    execute: async () => ({ rows: [{ now: plan.dbNow }] }),
    select: () => selectChain(),
    insert: (table: unknown) => ({
      values: (values: unknown) => ({
        returning: async () => {
          const tableName = getTableName(table as Parameters<typeof getTableName>[0]);
          trace.insertCalls.push({ table: tableName, values });
          return [values];
        },
      }),
    }),
  } as unknown as Transaction;
}

function grantApprovalForBinding(input: {
  grantId: string;
  grantRevision: number;
  ownerId: string;
  accountId: string;
  runId: string;
  operationId: string;
  purpose: string;
  expiresAt: Date;
  route: RouteAuthority;
}): { approvalHash: string; approvalIdentity: string } {
  const grantStub = parseStorytellerCurrentOwnerGrantRow({
    id: input.grantId,
    revision: input.grantRevision,
    userId: input.ownerId,
    accountId: input.accountId,
    runId: input.runId,
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: false,
    expiresAt: input.expiresAt.toISOString(),
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: TARGET.grantIssuerId,
    approvalIdentity: 'inference-e1:placeholder',
  });
  const tuple = buildGrantApprovalTuple({
    binding: {
      operationId: input.operationId,
      grantId: input.grantId,
      grantRevision: input.grantRevision,
      ownerId: input.ownerId,
      accountId: input.accountId,
      runId: input.runId,
      purpose: input.purpose,
      routeId: ROUTE_ID,
      recipeId: 'direct.v1',
      storyId: null,
      expiresAt: input.expiresAt,
      approvalHash: '',
      approvalIdentity: '',
    },
    grant: grantStub,
    route: input.route,
  });
  const approvalHash = computeGrantApprovalHash(tuple);
  return {
    approvalHash,
    approvalIdentity: approvalIdentityFromHash(approvalHash),
  };
}

function dbGrantRow(input: {
  grantId: string;
  grantRevision: number;
  ownerId: string;
  accountId: string;
  runId: string;
  operationId: string;
  purpose: string;
  expiresAt: Date;
  route: RouteAuthority;
  overrides?: Record<string, unknown>;
}) {
  const { approvalHash, approvalIdentity } = grantApprovalForBinding(input);
  return {
    id: input.grantId,
    revision: input.grantRevision,
    userId: input.ownerId,
    accountId: input.accountId,
    runId: input.runId,
    entitlementProfile: entitlementProfile(),
    restrictions: [],
    enabled: true,
    revokedAt: null,
    noExpiry: false,
    expiresAt: input.expiresAt,
    requestedRoute: ROUTE_ID,
    requestedFundingMode: 'prepaid',
    operatorId: TARGET.grantIssuerId,
    approvalIdentity,
    approvalHash,
    ...input.overrides,
  };
}

function bindingDbRow(binding: GrantBindingRecord) {
  return {
    operationId: binding.operationId,
    grantId: binding.grantId,
    grantRevision: binding.grantRevision,
    ownerId: binding.ownerId,
    accountId: binding.accountId,
    runId: binding.runId,
    purpose: binding.purpose,
    routeId: binding.routeId,
    recipeId: binding.recipeId,
    storyId: binding.storyId,
    expiresAt: binding.expiresAt,
    approvalIdentity: binding.approvalIdentity,
    approvalHash: binding.approvalHash,
    createdAt: new Date(),
  };
}

function baseBindRequest(overrides?: Partial<BindGrantRequest>): BindGrantRequest {
  return {
    operationId: randomUUID(),
    grantId: randomUUID(),
    ownerId: 'owner-a',
    accountId: ACCOUNT_A,
    runId: randomUUID(),
    purpose: PURPOSE,
    recipeId: 'direct.v1',
    storyId: null,
    routeId: ROUTE_ID,
    ...overrides,
  };
}

test('createUsageCustodyOperator refuses runtime role without opening a transaction', () => {
  let transactionInvoked = false;
  assert.throws(
    () =>
      createUsageCustodyOperator(
        {
          transaction: async () => {
            transactionInvoked = true;
            throw new Error('must not run');
          },
        },
        trustedAuthority('runtime'),
        async () => {
          throw new Error('lookup-disabled');
        },
      ),
    /operator factory requires operator role/,
  );
  assert.equal(transactionInvoked, false);
});

test('operator and runtime factories expose the narrowed method surfaces', () => {
  const noopDb = { transaction: async () => undefined as never };
  const operator = createUsageCustodyOperator(
    noopDb,
    trustedAuthority('operator'),
    async () => {
      throw new Error('lookup-disabled');
    },
  );
  for (const method of [
    'inspectOperation',
    'publishScopeSnapshot',
    'bindGrant',
    'closeAbandonedOperation',
    'reconcileClaimedAttempt',
  ]) {
    assert.equal(typeof (operator as Record<string, unknown>)[method], 'function');
  }
  for (const forbidden of [
    'openOperation',
    'reserveAttempt',
    'authorizeDispatch',
    'consumePermit',
    'finishAttempt',
    'closeOperation',
  ]) {
    assert.equal((operator as Record<string, unknown>)[forbidden], undefined);
  }

  const runtime = createUsageCustody(noopDb, trustedAuthority('runtime'));
  for (const forbidden of [
    'bindGrant',
    'publishScopeSnapshot',
    'closeAbandonedOperation',
    'reconcileClaimedAttempt',
  ]) {
    assert.equal((runtime as Record<string, unknown>)[forbidden], undefined);
  }
});

test('createCustodyStore rejects cross-role locked methods without transactions', async () => {
  let callbackInvoked = false;
  const runtimeStore = createCustodyStore(
    {
      transaction: async () => {
        throw new Error('transaction must not run');
      },
    },
    trustedAuthority('runtime'),
  );

  for (const method of [
    'publishScopeSnapshot',
    'bindGrant',
    'reconcileClaimedAttempt',
  ] as const) {
    const result = await runtimeStore.runLocked(method, 'admission', async () => {
      callbackInvoked = true;
      return 1;
    });
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'not-authorized');
  }
  assert.equal(callbackInvoked, false);

  const operatorStore = createCustodyStore(
    {
      transaction: async () => {
        throw new Error('transaction must not run');
      },
    },
    trustedAuthority('operator'),
  );
  for (const method of ['authorizeDispatch', 'reserveAttempt'] as const) {
    const result = await operatorStore.runLocked(method, 'dispatch', async () => 1);
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'not-authorized');
  }
});

test('validateProtectedSession refuses wrong OID, wrong role, and excess relation privilege', () => {
  const baseline = baseSessionSnapshot('runtime');

  assert.equal(
    validateProtectedSession(
      { ...baseline, databaseOid: TARGET.databaseOid + 1 },
      TARGET,
      'runtime',
    ),
    'not-authorized',
  );

  assert.equal(
    validateProtectedSession(
      { ...baseline, sessionUser: TARGET.operatorRole },
      TARGET,
      'runtime',
    ),
    'not-authorized',
  );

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
  assert.equal(
    validateProtectedSession(extraTable, TARGET, 'runtime'),
    'not-authorized',
  );
});

test('bindGrantInTransaction happy path inserts one binding row only', async () => {
  const dbNow = new Date('2030-01-01T00:00:00.000Z');
  const expiresAt = new Date('2030-06-01T00:00:00.000Z');
  const route = routeAuthority();
  const request = baseBindRequest();
  const grantRow = dbGrantRow({
    grantId: request.grantId,
    grantRevision: 1,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    operationId: request.operationId,
    purpose: request.purpose,
    expiresAt,
    route,
  });
  const trace: FakeTxTrace = { insertCalls: [] };
  const tx = createFakeTransaction(
    {
      dbNow,
      grantRows: [grantRow],
      operationRows: [],
      bindingByOperation: [],
      bindingByGrant: [],
    },
    trace,
  );

  const result = await bindGrantInTransaction(
    tx,
    request,
    trustedAuthority('operator'),
  );
  assert.equal(result.kind, 'ok');
  assert.equal(trace.insertCalls.length, 1);
  assert.equal(trace.insertCalls[0]?.table, 'inference_grant_binding');
  for (const call of trace.insertCalls) {
    assert.notEqual(call.table, 'storyteller_current_owner_grant');
    assert.notEqual(call.table, 'inference_paid_lane');
  }
});

test('bindGrantInTransaction refuses incomplete current authority without insertion', async () => {
  const dbNow = new Date('2030-01-01T00:00:00.000Z');
  const expiresAt = new Date('2030-06-01T00:00:00.000Z');
  const route = routeAuthority();
  const request = baseBindRequest();
  const grantInput = {
    grantId: request.grantId,
    grantRevision: 1,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    operationId: request.operationId,
    purpose: request.purpose,
    expiresAt,
    route,
  };
  const healthyGrant = dbGrantRow(grantInput);
  const healthyScopes = healthyScopeRows();

  const cases: ReadonlyArray<
    Readonly<{ name: string; plan: Partial<FakeTxPlan>; code: string }>
  > = [
    {
      name: 'missing registered platform route',
      plan: { platformRows: [] },
      code: 'not-authorized',
    },
    {
      name: 'platform route map drifted from trusted route',
      plan: {
        platformRows: healthyPlatformRows().map((row) => ({
          ...row,
          routeMap: {
            ...row.routeMap,
            routes: row.routeMap.routes.map((entry) => ({
              ...entry,
              model: 'other-model',
            })),
          },
        })),
      },
      code: 'authority-drift',
    },
    {
      name: 'grant belongs to a different run',
      plan: {
        grantRows: [
          dbGrantRow({ ...grantInput, runId: '99999999-2222-4333-8444-555555555555' }),
        ],
      },
      code: 'not-authorized',
    },
    {
      name: 'grant belongs to a different payer account',
      plan: {
        grantRows: [
          dbGrantRow({
            ...grantInput,
            accountId: '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          }),
        ],
      },
      code: 'not-authorized',
    },
    {
      name: 'run is not the payer run',
      plan: { runRows: [] },
      code: 'stopped',
    },
    {
      name: 'payer account stopped',
      plan: { fundingRows: [{ id: ACCOUNT_A, stopped: true }] },
      code: 'stopped',
    },
    {
      name: 'required platform scope snapshot missing',
      plan: {
        scopeCurrentRows: [[], healthyScopes.current[1]!],
        // A missing pointer issues no revision query, so only account's is read.
        scopeRevisionRows: [healthyScopes.revision[1]!],
      },
      code: 'invalid-history',
    },
    {
      name: 'required account scope snapshot missing',
      plan: {
        scopeCurrentRows: [healthyScopes.current[0]!, []],
        scopeRevisionRows: [healthyScopes.revision[0]!, []],
      },
      code: 'invalid-history',
    },
    {
      name: 'altered grant approval identity',
      plan: {
        grantRows: [
          dbGrantRow({
            ...grantInput,
            overrides: { approvalIdentity: 'inference-e1:' + 'f'.repeat(64) },
          }),
        ],
      },
      code: 'not-authorized',
    },
  ];

  for (const entry of cases) {
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction(
      {
        dbNow,
        grantRows: [healthyGrant],
        operationRows: [],
        bindingByOperation: [],
        bindingByGrant: [],
        ...entry.plan,
      },
      trace,
    );
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused', entry.name);
    if (result.kind === 'refused') {
      assert.equal(result.code, entry.code, entry.name);
    }
    assert.equal(trace.insertCalls.length, 0, entry.name);
  }
});

test('bindGrantInTransaction idempotency and conflict matrix', async () => {
  const dbNow = new Date('2030-01-01T00:00:00.000Z');
  const expiresAt = new Date('2030-06-01T00:00:00.000Z');
  const route = routeAuthority();

  const request = baseBindRequest();
  const grantRow = dbGrantRow({
    grantId: request.grantId,
    grantRevision: 1,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    operationId: request.operationId,
    purpose: request.purpose,
    expiresAt,
    route,
  });
  const { approvalHash, approvalIdentity } = grantApprovalForBinding({
    grantId: request.grantId,
    grantRevision: 1,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    operationId: request.operationId,
    purpose: request.purpose,
    expiresAt,
    route,
  });
  const existingBinding: GrantBindingRecord = {
    operationId: request.operationId,
    grantId: request.grantId,
    grantRevision: 1,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    purpose: request.purpose,
    routeId: ROUTE_ID,
    recipeId: 'direct.v1',
    storyId: null,
    expiresAt,
    approvalHash,
    approvalIdentity,
  };
  const row = bindingDbRow(existingBinding);

  {
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction(
      {
        dbNow,
        grantRows: [grantRow],
        bindingByOperation: [row],
        bindingByGrant: [row],
      },
      trace,
    );
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'ok');
    assert.equal(trace.insertCalls.length, 0);
  }

  {
    const trace: FakeTxTrace = { insertCalls: [] };
    const conflictRow = { ...row, purpose: 'other-purpose' };
    const tx = createFakeTransaction(
      {
        dbNow,
        grantRows: [grantRow],
        bindingByOperation: [conflictRow],
        bindingByGrant: [conflictRow],
      },
      trace,
    );
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'conflict');
    assert.equal(trace.insertCalls.length, 0);
  }

  {
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction(
      {
        dbNow,
        grantRows: [grantRow],
        operationRows: [{ id: request.operationId }],
        bindingByOperation: [],
        bindingByGrant: [],
      },
      trace,
    );
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'conflict');
    assert.equal(trace.insertCalls.length, 0);
  }

  {
    const wrongApproval = dbGrantRow({
      grantId: request.grantId,
      grantRevision: 1,
      ownerId: request.ownerId,
      accountId: request.accountId,
      runId: request.runId,
      operationId: request.operationId,
      purpose: request.purpose,
      expiresAt,
      route,
      overrides: { approvalIdentity: 'inference-e1:' + 'ff'.repeat(32) },
    });
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction({ dbNow, grantRows: [wrongApproval] }, trace);
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'not-authorized');
    assert.equal(trace.insertCalls.length, 0);
  }

  {
    const noExpiryGrant = dbGrantRow({
      grantId: request.grantId,
      grantRevision: 1,
      ownerId: request.ownerId,
      accountId: request.accountId,
      runId: request.runId,
      operationId: request.operationId,
      purpose: request.purpose,
      expiresAt,
      route,
      overrides: { noExpiry: true, expiresAt: null },
    });
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction({ dbNow, grantRows: [noExpiryGrant] }, trace);
    const result = await bindGrantInTransaction(
      tx,
      request,
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'not-authorized');
    assert.equal(trace.insertCalls.length, 0);
  }

  {
    const trace: FakeTxTrace = { insertCalls: [] };
    const tx = createFakeTransaction({ dbNow, grantRows: [grantRow] }, trace);
    const result = await bindGrantInTransaction(
      tx,
      { ...request, storyId: randomUUID() },
      trustedAuthority('operator'),
    );
    assert.equal(result.kind, 'refused');
    assert.equal(result.code, 'invalid-binding');
    assert.equal(trace.insertCalls.length, 0);
  }
});
test('operator publication wires the frozen authority verifier, not the null default (source-only gate)', () => {
  // The protected-session catalog cannot be faked at this layer, so the crossing is
  // proven behaviorally in history.test.ts (createScopePublicationHistoryVerifier with
  // the authority callback) and pinned here at source level.
  const source = readFileSync(
    path.resolve(__dirname, '../../src/operator.ts'),
    'utf8',
  );
  assert.match(
    source,
    /createScopePublicationHistoryVerifier\(\s*frozenAuthority\.verifyLegacyFact,?\s*\)/,
  );
  assert.doesNotMatch(source, /verifyHistory:\s*verifyScopePublicationHistory/);
  assert.doesNotMatch(source, /verifyScopePublicationHistory/);
});

test('operator publication captures one DB instant and passes it to publication (source-only gate)', () => {
  const source = readFileSync(path.resolve(__dirname, '../../src/operator.ts'), 'utf8');
  assert.equal((source.match(/readDbNow\(tx\)/g) ?? []).length >= 1, true);
  assert.match(
    source,
    /return publishScopeSnapshot\(\s*tx,[\s\S]*?verifyHistory,\s*\},\s*dbNow,\s*\);/,
  );
  const publishBlock = source.slice(source.indexOf('publishScopeSnapshot: async'), source.indexOf('bindGrant: async'));
  assert.doesNotMatch(publishBlock, /Date\.now|new Date\(\)/);
});
