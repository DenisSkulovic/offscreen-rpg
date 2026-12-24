import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import {
  createRedisClient,
  createSubscriber,
  readRedisConfig,
  type RedisClient,
  type RedisSubscriber,
} from '../../src/index.js';
import { must } from '../fixtures/must.js';

// The client and subscriber statements that depend on what Redis and the SDK do on a connection.
// Requires CACHE_TEST_ADMIN_URL, the administrator of a disposable loopback Redis. The suite creates
// its own ACL user with a generated password, deletes it afterwards, touches only its own keys and
// channels and never prints a URL.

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

async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 5000;
  while (!(await done())) {
    assert.ok(Date.now() < deadline, 'timed out');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Holds back the server's answers to writes. */
const pauseWrites = () =>
  admin.sendCommand(['CLIENT', 'PAUSE', '5000', 'WRITE']);
const unpause = () => admin.sendCommand(['CLIENT', 'UNPAUSE']);
/** Drops every connection of the suite's user. */
const dropConnections = () =>
  admin.sendCommand(['CLIENT', 'KILL', 'USER', user]);
/** Whether the server has read an INCR of the suite's user. */
const incrementReceived = async () =>
  (await admin.clientList()).some(
    (connection) => connection.user === user && connection.cmd === 'incr',
  );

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

beforeAll(async () => {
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
    // A pattern subscription needs a rule that is literally its pattern.
    `&${channels}*:hint`,
    '+get',
    '+set',
    '+incr',
    '+ping',
    '+publish',
    '+subscribe',
    '+unsubscribe',
    '+psubscribe',
    '+punsubscribe',
    '+client|setinfo',
  ]);
  const port = target.port === '' ? '' : `:${target.port}`;
  url = must(
    readRedisConfig({
      REDIS_URL: `redis://${user}:${password}@${target.hostname}${port}`,
    }),
  ).url;
});

afterAll(async () => {
  for (const entry of opened) {
    (entry.close ?? entry.destroy)?.call(entry);
  }
  await unpause();
  await admin.sendCommand(['ACL', 'DELUSER', user]);
  await admin.del(['late', 'dropped', 'queue'].map((name) => keys + name));
  admin.destroy();
});

test('CA-2 a configured user connects and runs commands', async () => {
  const redis = await client();
  await redis.set(`${keys}a`, 'one', { expiration: { type: 'EX', value: 30 } });
  assert.equal(await redis.get(`${keys}a`), 'one');
});

test('CA-6 a command while not connected is rejected at once and never sent', async () => {
  const redis = createRedisClient(url, () => undefined);
  opened.push({
    destroy: () => {
      if (redis.isOpen) {
        redis.destroy();
      }
    },
  });
  const key = `${keys}offline`;
  await assert.rejects(redis.incr(key), /closed/);
  await redis.connect();

  const reconnecting = new Promise<void>((resolve, reject) => {
    redis.once('reconnecting', () => {
      assert.rejects(redis.incr(key), /offline/).then(resolve, reject);
    });
  });
  const ready = new Promise((resolve) => redis.once('ready', resolve));
  await dropConnections();
  await reconnecting;
  await ready;
  assert.equal(await redis.get(key), null);

  redis.destroy();
  await assert.rejects(redis.incr(key), /closed/);
  assert.equal(await admin.get(key), null);
});

test('CA-7 a sent command without a reply within the deadline rejects, and its late reply reaches no one', async () => {
  const redis = await client();
  await redis.set(`${keys}own`, 'own', {
    expiration: { type: 'EX', value: 30 },
  });
  await pauseWrites();
  try {
    await assert.rejects(redis.incr(`${keys}late`), /timed out/);
  } finally {
    await unpause();
  }
  assert.equal(await redis.get(`${keys}own`), 'own');
  assert.equal(await redis.get(`${keys}late`), '1', 'the late command ran');
});

test('CA-8 a dropped connection rejects its waiting command, does not send it again and reconnects', async () => {
  const redis = await client();
  const ready = new Promise((resolve) => redis.once('ready', resolve));
  await pauseWrites();
  try {
    const refused = assert.rejects(redis.incr(`${keys}dropped`));
    await until(incrementReceived);
    await dropConnections();
    await refused;
    await ready;
  } finally {
    await unpause();
  }
  assert.equal(await redis.incr(`${keys}dropped`), 1);
});

test('CA-20 a full queue rejects a further command at once', async () => {
  const redis = await client();
  await pauseWrites();
  try {
    const refusals = await Promise.all(
      Array.from({ length: 300 }, () =>
        redis.incr(`${keys}queue`).then(
          () => 'answered',
          (error: unknown) => String(error),
        ),
      ),
    );
    const full = refusals.map((refusal) => refusal.includes('queue is full'));
    assert.equal(full.indexOf(true), 256);
    assert.equal(full.filter(Boolean).length, 300 - 256);
  } finally {
    await unpause();
  }
});

test('CA-11 a subscription receives each message as published', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | null)[] = [];
  await listening.subscribe(`${channels}a`, (message) => seen.push(message));
  assert.equal(await publisher.publish(`${channels}a`, 'é one'), 1);
  await until(() => seen.length === 1);
  assert.deepEqual(seen, ['é one']);
});

test('CA-12 a subscription the server refuses rejects with its error', async () => {
  const listening = await subscriber();
  await assert.rejects(
    listening.subscribe('other-channel', () => undefined),
    /NOPERM/,
  );
});

test('CA-13 after a dropped connection the subscription returns, then the listener gets null once', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | null)[] = [];
  await listening.subscribe(`${channels}b`, (message) => seen.push(message));
  await dropConnections();
  await until(() => seen.includes(null));
  await until(() => publisher.isReady);
  assert.equal(await publisher.publish(`${channels}b`, 'after'), 1);
  await until(() => seen.includes('after'));
  assert.equal(seen.filter((message) => message === null).length, 1);
});

test('CA-14 releasing one listener leaves the others of its channel subscribed', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const channel = `${channels}shared`;
  const released: (string | null)[] = [];
  const kept: (string | null)[] = [];
  const release = await listening.subscribe(channel, (m) => released.push(m));
  await listening.subscribe(channel, (m) => kept.push(m));
  await release();
  await publisher.publish(channel, 'after release');
  await until(() => kept.length === 1);
  await dropConnections();
  await until(() => kept.includes(null));
  assert.deepEqual(kept, ['after release', null]);
  assert.deepEqual(released, []);
});

test('CA-24 a pattern delivers matching channels with their name, returns after a drop, and is released alone', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const pattern = `${channels}*:hint`;
  const released: (string | null)[] = [];
  const kept: [string | null, string | null][] = [];
  const release = await listening.subscribePattern(pattern, (m) =>
    released.push(m),
  );
  await listening.subscribePattern(pattern, (m, c) => kept.push([m, c]));
  await publisher.publish(`${channels}a:other`, 'no match');
  await publisher.publish(`${channels}a:hint`, '1');
  await until(() => kept.length === 1);
  await release();
  await dropConnections();
  await until(() => kept.length === 2);
  await until(() => publisher.isReady);
  assert.equal(await publisher.publish(`${channels}b:hint`, '2'), 1);
  await until(() => kept.length === 3);
  assert.deepEqual(kept, [
    ['1', `${channels}a:hint`],
    [null, null],
    ['2', `${channels}b:hint`],
  ]);
  assert.deepEqual(released, ['1']);
});
