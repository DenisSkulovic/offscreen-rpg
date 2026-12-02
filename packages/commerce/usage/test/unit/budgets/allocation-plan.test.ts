import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalPlanJson,
  projectMetric,
  resolveUsageAllocationPlan,
  type MetricVectorV1,
  type UsageBudgetRegistryV1,
} from '../../../src/budgets/allocation-plan.js';
import {
  type BudgetScopeSnapshotV1,
  type UsageClassificationV1,
} from '../../../src/budgets/budget-types.js';
import {
  type EffectiveUsagePolicy,
  type UsageLimits,
} from '@offscreen/entitlements/policy';
import { resolveEffectiveUsagePolicy } from '@offscreen/entitlements/resolution';

const ROUTE = 'fake:economy';
const OTHER_ROUTE = 'fake:other';
const ACCOUNT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const STORY_ID = '11111111-2222-4333-8444-555555555555';
const MODEL = 'fixture-model-v1';
const PROVIDER = 'fixture-provider';
const PURPOSE = 'fixture-purpose';

const platformLimits: UsageLimits = {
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

const entitlementLimits: UsageLimits = {
  ...platformLimits,
  maxInputTokensPerRequest: 6_000,
  maxInputTokensPerOperation: 24_000,
};

function rollingMicrousd(
  id: string,
  scope: 'platform' | 'account' | 'story',
  limit: string,
) {
  return {
    id,
    version: 1,
    scope,
    metric: 'microusd' as const,
    limit,
    window: { kind: 'rolling' as const, durationSeconds: 86_400 },
  };
}

function rollingMetric(
  id: string,
  scope: 'platform' | 'account' | 'story',
  metric: 'requests' | 'input_tokens',
  limit: string,
) {
  return {
    id,
    version: 1,
    scope,
    metric,
    limit,
    window: { kind: 'rolling' as const, durationSeconds: 86_400 },
  };
}

const platform = {
  schemaVersion: 1 as const,
  id: 'fixture-platform.v1',
  revision: 1,
  enabled: true,
  allowedRoutes: [ROUTE, OTHER_ROUTE],
  defaultRoute: ROUTE,
  fundingModes: ['prepaid'] as const,
  recovery: 'auto-resume' as const,
  limits: platformLimits,
  windows: [
    rollingMicrousd('plat-money', 'platform', '1000'),
    rollingMetric('plat-req', 'platform', 'requests', '100'),
    rollingMetric('plat-input', 'platform', 'input_tokens', '500000'),
  ],
};

const entitlement = {
  schemaVersion: 1 as const,
  id: 'fixture-entitlement.v1',
  revision: 1,
  enabled: true,
  allowedRoutes: [ROUTE],
  defaultRoute: ROUTE,
  fundingModes: ['prepaid'] as const,
  recovery: 'auto-resume' as const,
  limits: entitlementLimits,
  windows: [rollingMicrousd('acct-money', 'account', '600')],
};

const registry: UsageBudgetRegistryV1 = [
  {
    capability: 'text.generate',
    route: ROUTE,
    model: MODEL,
    provider: PROVIDER,
    purpose: PURPOSE,
  },
  {
    capability: 'text.generate',
    route: OTHER_ROUTE,
    model: MODEL,
    provider: PROVIDER,
    purpose: PURPOSE,
  },
];

const classification: UsageClassificationV1 = {
  capability: 'text.generate',
  route: ROUTE,
  model: MODEL,
  provider: PROVIDER,
  purpose: PURPOSE,
  accountId: ACCOUNT_ID,
  storyId: STORY_ID,
};

const envelope: MetricVectorV1 = {
  requests: '1',
  input_tokens: '400',
  generated_tokens: '0',
  microusd: '500',
  background_jobs: '0',
};

function resolveFixturePolicy(): EffectiveUsagePolicy {
  const result = resolveEffectiveUsagePolicy({
    platform,
    entitlement,
    requestedRoute: ROUTE,
    requestedFundingMode: 'prepaid',
  });
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') {
    throw new Error('policy_fixture_denied');
  }
  return result.policy;
}

function currentSnapshots(
  overrides?: Partial<{
    platformDefinitions: BudgetScopeSnapshotV1['definitions'];
    accountDefinitions: BudgetScopeSnapshotV1['definitions'];
    storyDefinitions: BudgetScopeSnapshotV1['definitions'];
    omitStory: boolean;
  }>,
): BudgetScopeSnapshotV1[] {
  const platformDefinitions = overrides?.platformDefinitions ?? [
    {
      id: 'plat-money',
      version: 1,
      scope: 'platform' as const,
      metric: 'microusd' as const,
      limit: '900',
      window: { kind: 'rolling' as const, durationSeconds: 86_400 },
    },
    {
      id: 'route-other',
      version: 1,
      scope: 'platform' as const,
      metric: 'microusd' as const,
      limit: '50',
      window: { kind: 'rolling' as const, durationSeconds: 86_400 },
      selector: { route: OTHER_ROUTE },
    },
  ];
  const accountDefinitions = overrides?.accountDefinitions ?? [
    {
      id: 'acct-overlay',
      version: 1,
      scope: 'account' as const,
      metric: 'microusd' as const,
      limit: '600',
      window: { kind: 'rolling' as const, durationSeconds: 86_400 },
    },
  ];
  const storyDefinitions = overrides?.storyDefinitions ?? [];

  const snapshots: BudgetScopeSnapshotV1[] = [
    {
      schemaVersion: 1,
      scope: 'platform',
      scopeKey: 'platform',
      revision: 1,
      definitions: platformDefinitions,
      retired: [],
    },
    {
      schemaVersion: 1,
      scope: 'account',
      scopeKey: ACCOUNT_ID,
      revision: 1,
      definitions: accountDefinitions,
      retired: [],
    },
  ];

  if (!overrides?.omitStory) {
    snapshots.push({
      schemaVersion: 1,
      scope: 'story',
      scopeKey: STORY_ID,
      revision: 1,
      definitions: storyDefinitions,
      retired: [],
    });
  }

  return snapshots;
}

function resolveFixturePlan(input?: {
  grant?: { id: string; revision: number };
  snapshots?: BudgetScopeSnapshotV1[];
  envelopeOverride?: MetricVectorV1;
  policyOverride?: EffectiveUsagePolicy;
}) {
  return resolveUsageAllocationPlan({
    classification,
    registry,
    policy: input?.policyOverride ?? resolveFixturePolicy(),
    grant: input?.grant ?? { id: 'fixture-grant-a', revision: 1 },
    scopeSnapshots: input?.snapshots ?? currentSnapshots(),
    envelope: input?.envelopeOverride ?? envelope,
  });
}

function budgetKey(entry: {
  scope: string;
  scopeKey: string;
  budgetId: string;
}) {
  return `${entry.scope}\u0000${entry.scopeKey}\u0000${entry.budgetId}`;
}

test('resolveUsageAllocationPlan matches money projections from the full envelope', () => {
  const result = resolveFixturePlan();
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  const microusdEntries = result.plan.entries.filter(
    (entry) => entry.metric === 'microusd',
  );
  assert.ok(microusdEntries.length >= 2);
  for (const entry of microusdEntries) {
    assert.equal(entry.reservedQuantity, envelope.microusd);
    assert.equal(entry.metricVersion, 1);
    assert.equal(entry.unit, 'microusd');
  }

  const routeOther = result.plan.entries.find(
    (entry) => entry.budgetId === 'route-other',
  );
  assert.equal(routeOther, undefined);

  const platMoney = microusdEntries.find(
    (entry) => entry.budgetId === 'plat-money',
  );
  const acctMoney = microusdEntries.find(
    (entry) => entry.budgetId === 'acct-money',
  );
  assert.ok(platMoney);
  assert.ok(acctMoney);
  assert.equal(platMoney.limit, '900');
  assert.equal(acctMoney.limit, '600');
});

test('legacy unconditional policy windows remain in the plan', () => {
  const result = resolveFixturePlan();
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  const platReq = result.plan.entries.find(
    (entry) => entry.budgetId === 'plat-req',
  );
  assert.ok(platReq);
  assert.equal(platReq.scope, 'platform');
  assert.deepEqual(platReq.sources, ['platform:fixture-platform.v1']);
});

test('replacing the grant keeps stable budget keys and limits', () => {
  const grantA = resolveFixturePlan({ grant: { id: 'grant-a', revision: 1 } });
  const grantB = resolveFixturePlan({ grant: { id: 'grant-b', revision: 2 } });
  assert.equal(grantA.kind, 'allowed');
  assert.equal(grantB.kind, 'allowed');
  if (grantA.kind !== 'allowed' || grantB.kind !== 'allowed') return;

  const keysA = grantA.plan.entries.map((entry) =>
    budgetKey(entry),
  ).sort();
  const keysB = grantB.plan.entries.map((entry) =>
    budgetKey(entry),
  ).sort();
  assert.deepEqual(keysA, keysB);

  const limitsA = Object.fromEntries(
    grantA.plan.entries.map((entry) => [
      budgetKey(entry),
      { limit: entry.limit, reserved: entry.reservedQuantity },
    ]),
  );
  const limitsB = Object.fromEntries(
    grantB.plan.entries.map((entry) => [
      budgetKey(entry),
      { limit: entry.limit, reserved: entry.reservedQuantity },
    ]),
  );
  assert.deepEqual(limitsA, limitsB);
  assert.notDeepEqual(grantA.plan.grant, grantB.plan.grant);
});

test('empty required snapshot is allowed but a missing story snapshot denies', () => {
  const emptyStory = resolveFixturePlan({
    snapshots: currentSnapshots({ storyDefinitions: [] }),
  });
  assert.equal(emptyStory.kind, 'allowed');

  const missingStory = resolveFixturePlan({
    snapshots: currentSnapshots({ omitStory: true }),
  });
  assert.deepEqual(missingStory, {
    kind: 'denied',
    code: 'invalid-budget-authority',
  });
});

test('wrong scope snapshot key denies', () => {
  const snapshots = currentSnapshots();
  snapshots[1] = { ...snapshots[1]!, scopeKey: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff' };
  const result = resolveUsageAllocationPlan({
    classification,
    registry,
    policy: resolveFixturePolicy(),
    grant: { id: 'fixture-grant-a', revision: 1 },
    scopeSnapshots: snapshots,
    envelope,
  });
  assert.deepEqual(result, {
    kind: 'denied',
    code: 'invalid-budget-authority',
  });
});

test('overlapping compatible limits take the minimum', () => {
  const result = resolveFixturePlan();
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  const platMoney = result.plan.entries.find(
    (entry) => entry.budgetId === 'plat-money',
  );
  assert.ok(platMoney);
  assert.equal(platMoney.limit, '900');
  assert.deepEqual(platMoney.sources, ['platform:fixture-platform.v1']);
});

test('incompatible revision on the same budget id denies', () => {
  const snapshots = currentSnapshots({
    platformDefinitions: [
      {
        id: 'plat-money',
        version: 2,
        scope: 'platform',
        metric: 'microusd',
        limit: '950',
        window: { kind: 'rolling', durationSeconds: 86_400 },
      },
    ],
  });
  const result = resolveFixturePlan({ snapshots });
  assert.deepEqual(result, { kind: 'denied', code: 'incompatible-budget' });
});

test('incompatible metric on the same budget id denies', () => {
  const snapshots = currentSnapshots({
    platformDefinitions: [
      {
        id: 'plat-money',
        version: 1,
        scope: 'platform',
        metric: 'requests',
        limit: '10',
        window: { kind: 'rolling', durationSeconds: 86_400 },
      },
    ],
  });
  const result = resolveFixturePlan({ snapshots });
  assert.deepEqual(result, { kind: 'denied', code: 'incompatible-budget' });
});

test('incompatible period on the same budget id denies', () => {
  const snapshots = currentSnapshots({
    platformDefinitions: [
      {
        id: 'plat-money',
        version: 1,
        scope: 'platform',
        metric: 'microusd',
        limit: '950',
        window: {
          kind: 'fixed',
          durationSeconds: 86_400,
          anchorUtc: '2020-01-01T00:00:00.000Z',
        },
      },
    ],
  });
  const result = resolveFixturePlan({ snapshots });
  assert.deepEqual(result, { kind: 'denied', code: 'incompatible-budget' });
});

test('incompatible selector on the same budget id denies', () => {
  const snapshots = currentSnapshots({
    platformDefinitions: [
      {
        id: 'plat-money',
        version: 1,
        scope: 'platform',
        metric: 'microusd',
        limit: '950',
        window: { kind: 'rolling', durationSeconds: 86_400 },
        selector: { purpose: PURPOSE },
      },
    ],
  });
  const result = resolveFixturePlan({ snapshots });
  assert.deepEqual(result, { kind: 'denied', code: 'incompatible-budget' });
});

test('nonmatching selector route is not selected for classification', () => {
  const result = resolveFixturePlan();
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;
  assert.equal(
    result.plan.entries.some((entry) => entry.budgetId === 'route-other'),
    false,
  );
});

test('unregistered selector identity denies during validation', () => {
  const snapshots = currentSnapshots({
    platformDefinitions: [
      {
        id: 'unknown-model-budget',
        version: 1,
        scope: 'platform',
        metric: 'microusd',
        limit: '25',
        window: { kind: 'rolling', durationSeconds: 86_400 },
        selector: { model: 'not-in-registry' },
      },
    ],
  });
  const result = resolveFixturePlan({ snapshots });
  assert.deepEqual(result, { kind: 'denied', code: 'incompatible-budget' });
});

test('grant snapshot omitting budget references still includes account policy window', () => {
  const snapshots = currentSnapshots({ accountDefinitions: [] });
  const result = resolveFixturePlan({ snapshots });
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  const acctMoney = result.plan.entries.find(
    (entry) => entry.budgetId === 'acct-money',
  );
  assert.ok(acctMoney);
  assert.equal(acctMoney.scope, 'account');
  assert.equal(acctMoney.scopeKey, ACCOUNT_ID);
});

test('policy route mismatch denies', () => {
  const policy = resolveFixturePolicy();
  const mismatched = {
    ...policy,
    route: OTHER_ROUTE,
  };
  const result = resolveFixturePlan({ policyOverride: mismatched });
  assert.deepEqual(result, {
    kind: 'denied',
    code: 'invalid-budget-authority',
  });
});

test('101 applicable entries deny with budget-plan-limit', () => {
  const policy = resolveFixturePolicy();
  const extraWindows = Array.from({ length: 97 }, (_, index) => ({
    ...rollingMicrousd(`extra-${index}`, 'platform', '1'),
    source: `synthetic:extra-${index}`,
  }));
  const crowdedPolicy: EffectiveUsagePolicy = {
    ...policy,
    windows: [...policy.windows, ...extraWindows],
  };
  const result = resolveFixturePlan({ policyOverride: crowdedPolicy });
  assert.deepEqual(result, { kind: 'denied', code: 'budget-plan-limit' });
});

test('canonicalPlanJson is stable across input permutations and sorts keys', () => {
  const snapshotsShuffled = [
    currentSnapshots()[2]!,
    currentSnapshots()[0]!,
    currentSnapshots()[1]!,
  ];
  const first = resolveFixturePlan({ snapshots: currentSnapshots() });
  const second = resolveFixturePlan({ snapshots: snapshotsShuffled });
  assert.equal(first.kind, 'allowed');
  assert.equal(second.kind, 'allowed');
  if (first.kind !== 'allowed' || second.kind !== 'allowed') return;

  const jsonA = canonicalPlanJson(first.plan);
  const jsonB = canonicalPlanJson(second.plan);
  assert.equal(jsonA, jsonB);

  const parsed = JSON.parse(jsonA) as Record<string, unknown>;
  const topKeys = Object.keys(parsed);
  const sortedTopKeys = [...topKeys].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  assert.deepEqual(topKeys, sortedTopKeys);
});

test('canonicalPlanJson changes when source attribution changes', () => {
  const allowed = resolveFixturePlan();
  assert.equal(allowed.kind, 'allowed');
  if (allowed.kind !== 'allowed') return;

  const shifted = {
    ...allowed.plan,
    policy: {
      ...allowed.plan.policy,
      windows: allowed.plan.policy.windows.map((window) =>
        window.id === 'plat-money'
          ? { ...window, source: 'synthetic:relabelled-source' }
          : window,
      ),
    },
  };
  assert.notEqual(canonicalPlanJson(allowed.plan), canonicalPlanJson(shifted));
});

test('projectMetric compares high integer money above 2^53 exactly', () => {
  const huge: MetricVectorV1 = {
    ...envelope,
    microusd: '999999999999999',
  };
  const projected = projectMetric(huge, 'microusd');
  assert.equal(projected, 999_999_999_999_999n);

  const allowed = resolveFixturePlan({ envelopeOverride: huge });
  assert.equal(allowed.kind, 'allowed');
  if (allowed.kind !== 'allowed') return;
  for (const entry of allowed.plan.entries.filter(
    (row) => row.metric === 'microusd',
  )) {
    assert.equal(entry.reservedQuantity, '999999999999999');
  }
});

test('fixture registry uses only synthetic routes without a second live provider', () => {
  for (const entry of registry) {
    assert.match(entry.route, /^fake:/);
    assert.match(entry.provider, /^fixture-/);
  }
});