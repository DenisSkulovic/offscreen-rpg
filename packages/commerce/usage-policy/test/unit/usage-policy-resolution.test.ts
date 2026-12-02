import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  effectiveUsagePolicySchema,
  usageLimitKeys,
  type UsageLimits,
} from '../../src/usage-policy.js';
import { resolveEffectiveUsagePolicy } from '../../src/usage-policy-resolution.js';

const ROUTE = 'fake:economy';

const platformLimits: UsageLimits = {
  maxInputTokensPerRequest: 10_000,
  maxSerializedBytesPerRequest: 50_000,
  maxGeneratedTokensPerRequest: 4_000,
  maxReasoningTokensPerRequest: 2_000,
  maxInputTokensPerOperation: 30_000,
  maxGeneratedTokensPerOperation: 8_000,
  maxModelRoundsPerOperation: 5,
  maxReadsPerOperation: 10,
  maxRetainedReadBytes: 100_000,
  maxMicrousdPerOperation: '100',
  maxInFlightDispatches: 20,
  maxBackgroundJobsPerWindow: 100,
};

const entitlementLimits: UsageLimits = {
  ...platformLimits,
  maxInputTokensPerRequest: 8_000,
  maxSerializedBytesPerRequest: 40_000,
  maxGeneratedTokensPerRequest: 3_000,
  maxReasoningTokensPerRequest: 1_500,
  maxInputTokensPerOperation: 24_000,
  maxGeneratedTokensPerOperation: 6_000,
  maxModelRoundsPerOperation: 4,
  maxReadsPerOperation: 6,
  maxRetainedReadBytes: 80_000,
  maxMicrousdPerOperation: '999999999999999',
  maxInFlightDispatches: 12,
  maxBackgroundJobsPerWindow: 50,
};

const restrictionLimits = {
  maxInputTokensPerRequest: 5_000,
  maxSerializedBytesPerRequest: 25_000,
  maxGeneratedTokensPerRequest: 2_000,
  maxReasoningTokensPerRequest: 1_000,
  maxInputTokensPerOperation: 15_000,
  maxGeneratedTokensPerOperation: 4_000,
  maxModelRoundsPerOperation: 2,
  maxReadsPerOperation: 2,
  maxRetainedReadBytes: 40_000,
  maxMicrousdPerOperation: '99',
  maxInFlightDispatches: 4,
  maxBackgroundJobsPerWindow: 10,
};

function rollingWindow(
  id: string,
  scope: 'platform' | 'account' | 'story',
) {
  return {
    id,
    version: 1,
    scope,
    metric: 'requests' as const,
    limit: '500',
    window: { kind: 'rolling' as const, durationSeconds: 86_400 },
  };
}

const platform = {
  schemaVersion: 1 as const,
  id: 'test-platform.v1',
  revision: 1,
  enabled: true,
  allowedRoutes: [ROUTE, 'fake:standard'],
  defaultRoute: ROUTE,
  fundingModes: ['sponsored', 'prepaid', 'on-demand'] as const,
  recovery: 'auto-resume' as const,
  limits: platformLimits,
  windows: [rollingWindow('plat-req', 'platform')],
};

const entitlement = {
  schemaVersion: 1 as const,
  id: 'test-entitlement.v1',
  revision: 2,
  enabled: true,
  allowedRoutes: [ROUTE],
  defaultRoute: ROUTE,
  fundingModes: ['prepaid'] as const,
  recovery: 'auto-resume' as const,
  limits: entitlementLimits,
  windows: [rollingWindow('ent-req', 'account')],
};

const restriction = {
  schemaVersion: 1 as const,
  id: 'test-restriction.v1',
  revision: 1,
  limits: restrictionLimits,
  windows: [rollingWindow('res-req', 'story')],
};

test('allowed result uses the minimum of each limit including bigint microusd', () => {
  const result = resolveEffectiveUsagePolicy({
    platform,
    entitlement,
    restrictions: [restriction],
    requestedRoute: ROUTE,
    requestedFundingMode: 'prepaid',
  });
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  for (const key of usageLimitKeys) {
    const values = [
      platform.limits[key],
      entitlement.limits[key],
      restrictionLimits[key],
    ];
    const expected =
      key === 'maxMicrousdPerOperation'
        ? values.reduce((minimum, current) =>
            BigInt(String(current)) < BigInt(String(minimum)) ? current : minimum,
          )
        : Math.min(...values.map((value) => Number(value)));
    assert.equal(result.policy.limits[key], expected, key);
  }

  assert.equal(result.policy.limits.maxMicrousdPerOperation, '99');
  assert.deepEqual(
    effectiveUsagePolicySchema.parse(result.policy),
    result.policy,
  );
});

test('disabled source denies with policy_disabled and that source id', () => {
  const disabledEntitlement = { ...entitlement, enabled: false };
  const result = resolveEffectiveUsagePolicy({
    platform,
    entitlement: disabledEntitlement,
    requestedFundingMode: 'prepaid',
  });
  assert.deepEqual(result, {
    kind: 'denied',
    reason: 'policy_disabled',
    source: 'entitlement:test-entitlement.v1',
  });
});

test('prohibited requested route denies with route_not_allowed', () => {
  const result = resolveEffectiveUsagePolicy({
    platform,
    entitlement,
    requestedRoute: 'fake:advanced',
    requestedFundingMode: 'prepaid',
  });
  assert.deepEqual(result, {
    kind: 'denied',
    reason: 'route_not_allowed',
    source: 'requested-route',
  });
});

test('prohibited requested funding mode denies with funding_mode_not_allowed', () => {
  const sponsoredOnly = {
    ...platform,
    fundingModes: ['sponsored'] as const,
  };
  const result = resolveEffectiveUsagePolicy({
    platform: sponsoredOnly,
    entitlement: { ...entitlement, fundingModes: ['sponsored'] as const },
    requestedRoute: ROUTE,
    requestedFundingMode: 'on-demand',
  });
  assert.deepEqual(result, {
    kind: 'denied',
    reason: 'funding_mode_not_allowed',
    source: 'requested-funding-mode',
  });
});

test('windows follow source order and keep source labels', () => {
  const result = resolveEffectiveUsagePolicy({
    platform,
    entitlement,
    restrictions: [restriction],
    requestedRoute: ROUTE,
    requestedFundingMode: 'prepaid',
  });
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  assert.deepEqual(
    result.policy.windows.map(({ id, source }) => ({ id, source })),
    [
      { id: 'plat-req', source: 'platform:test-platform.v1' },
      { id: 'ent-req', source: 'entitlement:test-entitlement.v1' },
      { id: 'res-req', source: 'restriction:test-restriction.v1' },
    ],
  );
});

test('generated-token ceiling lowers reasoning and records limitSources', () => {
  const highReasoningPlatform = {
    ...platform,
    limits: {
      ...platformLimits,
      maxGeneratedTokensPerRequest: 1_000,
      maxReasoningTokensPerRequest: 800,
      maxGeneratedTokensPerOperation: 2_000,
    },
  };
  const highReasoningEntitlement = {
    ...entitlement,
    limits: {
      ...entitlementLimits,
      maxGeneratedTokensPerRequest: 500,
      maxReasoningTokensPerRequest: 400,
      maxGeneratedTokensPerOperation: 1_000,
    },
  };
  const lowGeneratedRestriction = {
    ...restriction,
    limits: { maxGeneratedTokensPerRequest: 100 },
  };

  const result = resolveEffectiveUsagePolicy({
    platform: highReasoningPlatform,
    entitlement: highReasoningEntitlement,
    restrictions: [lowGeneratedRestriction],
    requestedRoute: ROUTE,
    requestedFundingMode: 'prepaid',
  });
  assert.equal(result.kind, 'allowed');
  if (result.kind !== 'allowed') return;

  assert.equal(result.policy.limits.maxGeneratedTokensPerRequest, 100);
  assert.equal(result.policy.limits.maxReasoningTokensPerRequest, 100);
  assert.deepEqual(
    result.policy.limitSources.maxReasoningTokensPerRequest,
    [
      {
        source: 'platform:test-platform.v1',
        value: 800,
      },
      {
        source: 'entitlement:test-entitlement.v1',
        value: 400,
      },
      {
        source: 'generated-token-ceiling',
        value: 100,
      },
    ],
  );
});