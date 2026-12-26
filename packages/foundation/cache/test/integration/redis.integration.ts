import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, expect, test } from 'vitest';

import { createRedisClient } from '../../src/command.module.js';
import type { RedisClient } from '../../src/command.client.js';
import { findRedisConfig } from '../../src/redis-config.rules.js';
import { createSubscriber } from '../../src/subscriber.module.js';
import type { RedisSubscriber } from '../../src/subscriber.types.js';
import { must } from '../fixtures/must.js';

// The client and subscriber statements that depend on what Redis and the SDK do on a connection.
// Requires CACHE_TEST_ADMIN_URL, the administrator of a disposable loopback Redis. The suite creates
// its own ACL user with a generated password, deletes it afterwards, touches only its own keys and
// channels and never prints a URL.

const adminUrl = process.env.CACHE_TEST_ADMIN_URL;
if (adminUrl === undefined) {
  throw new Error('CACHE_TEST_ADMIN_URL is required for the integration suite');
}
const target = new URL(adminUrl);
if (target.hostname !== '127.0.0.1' && target.hostname !== '[::1]') {
  throw new Error('integration suite connects to loopback only');
}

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
    if (Date.now() >= deadline) {
      throw new Error('timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Holds back the server's answers to writes. */
async function pauseWrites(): Promise<void> {
  await admin.sendCommand(['CLIENT', 'PAUSE', '5000', 'WRITE']);
}

async function unpause(): Promise<void> {
  await admin.sendCommand(['CLIENT', 'UNPAUSE']);
}

/** Drops every connection of the suite's user. */
async function dropConnections(): Promise<void> {
  await admin.sendCommand(['CLIENT', 'KILL', 'USER', user]);
}

/** Whether the server has read an INCR of the suite's user. */
async function hasReceivedIncrement(): Promise<boolean> {
  const connections = await admin.clientList();
  return connections.some(
    (connection) => connection.user === user && connection.cmd === 'incr',
  );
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
    findRedisConfig({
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

  expect(await redis.get(`${keys}a`)).toBe('one');
});

test('CA-6 CA-27 a command while not connected rejects at once and is never sent, and a dropped client reconnects', async () => {
  const redis = createRedisClient(url, () => undefined);
  opened.push({
    destroy: () => {
      if (redis.isOpen) {
        redis.destroy();
      }
    },
  });
  const key = `${keys}offline`;
  await expect(redis.incr(key)).rejects.toThrow('closed');
  await redis.connect();

  const reconnecting = new Promise<void>((resolve, reject) => {
    redis.once('reconnecting', () => {
      expect(redis.incr(key)).rejects.toThrow('offline').then(resolve, reject);
    });
  });
  const ready = new Promise((resolve) => redis.once('ready', resolve));
  await dropConnections();
  await reconnecting;
  await ready;
  expect(await redis.get(key)).toBeNull();

  redis.destroy();
  await expect(redis.incr(key)).rejects.toThrow('closed');
  expect(await admin.get(key)).toBeNull();
});

test('CA-48 connecting tries again until its caller ends it, while nothing listens at the address', async () => {
  let failures = 0;
  // Port 1 of the loopback has no listener.
  const redis = createRedisClient('redis://cache:pw@127.0.0.1:1', () => {
    failures += 1;
    return undefined;
  });
  const outcomes: string[] = [];
  const connecting = redis.connect().then(
    () => outcomes.push('connected'),
    () => outcomes.push('refused'),
  );
  await until(() => failures >= 3);
  const whileTrying = [...outcomes];

  redis.destroy();
  await connecting;

  expect(whileTrying).toStrictEqual([]);
  expect(outcomes).toStrictEqual(['refused']);
});

test('CA-7 CA-26 a sent command without a reply within the deadline rejects, and its late reply reaches no one', async () => {
  const redis = await client();
  await redis.set(`${keys}own`, 'own', {
    expiration: { type: 'EX', value: 30 },
  });
  await pauseWrites();
  try {
    await expect(redis.incr(`${keys}late`)).rejects.toThrow('timed out');
  } finally {
    await unpause();
  }
  expect(await redis.get(`${keys}own`)).toBe('own');
  // The late command ran.
  expect(await redis.get(`${keys}late`)).toBe('1');
});

test.todo(
  'CA-47 a connection that answers nothing for the idle limit counts as dropped',
);

test('CA-8 CA-27 a dropped connection rejects its waiting command, does not send it again and reconnects', async () => {
  const redis = await client();
  const ready = new Promise((resolve) => redis.once('ready', resolve));
  await pauseWrites();
  try {
    const refused = expect(redis.incr(`${keys}dropped`)).rejects.toThrow(
      'Socket closed unexpectedly',
    );
    await until(hasReceivedIncrement);
    await dropConnections();
    await refused;
    await ready;
  } finally {
    await unpause();
  }
  expect(await redis.incr(`${keys}dropped`)).toBe(1);
});

test('CA-20 a command beyond the queue limit of 256 rejects at once', async () => {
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
    const refusedAt = refusals.flatMap((refusal, index) =>
      refusal.includes('queue is full') ? [index] : [],
    );
    expect(refusedAt).toStrictEqual(
      Array.from({ length: 44 }, (_, index) => 256 + index),
    );
  } finally {
    await unpause();
  }
});

test('CA-11 CA-30 a subscription receives each message as published', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | undefined)[] = [];
  await listening.subscribe(`${channels}a`, (message) => seen.push(message));
  expect(await publisher.publish(`${channels}a`, 'é one')).toBe(1);
  await until(() => seen.length === 1);
  expect(seen).toStrictEqual(['é one']);
});

test('CA-31 a subscription the server refuses rejects with its error', async () => {
  const listening = await subscriber();

  const refused = listening.subscribe('other-channel', () => undefined);

  await expect(refused).rejects.toThrow('NOPERM');
});

test('CA-13 after a dropped connection the subscription returns, then the listener is told once', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const seen: (string | undefined)[] = [];
  await listening.subscribe(`${channels}b`, (message) => seen.push(message));
  await dropConnections();
  await until(() => seen.includes(undefined));
  await until(() => publisher.isReady);
  expect(await publisher.publish(`${channels}b`, 'after')).toBe(1);
  await until(() => seen.includes('after'));
  expect(seen).toStrictEqual([undefined, 'after']);
});

test('CA-14 releasing one listener leaves the others of its channel subscribed', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const channel = `${channels}shared`;
  const released: (string | undefined)[] = [];
  const kept: (string | undefined)[] = [];
  const release = await listening.subscribe(channel, (m) => released.push(m));
  await listening.subscribe(channel, (m) => kept.push(m));
  await release();
  await publisher.publish(channel, 'after release');
  await until(() => kept.length === 1);
  await dropConnections();
  await until(() => kept.includes(undefined));
  expect(kept).toStrictEqual(['after release', undefined]);
  expect(released).toStrictEqual([]);
});

test('CA-14 CA-24 CA-33 a pattern delivers matching channels with their name, returns after a drop, and is released alone', async () => {
  const listening = await subscriber();
  const publisher = await client();
  const pattern = `${channels}*:hint`;
  const released: (string | undefined)[] = [];
  const kept: [string | undefined, string | undefined][] = [];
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
  expect(await publisher.publish(`${channels}b:hint`, '2')).toBe(1);
  await until(() => kept.length === 3);
  expect(kept).toStrictEqual([
    ['1', `${channels}a:hint`],
    [undefined, undefined],
    ['2', `${channels}b:hint`],
  ]);
  expect(released).toStrictEqual(['1']);
});
