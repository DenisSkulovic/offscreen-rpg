// The counts that API processes share through a real Redis, with a Redis user of the case's own.
// Requires CACHE_TEST_ADMIN_URL, the administrator of a disposable Redis.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, onTestFinished, test } from 'vitest';
import { createRedisClient, type RedisClient } from '@offscreen/cache';
import { ProcessRedisClient } from '../../src/host/redis.client.js';
import { RATE_LIMITS } from '../../src/http/limits/rate-limit.rules.js';
import {
  COOKIE,
  ORIGIN,
  SIGNED_IN,
  withApp,
  type Lookup,
} from '../fixtures/api-app.js';
import { bodyOf } from '../fixtures/in-memory.js';
import { capturedLog } from '../fixtures/observation-log.js';

const adminUrl = process.env.CACHE_TEST_ADMIN_URL;
assert.ok(adminUrl, 'CACHE_TEST_ADMIN_URL is required');

let admin: RedisClient;
beforeAll(async () => {
  admin = createRedisClient(adminUrl, () => undefined);
  await admin.connect();
});
afterAll(() => {
  admin.destroy();
});

/** A Redis user that may only count, and the address it connects with. */
async function countingUser() {
  const user = `api-test-${randomUUID()}`;
  const password = randomUUID();
  await admin.sendCommand([
    'ACL',
    'SETUSER',
    user,
    'reset',
    'on',
    `>${password}`,
    '~rate:*',
    ...[
      'multi',
      'exec',
      'incr',
      'pexpire',
      'pttl',
      'ping',
      'client|setinfo',
    ].map((command) => `+${command}`),
  ]);
  const remove = () => admin.sendCommand(['ACL', 'DELUSER', user]);
  onTestFinished(async () => {
    await remove();
  });
  const url = new URL(adminUrl ?? '');
  url.username = user;
  url.password = password;
  return { url: url.href, remove };
}

/** The process's own client, connected; the app it is given to closes it. */
async function connected(url: string): Promise<RedisClient> {
  const redis = new ProcessRedisClient().open(url, capturedLog().logger);
  assert.ok(redis);
  if (!redis.isReady) {
    await new Promise((resolve) => redis.once('ready', resolve));
  }
  return redis;
}

type StartStory = () => Promise<Response>;

/** One account signed in at two API processes, each with a connection of its own. */
async function withTwoApis(
  url: string,
  run: (first: StartStory, second: StartStory) => Promise<void>,
) {
  // An account and an IPv6 network no other run has counted.
  const id = randomUUID();
  const address = `2001:db8:${id.slice(0, 4)}:${id.slice(4, 8)}::1`;
  const lookup: Lookup = () =>
    Promise.resolve({ user: { ...SIGNED_IN.user, id }, session: { id } });
  const api = async (use: (start: StartStory) => Promise<void>) =>
    withApp(
      { lookup, story: {}, trustedProxyHops: 1, redis: await connected(url) },
      ({ fetch, url: base }) =>
        use(() =>
          fetch(`${base}/api/stories`, {
            method: 'POST',
            headers: {
              cookie: COOKIE,
              origin: ORIGIN,
              'content-type': 'application/json',
              'x-forwarded-for': address,
            },
            body: '{}',
          }),
        ),
    );
  await api((first) => api((second) => run(first, second)));
}

const LIMIT = RATE_LIMITS.storyWorkPerAccount;

/** Asks as often as the limit allows; none is refused for its rate. */
async function useUp(start: StartStory) {
  for (let sent = 1; sent <= LIMIT; sent += 1) {
    const response = await start();
    await response.arrayBuffer();
    assert.notEqual(response.status, 429, `request ${String(sent)}`);
  }
}

test('API-29 a limit used up at one API process holds at another for the rest of its window', async () => {
  const { url } = await countingUser();
  await withTwoApis(url, async (first, second) => {
    await useUp(first);
    const refused = await second();
    assert.equal(refused.status, 429);
    assert.equal((await bodyOf(refused)).code, 'rate_limited');
    // The window has just begun. A count that never expired would answer the least wait, 1 s.
    const wait = Number(refused.headers.get('retry-after'));
    const window = RATE_LIMITS.windowMs / 1000;
    assert.ok(wait > window / 2 && wait <= window, String(wait));
  });
});

test('API-29 when Redis turns a process away, that process enforces the limit alone', async () => {
  const { url, remove } = await countingUser();
  await withTwoApis(url, async (first, second) => {
    await useUp(first);
    // Redis ends the connections of a user that is gone and refuses new ones.
    await remove();
    await useUp(second);
    assert.equal((await second()).status, 429);
  });
});
