import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createRedisClient,
  createSubscriber,
  readRedisConfig,
  type RedisClient,
  type RedisSubscriber,
} from '../../src/index.js';
import { must } from '../fixtures/must.js';

// The client and subscriber statements against a real Redis, confirming what the unit tests show
// against the loopback stub. NOT run by `test` or CI. Requires CACHE_TEST_ADMIN_URL, the
// administrator of a disposable loopback Redis. The suite creates its own ACL user with a generated
// password, deletes it afterwards, touches only its own keys and channels and never prints a URL.

const adminUrl = process.env.CACHE_TEST_ADMIN_URL;
assert.ok(
  adminUrl,
  'CACHE_TEST_ADMIN_URL is required for the integration suite',
);
const target = new URL(adminUrl);
assert.ok(
  target.hostname === '127.0.0.1' || target.hostname === '[::1]',
  'integration suite connects to loopback only',
);

const suffix = randomBytes(4).toString('hex');
const user = `cache-test-${suffix}`;
const keys = `cache-test:${suffix}:`;
const channels = `cache-test:${suffix}:`;
let url: string;
let admin: RedisClient;
const opened: { destroy?: () => void; close?: () => void }[] = [];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(done: () => boolean, ms = 5000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!done()) {
    assert.ok(Date.now() < deadline, 'timed out');
    await sleep(20);
  }
}

async function client(): Promise<RedisClient> {
  const created = createRedisClient(url, () => undefined);
  opened.push(created);
  await created.connect();
  return created;
}

async function subscriber(): Promise<RedisSubscriber> {
  const created = createSubscriber(
    createRedisClient(url, () => undefined),
    () => undefined,
  );
  opened.push(created);
  await created.connect();
  return created;
}

before(async () => {
  admin = createRedisClient(adminUrl, () => undefined);
  await admin.connect();
  const password = randomBytes(24).toString('hex');
  await admin.sendCommand([
    'ACL',
    'SETUSER',
    user,
    'reset',
    'on',
    `>${password}`,
    `~${keys}*`,
    `&${channels}*`,
    '+get',
    '+set',
    '+ping',
    '+publish',
    '+subscribe',
    '+unsubscribe',
    '+client|setinfo',
  ]);
  const port = target.port === '' ? '' : `:${target.port}`;
  url = must(
    readRedisConfig({
      REDIS_URL: `redis://${user}:${password}@${target.hostname}${port}`,
    }),
  ).url;
});

after(async () => {
  for (const entry of opened) {
    (entry.close ?? entry.destroy)?.call(entry);
  }
  await admin.sendCommand(['CLIENT', 'UNPAUSE']);
  await admin.sendCommand(['ACL', 'DELUSER', user]);
  admin.destroy();
});

test('CA-2 a configured user connects and runs commands', async () => {
  const redis = await client();
  await redis.set(`${keys}a`, 'one', { expiration: { type: 'EX', value: 30 } });
  assert.equal(await redis.get(`${keys}a`), 'one');
});

test('CA-7 a sent command without a reply within the deadline rejects, and the client keeps serving', async () => {
  const redis = await client();
  await redis.set(`${keys}b`, 'own', { expiration: { type: 'EX', value: 30 } });
  await admin.sendCommand(['CLIENT', 'PAUSE', '400', 'ALL']);
  const started = Date.now();
  await assert.rejects(redis.get(`${keys}b`), /timed out/);
  assert.ok(Date.now() - started < 400, 'rejected before the server answered');
  await sleep(450);
  assert.equal(await redis.get(`${keys}b`), 'own');
});

test('CA-8 a killed connection reconnects by itself', async () => {
  const redis = await client();
  let reconnected = 0;
  redis.on('ready', () => (reconnected += 1));
  await admin.sendCommand(['CLIENT', 'KILL', 'USER', user]);
  await until(() => reconnected === 1);
  assert.equal(await redis.ping(), 'PONG');
});

test('CA-11 CA-12 a permitted channel delivers, and a refused one rejects with the server error', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | null)[] = [];
  await listening.subscribe(`${channels}a`, (message) => seen.push(message));
  await assert.rejects(
    listening.subscribe('other-channel', () => undefined),
    /NOPERM/,
  );
  await publisher.publish(`${channels}a`, 'é one');
  await until(() => seen.length === 1);
  assert.deepEqual(seen, ['é one']);
});

test('CA-13 after a killed connection the subscription returns, then the listener gets null', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | null)[] = [];
  await listening.subscribe(`${channels}b`, (message) => seen.push(message));
  await admin.sendCommand(['CLIENT', 'KILL', 'USER', user]);
  await until(() => seen.includes(null));
  await until(() => publisher.isReady);
  assert.equal(await publisher.publish(`${channels}b`, 'after'), 1);
  await until(() => seen.includes('after'));
  assert.equal(seen.filter((message) => message === null).length, 1);
});
