import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createRedisClient,
  createSubscriber,
  readRedisConfig,
  type RedisClient,
} from '../../src/index.js';
import { must } from '../fixtures/must.js';

// Proves the isolation of the story channel users on a real Redis. NOT run by `test` or CI; skipped
// without CACHE_TEST_ADMIN_URL, the administrator of a disposable loopback Redis. It creates its
// own users with generated passwords, deletes them afterwards and never prints a URL.

const adminUrl = process.env.CACHE_TEST_ADMIN_URL;
const skip = adminUrl === undefined && 'CACHE_TEST_ADMIN_URL is not set';

const story = randomUUID();
const hint = `story:${story}:hint`;
const dev = `story:${story}:dev`;
const suffix = randomBytes(4).toString('hex');

// Channel and command rules per user; `ping` is the clients' own health check.
const USERS = [
  'previewPublisher',
  'previewSubscriber',
  'hintPublisher',
  'cache',
] as const;
type User = (typeof USERS)[number];
const RULES: Record<User, readonly string[]> = {
  previewPublisher: ['&story:*:dev', '+publish', '+ping'],
  previewSubscriber: [
    '&story:*:hint',
    '&story:*:dev',
    '+subscribe',
    '+unsubscribe',
    '+ping',
  ],
  hintPublisher: ['&story:*:hint', '+publish', '+ping'],
  cache: ['~cache:*', '+get', '+set', '+del', '+ping'],
};

const urls: Partial<Record<User, string>> = {};
const opened: { destroy?: () => void; close?: () => void }[] = [];
let admin: RedisClient;

const until = async (done: () => boolean): Promise<void> => {
  const deadline = Date.now() + 8_000;
  while (!done()) {
    assert.ok(Date.now() < deadline, 'timed out');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
};

async function client(user: User): Promise<RedisClient> {
  const redis = createRedisClient(must(urls[user]), () => undefined);
  opened.push(redis);
  await redis.connect();
  return redis;
}

async function subscriber(user: User) {
  let ready = false;
  const redis = createRedisClient(must(urls[user]), () => undefined);
  const duplicate = redis.duplicate.bind(redis);
  redis.duplicate = (options) => {
    const connection = duplicate(options);
    connection.on('ready', () => {
      ready = true;
    });
    return connection;
  };
  const created = createSubscriber(redis, () => undefined);
  opened.push(created);
  await created.connect();
  await until(() => ready);
  return created;
}

const denied = (operation: Promise<unknown>) =>
  assert.rejects(operation, /NOPERM/);

before(async () => {
  if (adminUrl === undefined) {
    return;
  }
  const target = new URL(adminUrl);
  assert.equal(target.hostname, '127.0.0.1', 'loopback only');
  admin = createRedisClient(adminUrl, () => undefined);
  await admin.connect();
  for (const user of USERS) {
    const name = `${user}-${suffix}`;
    const password = randomBytes(24).toString('hex');
    await admin.sendCommand([
      'ACL',
      'SETUSER',
      name,
      'reset',
      'on',
      `>${password}`,
      ...RULES[user],
    ]);
    const url = `redis://${name}:${password}@${target.host}`;
    urls[user] = must(readRedisConfig({ REDIS_URL: url })).url;
  }
});

after(async () => {
  if (adminUrl === undefined) {
    return;
  }
  for (const entry of opened) {
    (entry.close ?? entry.destroy)?.call(entry);
  }
  await admin.sendCommand([
    'ACL',
    'DELUSER',
    ...Object.keys(RULES).map((user) => `${user}-${suffix}`),
  ]);
  admin.destroy();
});

test('each publisher reaches only its own channel kind', { skip }, async () => {
  const preview = await client('previewPublisher');
  const hints = await client('hintPublisher');
  const cache = await client('cache');
  await preview.publish(dev, 'x');
  await hints.publish(hint, '1');
  await denied(preview.publish(hint, '1'));
  await denied(hints.publish(dev, 'x'));
  await denied(cache.publish(hint, '1'));
  await denied(cache.publish(dev, 'x'));
  for (const publisher of [preview, hints]) {
    await denied(publisher.publish('other:channel', 'x'));
    await denied(publisher.get('cache:k'));
    await denied(publisher.set('cache:k', 'x'));
  }
  assert.equal(await cache.get('cache:absent'), null);
});

test('only the preview subscriber can subscribe', { skip }, async () => {
  for (const user of ['previewPublisher', 'hintPublisher', 'cache'] as const) {
    const refused = await subscriber(user);
    await denied(refused.subscribe(dev, () => undefined));
    await denied(refused.subscribe(hint, () => undefined));
  }
  const allowed = await subscriber('previewSubscriber');
  await denied(allowed.subscribe('other:channel', () => undefined));
  const raw = await client('previewSubscriber');
  await denied(raw.publish(dev, 'x'));
  await denied(raw.publish(hint, '1'));
  await denied(raw.get('cache:k'));
  const patterns = raw.duplicate();
  opened.push(patterns);
  patterns.on('error', () => undefined);
  await patterns.connect();
  await denied(patterns.pSubscribe('story:*', () => undefined));
});

test(
  'allowed subscriptions deliver and survive a reconnect, also after a refusal',
  { skip, timeout: 20_000 },
  async () => {
    const name = `previewSubscriber-${suffix}`;
    const listening = await subscriber('previewSubscriber');
    const seen: { hint: (string | null)[]; dev: (string | null)[] } = {
      hint: [],
      dev: [],
    };
    await listening.subscribe(hint, (message) => seen.hint.push(message));
    await listening.subscribe(dev, (message) => seen.dev.push(message));
    await denied(listening.subscribe('other:channel', () => undefined));
    const preview = await client('previewPublisher');
    const hints = await client('hintPublisher');
    await hints.publish(hint, '1');
    await preview.publish(dev, 'a');
    await until(() => seen.hint.length === 1 && seen.dev.length === 1);

    await admin.sendCommand(['CLIENT', 'KILL', 'USER', name]);
    // `null` is the reconnect notice, given after the server has the subscriptions again.
    await until(() => seen.hint.includes(null) && seen.dev.includes(null));
    await until(() => hints.isReady && preview.isReady);
    await hints.publish(hint, '2');
    await preview.publish(dev, 'b');
    await until(() => seen.hint.includes('2') && seen.dev.includes('b'));
  },
);
