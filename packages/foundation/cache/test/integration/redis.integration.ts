import { randomBytes } from 'node:crypto';

import { afterAll, beforeAll, expect, onTestFinished, test } from 'vitest';

import { CommandDurations } from '../../src/command-durations.client.js';
import { CommandClient } from '../../src/command.client.js';
import { createRedisClient } from '../../src/command.module.js';
import type { RedisClient } from '../../src/command.client.js';
import { findRedisConfig } from '../../src/redis-config.rules.js';
import { createSubscriber } from '../../src/subscriber.module.js';
import type { RedisSubscriber } from '../../src/subscriber.types.js';
import { measurements } from '../fixtures/measurements.js';
import { must } from '../fixtures/must.js';
import { silenceableProxy } from '../fixtures/silenceable-proxy.js';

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
  let attempts = 0;
  // Port 1 of the loopback has no listener.
  const redis = createRedisClient(
    'redis://cache:pw@127.0.0.1:1',
    () => undefined,
  );
  redis.on('reconnecting', () => (attempts += 1));
  const outcomes: string[] = [];
  const connecting = redis.connect().then(
    () => outcomes.push('connected'),
    () => outcomes.push('refused'),
  );
  await until(() => attempts >= 3);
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

// Short limits, so that a case sits out milliseconds instead of CA-58's seconds.
const LIMITS = { heartbeatMs: 100, idleMs: 400 };

/** A client and a subscriber that reach Redis through a proxy which can fall silent. */
async function behindProxy(address = url, limits = LIMITS) {
  const proxy = await silenceableProxy(new URL(url));
  const through = new URL(address);
  through.port = String(proxy.port);
  const commands: string[] = [];
  const notices: string[] = [];
  const redis = new CommandClient(
    through.href,
    (word) => void commands.push(word),
    limits,
  ).createDisconnected();
  const listening = createSubscriber(redis, (word) => void notices.push(word));
  onTestFinished(async () => {
    listening.close();
    if (redis.isOpen) {
      redis.destroy();
    }
    await proxy.close();
  });
  return { proxy, redis, listening, commands, notices };
}

test('CA-47 CA-8 CA-13 CA-14 a Redis that falls silent is given up on both connections, and found again', async () => {
  const { proxy, redis, listening, commands, notices } = await behindProxy();
  await redis.connect();
  await listening.connect();
  const publisher = await client();
  const channel = `${channels}silent`;
  const kept: (string | undefined)[] = [];
  const released: (string | undefined)[] = [];
  await listening.subscribe(channel, (message) => kept.push(message));
  const release = await listening.subscribe(channel, (m) => released.push(m));

  proxy.silence();
  // Whether it succeeds or fails, its listener is not called again (CA-14).
  const releasing = release().catch(() => undefined);
  await until(() => commands.includes('silent') && notices.includes('silent'));
  await expect(redis.get(`${keys}silent`)).rejects.toThrow('offline');
  await releasing;
  proxy.answer();
  await until(() => commands.includes('restored'));
  await until(() => kept.includes(undefined));

  expect(await redis.get(`${keys}silent`)).toBeNull();
  await publisher.publish(channel, 'after');
  await until(() => kept.includes('after'));
  expect(commands).toStrictEqual(['silent', 'restored']);
  expect(notices).toStrictEqual(['silent', 'restored']);
  expect(released).toStrictEqual([]);
});

test('CA-16 a quiet channel keeps its connection while Redis answers', async () => {
  // Seven pings of slack, so that a stall of this machine drops nothing.
  const { redis, listening, commands, notices } = await behindProxy(url, {
    heartbeatMs: 100,
    idleMs: 800,
  });
  let answered = 0;
  redis.on('ping-interval', () => (answered += 1));
  await redis.connect();
  await listening.connect();
  const publisher = await client();
  const seen: (string | undefined)[] = [];
  await listening.subscribe(`${channels}quiet`, (m) => seen.push(m));

  // Ten pings, 100 ms apart, outlast the idle limit.
  await until(() => answered >= 10);
  await publisher.publish(`${channels}quiet`, 'still here');
  await until(() => seen.length > 0);

  expect(seen).toStrictEqual(['still here']);
  expect([...commands, ...notices]).toStrictEqual([]);
});

test('CA-9 CA-59 CA-60 an outage of many attempts is reported once when it begins and once when it is over', async () => {
  const { proxy, redis, commands } = await behindProxy();
  let attempts = 0;
  redis.on('reconnecting', () => (attempts += 1));
  await redis.connect();

  proxy.cut();
  await until(() => attempts >= 4);
  const during = [...commands];
  proxy.mend();
  await until(() => commands.includes('restored'));

  expect(during).toStrictEqual(['lost']);
  expect(commands).toStrictEqual(['lost', 'restored']);
});

test('CA-9 CA-59 a refused login is reported as rejected, once', async () => {
  const wrong = new URL(url);
  wrong.password = 'not-it';
  const { redis, commands } = await behindProxy(wrong.href);
  let attempts = 0;
  redis.on('reconnecting', () => (attempts += 1));

  redis.connect().catch(() => undefined);
  await until(() => attempts >= 3);

  expect(commands).toStrictEqual(['rejected']);
});

test('CA-47 CA-18 a client ended while Redis is silent is not opened again', async () => {
  const first = await behindProxy();
  const second = await behindProxy();
  await first.redis.connect();
  first.proxy.silence();
  await until(() => first.commands.includes('silent'));

  first.redis.destroy();
  // A later client sits out the same limit, so the ended one had its time to come back.
  await second.redis.connect();
  second.proxy.silence();
  await until(() => second.commands.includes('silent'));
  first.proxy.answer();

  expect(first.redis.isOpen).toBe(false);
  expect(first.commands).toStrictEqual(['silent']);
});

test('CA-47 a Redis that answers after the command deadline is slow, not silent', async () => {
  const { proxy, redis, listening, commands, notices } = await behindProxy();
  await redis.connect();
  await listening.connect();
  let lost = 0;
  redis.on('end', () => (lost += 1));
  redis.on('reconnecting', () => (lost += 1));

  // Later than the 100 ms of a command, far inside the idle limit.
  proxy.slow(150);
  const before = proxy.replies();
  // Sixteen late answers take more than twice the idle limit.
  await until(() => proxy.replies() >= before + 16);

  expect([...commands, ...notices]).toStrictEqual([]);
  expect(lost).toBe(0);
});

test('CA-61 CA-62 CA-63 what a real Redis does with a command is recorded: answered, refused, too late, as a transaction', async () => {
  // The suite's user may not run a transaction; a connection of its own leaves `admin` free to unpause.
  const redis = createRedisClient(adminUrl, () => undefined);
  opened.push(redis);
  await redis.connect();
  const collect = measurements();
  onTestFinished(new CommandDurations().watch());

  await redis.set(`${keys}measured`, 'text');
  await redis.incr(`${keys}measured`).catch(() => undefined);
  await redis.multi().incr(`${keys}counted`).exec();
  await pauseWrites();
  onTestFinished(unpause);
  await redis.incr(`${keys}late`).catch(() => undefined);

  const measured = (await collect()).map(({ attributes, count }) => [
    attributes['offscreen.redis.command'],
    attributes['offscreen.redis.outcome'],
    count,
  ]);
  await unpause();
  await redis.del([`${keys}measured`, `${keys}counted`, `${keys}late`]);
  expect(
    measured.filter(([command]) => command !== 'ping' && command !== 'client'),
  ).toStrictEqual([
    ['set', 'completed', 1],
    ['incr', 'refused', 1],
    ['multi', 'completed', 1],
    ['incr', 'timeout', 1],
  ]);
});
