import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composeStoryPlayAuthority,
  effectiveLiveCaps,
  liveAuthorizationDigest,
  readLocalLiveAuthority,
  storyLiveAuthorizationSchema,
} from '../../src/execution/index.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
  type WriterRouteConfiguration,
} from '../../src/writing/route-policy.js';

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
const POLICY = writerAdmissionPolicy(LIVE_ROUTE);
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const LANE = '33333333-3333-4333-8333-333333333333';
const PERMISSION = '44444444-4444-4444-8444-444444444444';

const sponsorship = {
  actorId: 'user-1',
  accountId: ACCOUNT,
  laneId: LANE,
  routeId: LIVE_ROUTE.routeId,
  routeVersion: LIVE_ROUTE.routeVersion,
  priceDigest: POLICY.opening.priceDigest,
  expiresAt: '2031-01-01T00:00:00.000Z',
};

const spendingPermission = {
  permissionId: PERMISSION,
  missionKind: 'begin' as const,
  selectionDigest: 'a'.repeat(64),
  expiresAt: '2032-01-01T00:00:00.000Z',
  phaseMaxima: {
    initialization: { capMicrousd: '300000', maxPhysicalDispatches: 16 },
    opening: { capMicrousd: '250000', maxPhysicalDispatches: 16 },
  },
};

const authorization = storyLiveAuthorizationSchema.parse({
  sponsorship,
  spendingPermission,
});

const liveEnv = {
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  MODELS_TRANSPORT: 'live',
  WRITER_ROUTE: JSON.stringify(LIVE_ROUTE),
  STORY_LIVE_AUTHORIZATION: JSON.stringify(authorization),
};

test('live authorization digest covers sponsorship and permission together', () => {
  const first = liveAuthorizationDigest(authorization);
  const second = liveAuthorizationDigest({
    sponsorship,
    spendingPermission: { ...spendingPermission },
  });
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.notEqual(
    liveAuthorizationDigest({ sponsorship }),
    liveAuthorizationDigest(authorization),
  );
});

test('short-lived permission is valid while sponsorship expires later', () => {
  const shortPermission = storyLiveAuthorizationSchema.parse({
    sponsorship: { ...sponsorship, expiresAt: '2099-01-01T00:00:00.000Z' },
    spendingPermission: {
      ...spendingPermission,
      expiresAt: '2030-06-01T12:00:00.000Z',
    },
  });
  const env = {
    ...liveEnv,
    STORY_LIVE_AUTHORIZATION: JSON.stringify(shortPermission),
  };
  assert.ok(readLocalLiveAuthority(env, POLICY));
});

test('readLocalLiveAuthority loads sponsorship without spending permission', () => {
  const sponsorshipOnly = storyLiveAuthorizationSchema.parse({ sponsorship });
  const env = {
    ...liveEnv,
    STORY_LIVE_AUTHORIZATION: JSON.stringify(sponsorshipOnly),
  };
  const loaded = readLocalLiveAuthority(env, POLICY);
  assert.ok(loaded);
  assert.equal(loaded.authority.permissionDigest, undefined);
  assert.equal(loaded.authority.purposeAllowed('opening'), false);
});

test('readLocalLiveAuthority loads only under live development configuration', () => {
  const loaded = readLocalLiveAuthority(liveEnv, POLICY);
  assert.ok(loaded);
  assert.equal(
    loaded.authority.permissionDigest,
    liveAuthorizationDigest(authorization),
  );
  assert.equal(readLocalLiveAuthority({}, POLICY), undefined);
  for (const over of [
    { MODELS_TRANSPORT: 'scripted' },
    { OFFSCREEN_DEPLOYMENT: 'production' },
    { STORY_SYNTHETIC_FUNDING: 'enabled' },
  ]) {
    assert.throws(
      () => readLocalLiveAuthority({ ...liveEnv, ...over }, POLICY),
      /Invalid live authorization/,
    );
  }
});

test('funding answers only for the designated actor and account', async () => {
  const { funding } = readLocalLiveAuthority(liveEnv, POLICY)!;
  const sponsored = await funding!(null as never, {
    accountId: ACCOUNT,
    actorId: 'user-1',
    storyId: 'story',
  });
  assert.deepEqual(sponsored, {
    fundingMode: 'sponsored',
    validUntil: authorization.sponsorship.expiresAt,
  });
  assert.equal(
    await funding!(null as never, {
      accountId: ACCOUNT,
      actorId: 'other',
      storyId: 'story',
    }),
    undefined,
  );
});

test('effective live caps narrow route limits to permission phase maxima', () => {
  const { authority } = readLocalLiveAuthority(liveEnv, POLICY)!;
  const narrowed = effectiveLiveCaps(authority, POLICY, 'opening');
  assert.equal(narrowed.capMicrousd, '250000');
  assert.equal(narrowed.maxPhysicalDispatches, 16);
  const tight = {
    ...authorization,
    spendingPermission: {
      ...spendingPermission,
      phaseMaxima: {
        initialization: spendingPermission.phaseMaxima.initialization,
        opening: { capMicrousd: '100000', maxPhysicalDispatches: 2 },
      },
    },
  };
  const tightEnv = {
    ...liveEnv,
    STORY_LIVE_AUTHORIZATION: JSON.stringify(tight),
  };
  const tightAuthority = readLocalLiveAuthority(tightEnv, POLICY)!.authority;
  assert.deepEqual(effectiveLiveCaps(tightAuthority, POLICY, 'opening'), {
    capMicrousd: '100000',
    maxPhysicalDispatches: 2,
  });
});

test('composeStoryPlayAuthority rejects synthetic and live together', () => {
  assert.throws(
    () =>
      composeStoryPlayAuthority(
        {
          ...liveEnv,
          STORY_SYNTHETIC_FUNDING: 'enabled',
          STORY_SYNTHETIC_FUNDING_ACCOUNTS: ACCOUNT,
        },
        POLICY,
      ),
    /STORY_SYNTHETIC_FUNDING, STORY_LIVE_AUTHORIZATION/,
  );
});
