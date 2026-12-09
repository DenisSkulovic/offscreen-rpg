import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { prepareIntent, sha256Hex } from '../../src/commands/intent.js';
import { launchStory, type LaunchDeps } from '../../src/commands/launch.js';
import {
  fundingRefusalCode,
  usageRefusalCode,
} from '../../src/commands/refusals.js';
import { currentTerms, readConsent } from '../../src/commands/consent.js';
import {
  effectiveSelectionSchema,
  selectionContent,
  selectionDigest,
  type EffectiveSelection,
} from '../../src/commands/quotes.js';
import {
  signQuote,
  type QuoteKeyRing,
} from '../../src/commands/quote-token.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { bell } from '../fixtures/starter.js';

const ACTOR = { userId: 'user-1' };
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const STORY = '22222222-2222-4222-8222-222222222222';
const ID = '33333333-3333-4333-8333-333333333333';

const KEYS: QuoteKeyRing = {
  current: { kid: 'k1', key: Buffer.alloc(32, 7) },
  previous: [],
};
const ROUTE = {
  transport: 'scripted' as const,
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

const invention = {
  characters: 'broad',
  places: 'broad',
  groups: 'broad',
  worldElements: 'broad',
  history: 'broad',
} as const;
const CUSTOM = effectiveSelectionSchema.parse({
  kind: 'custom',
  premise: 'A bell \0 under the tide',
  profilePin: { profileId: ID, revisionId: ID },
  references: [],
  creativeSettings: {
    overrides: {},
    invention,
    inventionPreset: 'open-world',
    inventionCeiling: invention,
  },
  executionMode: 'scripted',
  inspect: false,
});

const tokenFor = (
  selection: EffectiveSelection,
  terms = currentTerms(POLICY, ['initialization', 'opening']),
) =>
  signQuote(KEYS, {
    v: 1,
    actorId: ACTOR.userId,
    commandKey: LAUNCH,
    purpose: 'launch',
    selectionDigest: selectionDigest(selection),
    ...terms,
    expiresAt: '2030-01-01T00:00:00.000Z',
  });

const request = (over: Record<string, unknown> = {}) => ({
  launchId: LAUNCH,
  selection: CUSTOM,
  quoteToken: tokenFor(CUSTOM),
  ...over,
});

/** The receipt a committed launch of `request()` left. */
async function receipt() {
  const token = tokenFor(CUSTOM);
  const { envelope, texts } = selectionContent(CUSTOM);
  const { intent, intentDigest } = await prepareIntent({
    envelope: {
      v: 1,
      kind: 'launch',
      actor: ACTOR.userId,
      selection: envelope,
      openingPolicy: 'continue',
      quoteTokenDigest: sha256Hex(token),
      consent: currentTerms(POLICY, ['initialization', 'opening']) as never,
    },
    texts,
  });
  return {
    kind: 'launch',
    intent,
    intentDigest,
    storyId: STORY,
    admissionId: ID,
    attemptId: ID,
  };
}

interface World {
  receipt?: Awaited<ReturnType<typeof receipt>>;
  payerEnabled?: boolean;
  live?: boolean;
  commitFails?: boolean;
}

/** Records each lock and read. It has no write, so any write fails the test. */
function fakeDb(world: World = {}) {
  const log: string[] = [];
  const rowsOf = (table: string): unknown[] => {
    switch (table) {
      case 'usage_account':
        return [{ id: ID, enabled: world.payerEnabled ?? true, revision: 1n }];
      case 'story_play_command':
        return world.receipt ? [world.receipt] : [];
      case 'story':
        return [{ managedCollectionId: ID, currentConfigurationRevision: 1 }];
      case 'story_member':
        return [{ id: ID, canRead: true, canPlay: true, canAdmin: true }];
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  const tx = {
    select: () => ({
      from: (table: Table) => {
        const name = getTableName(table);
        log.push(name);
        const chain: Promise<unknown[]> = Object.assign(
          Promise.resolve(rowsOf(name)),
          { where: () => chain, for: () => chain, limit: () => chain },
        );
        return chain;
      },
    }),
    execute: async (statement: SQL) => {
      const { sql, params } = new PgDialect().sqlToQuery(statement);
      if (sql.includes('current_setting')) {
        return { rows: [{ level: 'read committed' }] };
      }
      if (sql.includes('clock_timestamp')) {
        log.push('expiry');
        return { rows: [{ live: world.live ?? true }] };
      }
      if (sql.includes('hashtextextended')) {
        log.push('actor lock');
      } else if (sql.includes('hashtext(')) {
        log.push('command lock');
      } else if (sql.includes('advisory') || params.includes(714092631)) {
        log.push('finance lock');
      }
      return { rows: [] };
    },
  };
  const db = {
    transaction: async (run: (handle: unknown) => Promise<unknown>) => {
      const value = await run(tx);
      if (world.commitFails) {
        throw Object.assign(new Error('connection lost'), { code: '08006' });
      }
      return value;
    },
  } as unknown as Parameters<typeof launchStory>[0];
  return { db, log };
}

const launchAuthority = (policy = POLICY) => ({
  scripted: { policy, funding: undefined, liveAuthority: undefined },
});

const deps = async (over: Partial<LaunchDeps> = {}): Promise<LaunchDeps> => ({
  authority: launchAuthority(),
  storyRuntime: {
    deployment: 'development-poc',
    scriptedRuntimeConfigured: true,
  },
  keys: KEYS,
  release: (await bell()).release,
  ...over,
});

const noDb = undefined as unknown as Parameters<typeof launchStory>[0];
const refusedWith = (code: string) => ({ status: 'refused', code });

test('malformed input and an unreadable token refuse before any transaction', async () => {
  const d = await deps();
  assert.deepEqual(
    await launchStory(noDb, d, ACTOR, request({ origin: {} })),
    refusedWith('invalid_selection'),
  );
  assert.deepEqual(
    await launchStory(noDb, d, ACTOR, request({ quoteToken: 'x.k1.y' })),
    refusedWith('quote_invalid'),
  );
});

test('the finance result maps to the launch result, and only an admission hints', async () => {
  const admitted = { status: 'admitted', launchId: LAUNCH, storyId: STORY };
  const replayed = { ...admitted, status: 'replayed' };
  const cases = [
    [{ status: 'committed', value: admitted }, admitted],
    [{ status: 'committed', value: replayed }, replayed],
    [{ status: 'commitUnknown' }, { status: 'commitUnknown' }],
    [
      { status: 'denied', reason: 'transaction_failed' },
      refusedWith('transaction_failed'),
    ],
    [{ status: 'conflict' }, refusedWith('operation_conflict')],
  ] as const;
  const hinted: string[] = [];
  for (const [finance, expected] of cases) {
    const d = await deps({
      financeTransaction: (async () => finance) as never,
      hints: {
        storyChanged: (storyId) => {
          hinted.push(storyId);
          throw new Error('hint channel down');
        },
      },
    });
    assert.deepEqual(await launchStory(noDb, d, ACTOR, request()), expected);
  }
  assert.deepEqual(hinted, [STORY]);
});

test('only exhausted headroom is an insufficient allowance', () => {
  assert.equal(fundingRefusalCode('rule_headroom'), 'insufficient_allowance');
  for (const reason of ['lane_missing', 'story_policy_cutover'] as const) {
    assert.equal(usageRefusalCode(reason), reason);
  }
});

test('a replay precedes expiry and payer state, in the shared lock order', async () => {
  const { db, log } = fakeDb({
    receipt: await receipt(),
    live: false,
    payerEnabled: false,
  });
  assert.deepEqual(await launchStory(db, await deps(), ACTOR, request()), {
    status: 'replayed',
    launchId: LAUNCH,
    storyId: STORY,
    attemptId: ID,
  });
  assert.deepEqual(log, [
    'finance lock',
    'actor lock',
    'usage_account',
    'command lock',
    'story_play_command',
    'story',
    'story_member',
    'story_play_command',
  ]);
});

test('a replay needs neither the current price nor the signing key', async () => {
  const { db } = fakeDb({ receipt: await receipt() });
  const rotated = await deps({
    authority: launchAuthority(
      writerAdmissionPolicy({ ...ROUTE, priceVersion: 'p2' }),
    ),
    keys: { current: { kid: 'k2', key: Buffer.alloc(32, 9) }, previous: [] },
  });
  const result = await launchStory(db, rotated, ACTOR, request());
  assert.equal(result.status, 'replayed');
});

test('the same key with another policy is another command', async () => {
  const { db } = fakeDb({ receipt: await receipt() });
  assert.deepEqual(
    await launchStory(
      db,
      await deps(),
      ACTOR,
      request({ openingPolicy: 'hold' }),
    ),
    refusedWith('operation_conflict'),
  );
});

test('the stored consent is the quoted terms', async () => {
  assert.deepEqual(
    readConsent((await receipt()).intent),
    currentTerms(POLICY, ['initialization', 'opening']),
  );
});

test('refusals before creation keep their code and write nothing', async () => {
  const other = effectiveSelectionSchema.parse({ ...CUSTOM, premise: 'Other' });
  const cases: [World, Partial<LaunchDeps>, Record<string, unknown>, string][] =
    [
      [{ live: false }, {}, {}, 'quote_expired'],
      [{}, {}, { selection: other }, 'quote_invalid'],
      [
        {},
        {
          authority: launchAuthority(
            writerAdmissionPolicy({
              ...ROUTE,
              capMicrousd: { ...ROUTE.capMicrousd, opening: '21' },
            }),
          ),
        },
        {},
        'quote_invalid',
      ],
      [{ payerEnabled: false }, {}, {}, 'account_unavailable'],
      [{}, {}, { openingPolicy: 'hold' }, 'hold_not_permitted'],
    ];
  for (const [world, over, input, code] of cases) {
    const { db } = fakeDb(world);
    assert.deepEqual(
      await launchStory(db, await deps(over), ACTOR, request(input)),
      refusedWith(code),
      code,
    );
  }
});

test('a lost commit acknowledgement after the body is commitUnknown', async () => {
  const { db } = fakeDb({ receipt: await receipt(), commitFails: true });
  assert.deepEqual(await launchStory(db, await deps(), ACTOR, request()), {
    status: 'commitUnknown',
  });
});

test('a prepared launch never reaches Usage', async () => {
  const { release, pin } = await bell();
  const experience = release.resolveExperience(pin);
  assert.ok(experience.status === 'ok');
  const selection = effectiveSelectionSchema.parse({
    kind: 'prepared',
    experiencePin: pin,
    executionMode: 'scripted',
    supportedCustomization: {
      profilePin: { profileId: ID, revisionId: ID },
      references: [],
      creativeSettings: {
        overrides: {},
        invention: experience.value.recommendedInvention,
        inventionPreset: experience.value.inventionPreset,
      },
    },
    inspect: false,
  });
  const free = {
    phaseCaps: { initialization: '0', opening: '0' },
    priceDigest: null,
    route: null,
  };
  const input = request({
    selection,
    quoteToken: tokenFor(selection, free),
  });
  const d = await deps({
    release,
    financeTransaction: (() => {
      throw new Error('Usage was called');
    }) as never,
  });
  const expired = fakeDb({ live: false });
  assert.deepEqual(
    await launchStory(expired.db, d, ACTOR, input),
    refusedWith('quote_expired'),
  );
  assert.deepEqual(expired.log, [
    'command lock',
    'story_play_command',
    'expiry',
  ]);
  assert.deepEqual(
    await launchStory(
      fakeDb().db,
      d,
      ACTOR,
      request({ ...input, openingPolicy: 'hold' }),
    ),
    refusedWith('invalid_selection'),
  );
});
