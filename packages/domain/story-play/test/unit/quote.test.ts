import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { getTableName, type SQL, type Table } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  effectiveSelectionSchema,
  quoteCommand,
  quoteLaunch,
  quoteTtlSecondsSchema,
  selectionDigest,
  type LaunchQuoteDeps,
  type LaunchQuoteResult,
} from '../../src/commands/quotes.js';
import {
  verifyQuote,
  type QuoteKeyRing,
} from '../../src/commands/quote-token.js';
import { writerAdmissionPolicy } from '../../src/writing/route-policy.js';
import { bell, delistedRelease } from '../fixtures/starter.js';

const ACTOR = { userId: 'user-1' };
const STORY = '11111111-1111-4111-8111-111111111111';
const PROFILE = '22222222-2222-4222-8222-222222222222';
const REVISION = '33333333-3333-4333-8333-333333333333';
const ID = '44444444-4444-4444-8444-444444444444';
const NOW_MS = Date.parse('2030-01-01T00:00:00.000Z');

const KEYS: QuoteKeyRing = {
  current: { kid: 'k1', key: Buffer.alloc(32, 7) },
  previous: [],
};
const POLICY = writerAdmissionPolicy({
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
});

interface World {
  canPlay: boolean;
  archived: boolean;
  /** The admission purpose of the attempt a retry names. */
  attemptPurpose: string | undefined;
  digest: string;
}

/**
 * Answers the named reads, so the real Stories and Storyteller functions run. It has no
 * insert, update or delete, and the only statement it executes is the clock read.
 */
function fakeDb(over: Partial<World> = {}) {
  const world: World = {
    canPlay: true,
    archived: false,
    attemptPurpose: 'opening',
    digest: '',
    ...over,
  };
  const body = 'Tell it well.';
  const rowsOf = (table: string): readonly unknown[] => {
    switch (table) {
      case 'storyteller_profile':
        return [
          {
            id: PROFILE,
            profileId: PROFILE,
            kind: 'builtin',
            builtinKey: 'novelist',
            isPublic: false,
            isArchived: world.archived,
            headRevisionId: REVISION,
            name: 'Novelist',
            description: '',
            body,
            bodySha256: createHash('sha256').update(body).digest('hex'),
            presentation: {},
            creativeDefaults: null,
          },
        ];
      case 'storyteller_profile_member':
        return [];
      case 'storyteller_profile_revision':
        return [{ id: REVISION, profileId: PROFILE, revision: 1 }];
      case 'storyteller_builtin_release':
        return [
          {
            profileId: PROFILE,
            revisionId: REVISION,
            manifestDigest: world.digest,
          },
        ];
      case 'story_member':
        return [
          {
            id: 'member-1',
            canAdmin: false,
            canRead: true,
            canPlay: world.canPlay,
          },
        ];
      case 'story_play_attempt':
        // The shared retry-target projection; a missing or foreign attempt has no row.
        return world.attemptPurpose
          ? [
              {
                admissionId: ID,
                purpose: world.attemptPurpose,
                compositionDigest: null,
                configurationRevision: 1,
                usageOperationId: null,
              },
            ]
          : [];
      case 'story_play_admission':
        return [{ executionMode: 'scripted' }];
      default:
        throw new Error(`unexpected read of ${table}`);
    }
  };
  const select = () => ({
    from: (table: Table) => {
      const rows = Promise.resolve(rowsOf(getTableName(table)));
      const chain: Promise<readonly unknown[]> = Object.assign(rows, {
        innerJoin: () => chain,
        where: () => chain,
        for: () => chain,
        limit: () => chain,
        orderBy: () => chain,
      });
      return chain;
    },
  });
  const tx = {
    select,
    execute: async (statement: SQL) => {
      const { sql, params } = new PgDialect().sqlToQuery(statement);
      assert.match(sql, /^select .*clock_timestamp\(\)/);
      const [ttl] = params as [number];
      return { rows: [{ expiresAtMs: String(NOW_MS + ttl * 1000) }] };
    },
  };
  return {
    ...tx,
    transaction: (run: (handle: unknown) => Promise<unknown>) => run(tx),
  } as unknown as Parameters<typeof quoteLaunch>[0];
}

const deps = async (
  over: Partial<LaunchQuoteDeps> = {},
): Promise<LaunchQuoteDeps> => ({
  authority: {
    scripted: POLICY,
  },
  storyRuntime: {
    deployment: 'development-poc',
    scriptedRuntimeConfigured: true,
  },
  keys: KEYS,
  release: (await bell()).release,
  ...over,
});

const CUSTOM = {
  kind: 'custom',
  premise: 'A bell \0 under the tide \u{1F30A}',
  executionMode: 'scripted',
};

function quoted(result: LaunchQuoteResult) {
  assert.equal(result.status, 'quoted');
  return result as Extract<LaunchQuoteResult, { status: 'quoted' }>;
}

const payloadOf = (token: string, commandKey: string, purpose: 'launch') => {
  const verified = verifyQuote(KEYS, token, {
    actorId: ACTOR.userId,
    commandKey,
    purpose,
  });
  assert.ok(verified.ok);
  return verified.payload;
};

test('each launch quote mints a new launch id for the same selection', async () => {
  const d = await deps();
  const first = quoted(await quoteLaunch(fakeDb(), d, ACTOR, CUSTOM));
  const second = quoted(await quoteLaunch(fakeDb(), d, ACTOR, CUSTOM));
  assert.notEqual(first.launchId, second.launchId);
  assert.notEqual(first.quoteToken, second.quoteToken);
  assert.deepEqual(first.effectiveSelection, second.effectiveSelection);
});

test('omitted values are pinned in the effective selection, which the token covers', async () => {
  const quote = quoted(
    await quoteLaunch(fakeDb(), await deps(), ACTOR, CUSTOM),
  );
  const effective = quote.effectiveSelection;
  assert.equal(effective.kind, 'custom');
  assert.ok(effective.kind === 'custom');
  assert.deepEqual(effective.profilePin, {
    profileId: PROFILE,
    revisionId: REVISION,
  });
  assert.equal(effective.creativeSettings.inventionPreset, 'open-world');
  assert.equal(effective.creativeSettings.inventionCeiling.history, 'broad');
  assert.deepEqual(effective.references, []);
  assert.equal(effective.inspect, false);
  // The launch command submits it back; it must parse to the same digest.
  const submitted = effectiveSelectionSchema.parse(
    JSON.parse(JSON.stringify(effective)),
  );
  const payload = payloadOf(quote.quoteToken, quote.launchId, 'launch');
  assert.equal(payload.selectionDigest, selectionDigest(submitted));
  assert.deepEqual(payload.phaseCaps, { initialization: '10', opening: '20' });
  assert.equal(quote.total, '30');
  assert.equal(payload.priceDigest, POLICY.opening.priceDigest);
  assert.equal(quote.expiresAt, '2030-01-01T00:10:00.000Z');
  assert.equal(payload.expiresAt, quote.expiresAt);
});

test('the selection digest changes with the premise, overrides and inspection', async () => {
  const quote = quoted(
    await quoteLaunch(fakeDb(), await deps(), ACTOR, CUSTOM),
  );
  const base = quote.effectiveSelection;
  assert.ok(base.kind === 'custom');
  const digests = [
    base,
    { ...base, premise: 'Another premise' },
    { ...base, inspect: true },
    {
      ...base,
      creativeSettings: {
        ...base.creativeSettings,
        overrides: { surpriseCharacter: { guidance: 'gentle' } },
      },
    },
  ].map(selectionDigest);
  assert.equal(new Set(digests).size, digests.length);
});

test('a prepared quote is free and pins the release defaults', async () => {
  const { release, pin } = await bell();
  const found = release.resolveExperience(pin);
  assert.ok(found.status === 'ok');
  const quote = quoted(
    await quoteLaunch(
      fakeDb({ digest: found.value.recommendedProfile.digest }),
      await deps({ release }),
      ACTOR,
      { kind: 'prepared', experiencePin: pin, executionMode: 'scripted' },
    ),
  );
  assert.ok(quote.effectiveSelection.kind === 'prepared');
  const { supportedCustomization } = quote.effectiveSelection;
  assert.deepEqual(supportedCustomization.profilePin, {
    profileId: PROFILE,
    revisionId: REVISION,
  });
  assert.deepEqual(
    supportedCustomization.creativeSettings.invention,
    found.value.recommendedInvention,
  );
  const payload = payloadOf(quote.quoteToken, quote.launchId, 'launch');
  assert.deepEqual(payload.phaseCaps, { initialization: '0', opening: '0' });
  assert.equal(payload.priceDigest, null);
  assert.equal(payload.route, null);
  assert.equal(quote.total, '0');
});

test('stale pins, a missing default and unsupported input are refused', async () => {
  const { release, pin } = await bell();
  const d = await deps({ release });
  const refusal = async (
    selection: unknown,
    over: Partial<World> = {},
    used = d,
  ) => {
    const result = await quoteLaunch(fakeDb(over), used, ACTOR, selection);
    assert.equal(result.status, 'refused');
    return (result as Extract<typeof result, { status: 'refused' }>).code;
  };
  const wrongDigest = { ...pin, digest: 'f'.repeat(64) };
  assert.equal(
    await refusal({
      kind: 'prepared',
      experiencePin: wrongDigest,
      executionMode: 'scripted',
    }),
    'selection_stale',
  );
  assert.equal(
    await refusal(
      { kind: 'prepared', experiencePin: pin, executionMode: 'scripted' },
      {},
      await deps({ release: await delistedRelease() }),
    ),
    'selection_stale',
  );
  // The recommended built-in release is not the published one.
  assert.equal(
    await refusal({
      kind: 'prepared',
      experiencePin: pin,
      executionMode: 'scripted',
    }),
    'selection_stale',
  );
  assert.equal(
    await refusal({ ...CUSTOM, templatePin: wrongDigest }),
    'selection_stale',
  );
  assert.equal(
    await refusal(
      { ...CUSTOM, profilePin: { profileId: PROFILE, revisionId: REVISION } },
      { archived: true },
    ),
    'selection_stale',
  );
  assert.equal(
    await refusal(CUSTOM, { archived: true }),
    'default_profile_unavailable',
  );
  assert.equal(
    await refusal({ ...CUSTOM, premise: 'a'.repeat(24_001) }),
    'premise_too_long',
  );
  const reference = (n: number) => ({
    collectionId: `${n}4444444-4444-4444-8444-444444444444`,
    edition: 0,
  });
  assert.equal(
    await refusal({ ...CUSTOM, references: [1, 2, 3, 4, 5].map(reference) }),
    'too_many_references',
  );
  for (const selection of [
    { ...CUSTOM, premise: '  ' },
    { ...CUSTOM, premise: '\ud800' },
    { ...CUSTOM, openingPolicy: 'hold' },
    {
      kind: 'prepared',
      experiencePin: pin,
      executionMode: 'scripted',
      supportedCustomization: { locks: [] },
    },
  ]) {
    assert.equal(await refusal(selection), 'invalid_selection');
  }
});

test('a quote lifetime above ten minutes is refused', async () => {
  assert.equal(quoteTtlSecondsSchema.parse(undefined), 600);
  assert.equal(quoteTtlSecondsSchema.safeParse(601).success, false);
  await assert.rejects(
    quoteLaunch(fakeDb(), await deps({ ttlSeconds: 601 }), ACTOR, CUSTOM),
  );
});

test('a command quote carries the one cap of its purpose', async () => {
  const requests = [
    {
      purpose: 'decision',
      tuple: { expectedPublicationId: ID, optionOrdinal: 0 },
      caps: { continuation: '30' },
    },
    {
      purpose: 'opening-start',
      tuple: { expectedFoundationId: ID },
      caps: { opening: '20' },
    },
    {
      purpose: 'retry',
      tuple: { expectedAttemptId: ID },
      caps: { initialization: '10' },
    },
  ] as const;
  for (const { purpose, tuple, caps } of requests) {
    const result = await quoteCommand(
      fakeDb({ attemptPurpose: 'initialization' }),
      await deps({ ttlSeconds: 60 }),
      ACTOR,
      STORY,
      { purpose, commandKey: 'op-1', tuple },
    );
    assert.ok(result.status === 'quoted');
    assert.deepEqual(result.phaseCaps, caps);
    assert.equal(result.expiresAt, '2030-01-01T00:01:00.000Z');
    assert.ok(
      verifyQuote(KEYS, result.quoteToken, {
        actorId: ACTOR.userId,
        commandKey: 'op-1',
        purpose,
      }).ok,
    );
  }
});

test('a command quote needs play authority and a known attempt', async () => {
  const request = {
    purpose: 'retry',
    commandKey: 'op-1',
    tuple: { expectedAttemptId: ID },
  };
  const run = async (over: Partial<World>) =>
    quoteCommand(fakeDb(over), await deps(), ACTOR, STORY, request);
  assert.deepEqual(await run({ canPlay: false }), {
    status: 'refused',
    code: 'not_available',
  });
  assert.deepEqual(await run({ attemptPurpose: undefined }), {
    status: 'refused',
    code: 'retry_not_eligible',
  });
});
