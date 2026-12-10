import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type Table } from 'drizzle-orm';
import { financeTransaction } from '@offscreen/usage/composition';
import { spendingRefusal } from '../../src/writing/usage.js';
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
const ACTOR = 'user-1';
const VALID_UNTIL = '2030-01-01T00:00:00.000Z';

interface World {
  canPlay: boolean;
  /** The actor's paying account; none when absent. */
  account: { id: string; enabled: boolean } | undefined;
}

/** Answers only the payer and member reads, so the real Usage and Stories functions run. */
function fakeDb(world: World) {
  const rowsOf = (table: string): readonly unknown[] => {
    switch (table) {
      case 'story_member':
        return [
          {
            id: 'member-1',
            userId: ACTOR,
            canAdmin: false,
            canRead: true,
            canPlay: world.canPlay,
          },
        ];
      case 'usage_account':
        return world.account === undefined
          ? []
          : [{ ...world.account, userId: ACTOR }];
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  const select = () => ({
    from: (table: Table) => ({
      where: () => {
        const rows = Promise.resolve(rowsOf(getTableName(table)));
        return Object.assign(rows, { for: () => rows });
      },
    }),
  });
  const tx = {
    // The finance transaction restores the lock timeout it read.
    execute: async () => ({ rows: [{ previous: '0' }] }),
    select,
  };
  return {
    transaction: (body: (handle: unknown) => Promise<unknown>) => body(tx),
  } as unknown as Parameters<typeof financeTransaction>[0];
}

const world = (over: Partial<World> = {}): World => ({
  canPlay: true,
  account: { id: ACCOUNT, enabled: true },
  ...over,
});

async function refusal(state: World, accountId = ACCOUNT) {
  const result = await financeTransaction(fakeDb(state), (tx, fin) =>
    spendingRefusal(tx, fin, { userId: ACTOR, storyId: STORY, accountId }),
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
  const withoutInputCeiling: Record<string, unknown> = { ...LIVE_ROUTE };
  delete withoutInputCeiling.maxInputTokensPerStep;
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

test('only the same enabled payer and a current player may still spend', async () => {
  assert.equal(await refusal(world()), undefined);
  const cases = [
    ['participant_revoked', refusal(world({ canPlay: false }))],
    [
      'payer_disabled',
      refusal(world({ account: { id: ACCOUNT, enabled: false } })),
    ],
    ['payer_missing', refusal(world({ account: undefined }))],
    [
      'payer_changed',
      refusal(world(), '44444444-4444-4444-8444-444444444444'),
    ],
  ] as const;
  for (const [reason, answer] of cases) {
    assert.equal(await answer, reason);
  }
});
