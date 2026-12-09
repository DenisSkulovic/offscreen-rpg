import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { getTableName, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { financeTransaction } from '@offscreen/usage/composition';
import {
  buildAdmission,
  findUsageLane,
  storyPlayTrustedContext,
  type CurrentFunding,
  type StoryPlayAuthorityDeps,
} from '../../src/writing/usage.js';
import { canonicalIntentJson, sha256Hex } from '../../src/commands/intent.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  LIVE_ROUTE_DIGEST_RESTRICTIONS,
  LIVE_ROUTE_FINANCIAL_POLICY,
  microusdPerMillionTokensToUsd,
  openRouterProviderRouting,
  writerAdmissionPolicy,
  type LiveWriterRouteConfiguration,
  type ScriptedWriterRouteConfiguration,
  type WriterRouteConfiguration,
} from '../../src/writing/route-policy.js';
import { buildStepQuote } from '../../src/writing/steps/binding.js';
import { readSyntheticFunding } from '../../src/execution/synthetic-funding.js';

// Usage exports no schema subpath; load its built module beside the composition entry.
const load = createRequire(__filename);
const usageSchemas = load(
  join(
    dirname(load.resolve('@offscreen/usage/composition')),
    '..',
    'schemas.js',
  ),
) as {
  admissionSchema: { parse(value: unknown): unknown };
  canonicalDigest(value: unknown): string;
};

const ROUTE: WriterRouteConfiguration = {
  transport: 'scripted',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
};
const POLICY = writerAdmissionPolicy(ROUTE);

const LIVE_ROUTE: WriterRouteConfiguration = {
  transport: 'live',
  routeId: 'live-fixture',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'openrouter',
  billingNamespace: 'openrouter-live',
  endpoint: LIVE_OPENROUTER_CHAT_ENDPOINT,
  priceVersion: '2026-12-08',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxOutputTokensPerStep: 8192,
  maxPhysicalDispatches: 16,
  capMicrousd: {
    initialization: '300000',
    opening: '250000',
    continuation: '200000',
  },
};
const LIVE_POLICY = writerAdmissionPolicy(LIVE_ROUTE);

const STORY = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const LANE = '33333333-3333-4333-8333-333333333333';
const ACTOR = 'user-1';
const VALID_UNTIL = '2030-01-01T00:00:00.000Z';

const policyRow = (kind: string, key: string, rules: unknown) => ({
  rules,
  revision: 1n,
  digest: usageSchemas.canonicalDigest({
    scopeKind: kind,
    scopeKey: key,
    revision: '1',
    rules,
  }),
});
const lifetime = (key: string) => ({
  key,
  limitMicrousd: '1000',
  window: { kind: 'lifetime' },
});
const PLATFORM = policyRow('platform', 'platform', [
  lifetime('p-life'),
  {
    key: 'p-day',
    limitMicrousd: '1000',
    window: { kind: 'local_day', zone: 'Europe/Vilnius' },
  },
]);
const ACCOUNT_POLICY = policyRow('account', ACCOUNT, [
  lifetime('sponsored-lifetime'),
]);
const SCOPE_REVISIONS = [
  {
    scopeKind: 'platform' as const,
    scopeKey: 'platform',
    revision: '1',
    digest: PLATFORM.digest,
  },
  {
    scopeKind: 'account' as const,
    scopeKey: ACCOUNT,
    revision: '1',
    digest: ACCOUNT_POLICY.digest,
  },
];

interface World {
  canPlay: boolean;
  payerEnabled: boolean;
  lanes: readonly { id: string }[];
  /** Replaces the account's published rules. */
  accountRules?: typeof ACCOUNT_POLICY;
}

/** Answers only the named reads, so the real Usage and Stories functions run. */
function fakeDb(world: World) {
  const rowsOf = (table: string, condition: SQL): readonly unknown[] => {
    switch (table) {
      case 'story_member':
        return [
          {
            id: 'member-1',
            canAdmin: false,
            canRead: true,
            canPlay: world.canPlay,
          },
        ];
      case 'usage_account':
        return [{ id: ACCOUNT, revision: 3n, enabled: world.payerEnabled }];
      case 'usage_policy_revision': {
        const [kind] = new PgDialect().sqlToQuery(condition).params;
        if (kind === 'platform') {
          return [PLATFORM];
        }
        return kind === 'account' ? [world.accountRules ?? ACCOUNT_POLICY] : [];
      }
      case 'usage_lane':
        return world.lanes;
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  const tx = {
    execute: async () => ({ rows: [] }),
    select: () => ({
      from: (table: Table) => ({
        where: (condition: SQL) => {
          const rows = Promise.resolve(rowsOf(getTableName(table), condition));
          const chain = Object.assign(rows, {
            for: () => chain,
            limit: () => chain,
            orderBy: () => chain,
          });
          return chain;
        },
      }),
    }),
  };
  return {
    transaction: (body: (handle: unknown) => Promise<unknown>) => body(tx),
  } as unknown as Parameters<typeof financeTransaction>[0];
}

const world = (over: Partial<World> = {}): World => ({
  canPlay: true,
  payerEnabled: true,
  lanes: [{ id: LANE }],
  ...over,
});

const admission = (policy = POLICY, scopeRevisions = SCOPE_REVISIONS) =>
  buildAdmission({
    purpose: 'opening',
    attemptId: 'attempt-1',
    accountId: ACCOUNT,
    laneId: LANE,
    actorId: ACTOR,
    storyId: STORY,
    scopeRevisions,
    expiresAt: '2029-01-01T00:00:00.000Z',
    policy,
  });

const funding =
  (fundingMode: CurrentFunding['fundingMode'] = 'sponsored') =>
  async (): Promise<CurrentFunding> => ({
    fundingMode,
    validUntil: VALID_UNTIL,
  });

async function check(
  deps: StoryPlayAuthorityDeps,
  state: World = world(),
  wanted = admission(),
) {
  const result = await financeTransaction(fakeDb(state), (tx, fin) =>
    storyPlayTrustedContext(deps, fin).checkCurrentAdmission(tx, wanted),
  );
  assert.equal(result.status, 'committed');
  return (result as Extract<typeof result, { status: 'committed' }>).value;
}

test('the price digest covers every price field and nothing else', () => {
  const digest = (over: Partial<ScriptedWriterRouteConfiguration>) =>
    writerAdmissionPolicy({ ...ROUTE, ...over }).opening.priceDigest;
  const base = digest({});
  for (const over of [
    { routeId: 'route-b' },
    { routeVersion: 'v2' },
    { providerId: 'provider-b' },
    { modelId: 'model-b' },
    { priceVersion: 'p2' },
    {
      unitPrices: {
        ...ROUTE.unitPrices,
        inputMicrousdPerMillionTokens: '101',
      },
    },
    {
      unitPrices: {
        ...ROUTE.unitPrices,
        outputMicrousdPerMillionTokens: '401',
      },
    },
  ]) {
    assert.notEqual(digest(over), base, JSON.stringify(over));
  }
  assert.equal(digest({ issuer: 'other', maxPhysicalDispatches: 5 }), base);
});

test('explicit scripted transport keeps the historical price digest', () => {
  const historical = sha256Hex(
    canonicalIntentJson({
      routeId: ROUTE.routeId,
      routeVersion: ROUTE.routeVersion,
      providerId: ROUTE.providerId,
      modelId: ROUTE.modelId,
      priceVersion: ROUTE.priceVersion,
      unitPrices: ROUTE.unitPrices,
    }),
  );
  assert.equal(POLICY.opening.priceDigest, historical);
});

test('live price digest covers material route fields', () => {
  const digest = (
    over: Partial<Omit<LiveWriterRouteConfiguration, 'transport'>>,
  ) => writerAdmissionPolicy({ ...LIVE_ROUTE, ...over }).opening.priceDigest;
  const base = digest({});
  for (const over of [
    { routeId: 'other-live' },
    { priceVersion: 'next' },
    { maxInputTokensPerStep: 127_999 },
    { maxOutputTokensPerStep: 8191 },
    {
      unitPrices: {
        ...LIVE_ROUTE.unitPrices,
        outputMicrousdPerMillionTokens: '600001',
      },
    },
    { capMicrousd: { ...LIVE_ROUTE.capMicrousd, opening: '250001' } },
  ]) {
    assert.notEqual(digest(over), base, JSON.stringify(over));
  }
});

test('live routes refuse missing or invalid input token bounds', () => {
  assert.throws(() =>
    writerAdmissionPolicy({
      ...LIVE_ROUTE,
      maxInputTokensPerStep: 0,
    } as WriterRouteConfiguration),
  );
  assert.throws(() =>
    writerAdmissionPolicy({
      ...LIVE_ROUTE,
      maxInputTokensPerStep: 1.5,
    } as unknown as WriterRouteConfiguration),
  );
  const { maxInputTokensPerStep: _omit, ...withoutInputCeiling } = LIVE_ROUTE;
  assert.throws(() =>
    writerAdmissionPolicy(
      withoutInputCeiling as unknown as WriterRouteConfiguration,
    ),
  );
  assert.throws(() =>
    writerAdmissionPolicy({
      ...LIVE_ROUTE,
      endpoint: 'https://provider.invalid/v1/chat/completions',
    }),
  );
});

test('live quote uses native input ceiling and reduces for lower output caps', () => {
  const quoteAtMax = buildStepQuote({
    wire: { sha256: 'a'.repeat(64), size: 50 },
    maxOutputTokens: LIVE_ROUTE.maxOutputTokensPerStep,
    policy: LIVE_POLICY.opening,
    executionInvocationId: ACTOR,
    expiresAt: VALID_UNTIL,
  });
  assert.equal(quoteAtMax.boundMicrousd, '24116');
  const smallerOutput = buildStepQuote({
    wire: { sha256: 'a'.repeat(64), size: 50 },
    maxOutputTokens: 100,
    policy: LIVE_POLICY.opening,
    executionInvocationId: ACTOR,
    expiresAt: VALID_UNTIL,
  });
  assert.ok(
    BigInt(smallerOutput.boundMicrousd) < BigInt(quoteAtMax.boundMicrousd),
  );
  const inputMax = quoteAtMax.nativeUnitMaxima.find(
    (unit) => unit.unit === 'input_tokens',
  );
  assert.equal(
    inputMax?.state === 'known' && inputMax.maximum,
    String(LIVE_ROUTE.maxInputTokensPerStep),
  );
});

test('live route digest restrictions retain financial policy separate from native wire routing', () => {
  assert.deepEqual(
    { ...LIVE_ROUTE_DIGEST_RESTRICTIONS },
    {
      ...LIVE_ROUTE_FINANCIAL_POLICY,
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
  );
});

test('openRouter routing carries exact serialized native prices only', () => {
  const routing = openRouterProviderRouting(LIVE_ROUTE);
  assert.deepEqual(routing, {
    only: ['openai'],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    max_price: { prompt: 0.15, completion: 0.6, request: 0 },
  });
  for (const key of [
    'text_prompt_completion_billing_only',
    'no_request_priced_features',
    'no_paid_plugins',
    'no_server_tools',
    'no_byok',
  ]) {
    assert.equal(
      key in routing,
      false,
      `financial policy leaked onto routing: ${key}`,
    );
  }
  assert.equal(
    microusdPerMillionTokensToUsd(
      LIVE_ROUTE.unitPrices.inputMicrousdPerMillionTokens,
    ),
    0.15,
  );
});

test('microusd conversion accepts only exact JSON decimal USD-per-million values', () => {
  assert.equal(microusdPerMillionTokensToUsd('0'), 0);
  assert.equal(JSON.stringify(microusdPerMillionTokensToUsd('0')), '0');
  assert.equal(microusdPerMillionTokensToUsd('1'), 0.000001);
  assert.equal(JSON.stringify(microusdPerMillionTokensToUsd('1')), '0.000001');
  assert.equal(microusdPerMillionTokensToUsd('150000'), 0.15);
  assert.equal(JSON.stringify(microusdPerMillionTokensToUsd('150000')), '0.15');
  assert.equal(microusdPerMillionTokensToUsd('600000'), 0.6);
  assert.equal(JSON.stringify(microusdPerMillionTokensToUsd('600000')), '0.6');
});

test('unsafe microusd conversion refuses before dispatch', () => {
  assert.throws(
    () => microusdPerMillionTokensToUsd(String(Number.MAX_SAFE_INTEGER + 1)),
    RangeError,
  );
  assert.throws(
    () => microusdPerMillionTokensToUsd('9007199254740971'),
    RangeError,
  );
});

test('the route configuration is strict and has no default', () => {
  for (const missing of [
    'issuer',
    'billingNamespace',
    'capMicrousd',
    'maxOutputTokensPerStep',
  ] as const) {
    const route: Partial<WriterRouteConfiguration> = { ...ROUTE };
    delete route[missing];
    assert.throws(() =>
      writerAdmissionPolicy(route as WriterRouteConfiguration),
    );
  }
  assert.throws(() =>
    writerAdmissionPolicy({ ...ROUTE, extra: 1 } as WriterRouteConfiguration),
  );
  assert.throws(() =>
    writerAdmissionPolicy({
      ...ROUTE,
      capMicrousd: { ...ROUTE.capMicrousd, opening: '0' },
    }),
  );
  for (const maxOutputTokensPerStep of [0, 1.5, 65537]) {
    assert.throws(() =>
      writerAdmissionPolicy({ ...ROUTE, maxOutputTokensPerStep }),
    );
  }
});

test('a built admission parses with the Usage admission schema', () => {
  const built = admission();
  assert.deepEqual(usageSchemas.admissionSchema.parse(built), built);
  assert.equal(built.capMicrousd, '20');
  assert.equal(built.taskNamespace, 'story-play');
  assert.equal(built.beneficiaryUserId, ACTOR);
  assert.deepEqual(built.scopeRevisions, SCOPE_REVISIONS);
  assert.notEqual(
    admission().executionInvocationId,
    built.executionInvocationId,
  );
});

test('database-backed live uses the operation deadline as validUntil', async () => {
  const expiresAt = '2029-06-01T12:00:00.000Z';
  const answer = await check(
    { policy: LIVE_POLICY, funding: funding() },
    world(),
    buildAdmission({
      purpose: 'opening',
      attemptId: 'attempt-live',
      accountId: ACCOUNT,
      laneId: LANE,
      actorId: ACTOR,
      storyId: STORY,
      scopeRevisions: SCOPE_REVISIONS,
      expiresAt,
      policy: LIVE_POLICY,
    }),
  );
  assert.ok(answer.ok);
  assert.equal((answer.current as Record<string, unknown>)['transport'], 'live');
  assert.equal((answer.current as Record<string, unknown>)['validUntil'], expiresAt);
});

test('live admission with permission fields refuses without legacy authority', async () => {
  const bound = usageSchemas.admissionSchema.parse({
    ...admission(LIVE_POLICY),
    livePermissionId: '44444444-4444-4444-8444-444444444444',
    livePermissionDigest: 'a'.repeat(64),
    liveMissionKey: 'mission',
  }) as ReturnType<typeof admission>;
  assert.deepEqual(
    await check({ policy: LIVE_POLICY, funding: funding() }, world(), bound),
    { ok: false, reason: 'live_permission_mismatch' },
  );
});

test('scripted transport forbids live permission fields', async () => {
  const bound = usageSchemas.admissionSchema.parse({
    ...admission(),
    livePermissionId: '44444444-4444-4444-8444-444444444444',
    livePermissionDigest: 'a'.repeat(64),
    liveMissionKey: 'mission',
  }) as ReturnType<typeof admission>;
  assert.deepEqual(await check({ policy: POLICY, funding: funding() }, world(), bound), {
    ok: false,
    reason: 'live_permission_forbidden',
  });
});

test('current facts are answered under the lock', async () => {
  const answer = await check({ policy: POLICY, funding: funding() });
  assert.ok(answer.ok);
  const current = answer.current as Record<string, unknown>;
  assert.equal(current['accountId'], ACCOUNT);
  assert.equal(current['validUntil'], VALID_UNTIL);
  assert.equal(current['priceDigest'], POLICY.opening.priceDigest);
  assert.deepEqual(current['scopeRevisions'], SCOPE_REVISIONS);
  assert.match(current['evidenceDigest'] as string, /^[0-9a-f]{64}$/);
});

test('each lost authority is refused with its reason', async () => {
  const deps = { policy: POLICY, funding: funding() };
  const repriced = writerAdmissionPolicy({ ...ROUTE, priceVersion: 'p2' });
  const rerouted = writerAdmissionPolicy({ ...ROUTE, modelId: 'model-b' });
  const cases = [
    ['participant_revoked', check(deps, world({ canPlay: false }))],
    ['account_unavailable', check(deps, world({ payerEnabled: false }))],
    ['price_changed', check({ ...deps, policy: repriced })],
    ['route_changed', check({ ...deps, policy: rerouted })],
    [
      'funding_mode_not_sponsored',
      check({ policy: POLICY, funding: funding('prepaid') }),
    ],
    [
      'scope_revision_stale',
      check(
        deps,
        world(),
        admission(POLICY, [
          SCOPE_REVISIONS[0]!,
          { ...SCOPE_REVISIONS[1]!, revision: '2' },
        ]),
      ),
    ],
    ['authority_unavailable', check({ policy: POLICY })],
    [
      'authority_unavailable',
      check({ policy: POLICY, funding: async () => undefined }),
    ],
  ] as const;
  for (const [reason, answer] of cases) {
    assert.deepEqual(await answer, { ok: false, reason });
  }
});

test('a route without a Usage lane is refused', async () => {
  const find = async (lanes: World['lanes']) => {
    const result = await financeTransaction(fakeDb(world({ lanes })), (tx) =>
      findUsageLane(tx, POLICY.opening),
    );
    return result.status === 'committed' ? result.value : result;
  };
  assert.deepEqual(await find([{ id: LANE }]), {
    status: 'found',
    laneId: LANE,
  });
  assert.deepEqual(await find([]), {
    status: 'denied',
    reason: 'lane_missing',
  });
});

const SYNTHETIC = {
  STORY_SYNTHETIC_FUNDING: 'enabled',
  STORY_SYNTHETIC_FUNDING_ACCOUNTS: ACCOUNT,
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  MODELS_TRANSPORT: 'scripted',
};
const synthetic = (accounts = ACCOUNT) =>
  readSyntheticFunding({
    ...SYNTHETIC,
    STORY_SYNTHETIC_FUNDING_ACCOUNTS: accounts,
  })!;

test('synthetic funding is off unless explicitly enabled', () => {
  for (const env of [
    {},
    { OFFSCREEN_DEPLOYMENT: 'development-poc', MODELS_TRANSPORT: 'scripted' },
    { MODELS_TRANSPORT: 'live', OFFSCREEN_DEPLOYMENT: 'production' },
  ]) {
    assert.equal(readSyntheticFunding(env), undefined);
  }
});

test('synthetic funding refuses every incompatible configuration', () => {
  const cases: [Record<string, string | undefined>, string][] = [
    [{ OFFSCREEN_DEPLOYMENT: undefined }, 'OFFSCREEN_DEPLOYMENT'],
    [{ OFFSCREEN_DEPLOYMENT: 'staging' }, 'OFFSCREEN_DEPLOYMENT'],
    [{ OFFSCREEN_DEPLOYMENT: 'production' }, 'OFFSCREEN_DEPLOYMENT'],
    [{ MODELS_TRANSPORT: 'live' }, 'MODELS_TRANSPORT'],
    [{ MODELS_TRANSPORT: undefined }, 'MODELS_TRANSPORT'],
    [
      { STORY_SYNTHETIC_FUNDING_ACCOUNTS: undefined },
      'STORY_SYNTHETIC_FUNDING_ACCOUNTS',
    ],
    [
      { STORY_SYNTHETIC_FUNDING_ACCOUNTS: '' },
      'STORY_SYNTHETIC_FUNDING_ACCOUNTS',
    ],
    [
      { STORY_SYNTHETIC_FUNDING_ACCOUNTS: '*' },
      'STORY_SYNTHETIC_FUNDING_ACCOUNTS',
    ],
    [{ STORY_SYNTHETIC_FUNDING: 'true' }, 'STORY_SYNTHETIC_FUNDING'],
    // A designation without the switch is a half-made setting, not "off".
    [{ STORY_SYNTHETIC_FUNDING: undefined }, 'STORY_SYNTHETIC_FUNDING'],
  ];
  for (const [over, name] of cases) {
    assert.throws(
      () => readSyntheticFunding({ ...SYNTHETIC, ...over }),
      new RegExp(`Invalid synthetic funding: .*${name}`),
      JSON.stringify(over),
    );
  }
});

test('synthetic funding answers only for a designated account', async () => {
  const funded = await check({ policy: POLICY, funding: synthetic() });
  assert.equal(funded.ok, true);
  assert.deepEqual(
    await check({
      policy: POLICY,
      funding: synthetic('44444444-4444-4444-8444-444444444444'),
    }),
    { ok: false, reason: 'authority_unavailable' },
  );
});

test('synthetic funding bypasses no payer, sponsorship or revision check', async () => {
  const deps = { policy: POLICY, funding: synthetic() };
  assert.deepEqual(await check(deps, world({ payerEnabled: false })), {
    ok: false,
    reason: 'account_unavailable',
  });
  const unsponsored = policyRow('account', ACCOUNT, [lifetime('other')]);
  assert.deepEqual(await check(deps, world({ accountRules: unsponsored })), {
    ok: false,
    reason: 'sponsored_rule_missing',
  });
  assert.deepEqual(await check(deps, world(), admission(POLICY, [])), {
    ok: false,
    reason: 'scope_revision_stale',
  });
});

test('Usage refuses a scripted lane that is not synthetic_only', () => {
  const { decideLane } = load(
    join(
      dirname(load.resolve('@offscreen/usage/composition')),
      '..',
      'db',
      'queries.js',
    ),
  ) as {
    decideLane(facts: object, context: object): string | undefined;
  };
  const ctx = {
    ...ROUTE,
    priceDigest: 'a'.repeat(64),
  };
  assert.equal(
    decideLane({ transport: 'scripted', mode: 'disabled' }, ctx),
    'lane_not_synthetic',
  );
  assert.equal(
    decideLane({ transport: 'scripted', mode: 'live_enabled' }, ctx),
    'lane_not_synthetic',
  );
});
