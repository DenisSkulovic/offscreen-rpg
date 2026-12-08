import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  composeStoryPlayAuthority,
  effectiveLiveCaps,
  readLocalLiveAuthority,
  spendingPermissionDigest,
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

const authorization = storyLiveAuthorizationSchema.parse({
  sponsorship: {
    actorId: 'user-1',
    accountId: ACCOUNT,
    laneId: LANE,
    routeId: LIVE_ROUTE.routeId,
    routeVersion: LIVE_ROUTE.routeVersion,
    priceDigest: POLICY.opening.priceDigest,
    expiresAt: '2031-01-01T00:00:00.000Z',
  },
  spendingPermission: {
    permissionId: PERMISSION,
    missionKind: 'begin',
    selectionDigest: 'a'.repeat(64),
    expiresAt: '2032-01-01T00:00:00.000Z',
    phaseMaxima: {
      initialization: { capMicrousd: '300000', maxPhysicalDispatches: 16 },
      opening: { capMicrousd: '250000', maxPhysicalDispatches: 16 },
      continuation: { capMicrousd: '200000', maxPhysicalDispatches: 16 },
    },
  },
});

const liveEnv = {
  OFFSCREEN_DEPLOYMENT: 'development-poc',
  MODELS_TRANSPORT: 'live',
  WRITER_ROUTE: JSON.stringify(LIVE_ROUTE),
  STORY_LIVE_AUTHORIZATION: JSON.stringify(authorization),
};

test('spending permission digest is stable over the full permission record', () => {
  const first = spendingPermissionDigest(authorization.spendingPermission);
  const second = spendingPermissionDigest({
    ...authorization.spendingPermission,
    phaseMaxima: { ...authorization.spendingPermission.phaseMaxima },
  });
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test('readLocalLiveAuthority loads only under live development configuration', () => {
  const loaded = readLocalLiveAuthority(liveEnv, POLICY);
  assert.ok(loaded);
  assert.equal(
    loaded.authority.permissionDigest,
    spendingPermissionDigest(authorization.spendingPermission),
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
  assert.throws(
    () =>
      readLocalLiveAuthority(
        {
          OFFSCREEN_DEPLOYMENT: 'development-poc',
          MODELS_TRANSPORT: 'scripted',
          STORY_LIVE_AUTHORIZATION: liveEnv.STORY_LIVE_AUTHORIZATION,
        },
        POLICY,
      ),
    /Invalid live authorization/,
  );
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
      ...authorization.spendingPermission,
      phaseMaxima: {
        ...authorization.spendingPermission.phaseMaxima,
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