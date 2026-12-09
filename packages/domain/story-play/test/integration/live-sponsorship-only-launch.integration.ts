// Sponsorship-only local live authority must refuse generated begin before any story or Usage row.
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only); serial.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { quoteLaunch } from '../../src/commands/quotes.js';
import {
  composeStoryPlayAuthority,
  storyLiveAuthorizationSchema,
} from '../../src/execution/index.js';
import {
  LIVE_OPENROUTER_CHAT_ENDPOINT,
  writerAdmissionPolicy,
} from '../../src/writing/route-policy.js';
import {
  createHarness,
  KEYS,
  ROUTE,
  type Harness,
} from './launch-admission.harness.js';

const LIVE_ROUTE = {
  ...ROUTE,
  transport: 'live' as const,
  endpoint: LIVE_OPENROUTER_CHAT_ENDPOINT,
  maxInputTokensPerStep: 128_000,
};
const LIVE_POLICY = writerAdmissionPolicy(LIVE_ROUTE);

let h: Harness;

before(async () => {
  h = await createHarness();
});
after(async () => {
  await h?.close();
});

test('sponsorship-only live generated begin refuses before persisting custody rows', async () => {
  const who = await h.player();
  const [lane] = await h.rows<{ id: string }>(
    'select id from usage_lane limit 1',
  );
  const sponsorship = storyLiveAuthorizationSchema.parse({
    sponsorship: {
      actorId: who.actor.userId,
      accountId: who.accountId,
      laneId: lane!.id,
      routeId: LIVE_POLICY.initialization.routeId,
      routeVersion: LIVE_POLICY.initialization.routeVersion,
      priceDigest: LIVE_POLICY.initialization.priceDigest,
      expiresAt: '2031-01-01T00:00:00.000Z',
    },
  });
  const { funding, liveAuthority } = composeStoryPlayAuthority(
    {
      OFFSCREEN_DEPLOYMENT: 'development-poc',
      MODELS_TRANSPORT: 'live',
      WRITER_ROUTE: JSON.stringify(LIVE_ROUTE),
      STORY_LIVE_AUTHORIZATION: JSON.stringify(sponsorship),
    },
    LIVE_POLICY,
  );
  assert.ok(liveAuthority);

  const snap = async () => {
    const counts = await h.counts();
    return {
      story: counts.story,
      story_play_command: counts.story_play_command,
      usage_operation: counts.usage_operation,
    };
  };
  const before = await snap();

  const quoted = await quoteLaunch(
    h.db,
    {
      policy: LIVE_POLICY,
      keys: KEYS,
      release: h.release,
      ttlSeconds: 600,
    },
    who.actor,
    {
      kind: 'custom',
      premise: 'A bell under the tide.',
      profilePin: who.pin,
    },
  );
  assert.equal(quoted.status, 'quoted');
  const q = {
    launchId: quoted.launchId,
    selection: quoted.effectiveSelection,
    quoteToken: quoted.quoteToken,
    expiresAt: quoted.expiresAt,
  };

  const result = await h.launch(
    who,
    q,
    { policy: LIVE_POLICY, funding, liveAuthority },
    { openingPolicy: 'continue' },
  );
  assert.deepEqual(result, {
    status: 'refused',
    code: 'live_permission_mismatch',
  });
  assert.deepEqual(await snap(), before);
});
