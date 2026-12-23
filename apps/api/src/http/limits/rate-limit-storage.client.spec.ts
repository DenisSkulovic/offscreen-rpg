import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { RedisClient } from '@offscreen/cache';
import { stub } from '../../../test/fixtures/stub.js';
import { SharedRateLimitStorage } from './rate-limit-storage.client.js';

const KEY = 'account:user-canary';
const SHARED = `rate:${createHash('sha256').update(KEY).digest('base64url')}`;

/** The part of a Redis transaction the count uses. */
interface Transaction {
  incr(key: string): Transaction;
  pExpire(key: string, ttl: number, mode: string): Transaction;
  pTTL(key: string): Transaction;
  exec(): Promise<unknown[]>;
}

/** A Redis client that records its transaction and answers it with the given reply or failure. */
function redis(reply: unknown[] | Error, isReady = true) {
  const commands: unknown[][] = [];
  const transaction: Transaction = stub<Transaction>({
    incr: (key: string) => {
      commands.push(['incr', key]);
      return transaction;
    },
    pExpire: (key: string, ttl: number, mode: string) => {
      commands.push(['pExpire', key, ttl, mode]);
      return transaction;
    },
    pTTL: (key: string) => {
      commands.push(['pTTL', key]);
      return transaction;
    },
    exec: () =>
      reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply),
  });
  const parts: Partial<RedisClient> = { isReady };
  // The client's own `multi` type is a class; only the four members above are used of it.
  Object.assign(parts, { multi: () => transaction });
  return { client: stub<RedisClient>(parts), commands };
}

/** Counts `times` hits of one key under a limit of one, then releases the local counts. */
async function counted(client: RedisClient | undefined, times: number) {
  const storage = new SharedRateLimitStorage(client);
  const records = [];
  for (let i = 0; i < times; i++) {
    records.push(await storage.increment(KEY, 60_000, 1, 60_000, 'route'));
  }
  storage.onApplicationShutdown();
  return records;
}

const local = async (client: RedisClient | undefined) =>
  (await counted(client, 2)).map(({ totalHits, isBlocked }) => [
    totalHits,
    isBlocked,
  ]);

const COUNTED_HERE = [
  [1, false],
  [2, true],
];

test('API-29 without Redis this process counts, under the same limit', async () => {
  assert.deepEqual(await local(undefined), COUNTED_HERE);
});

test('API-29 while Redis is not connected this process counts and sends no command', async () => {
  const { client, commands } = redis([9, 1, 60_000], false);
  assert.deepEqual(await local(client), COUNTED_HERE);
  assert.deepEqual(commands, []);
});

test('API-29 while Redis fails a count this process counts', async () => {
  const { client } = redis(new Error('deadline'));
  assert.deepEqual(await local(client), COUNTED_HERE);
});

test('API-29 a reply that is not a count is not believed: this process counts', async () => {
  for (const reply of [
    ['1', 1, 60_000],
    [1, 1, null],
  ]) {
    assert.deepEqual(await local(redis(reply).client), COUNTED_HERE);
  }
});

test('API-29 a shared count is one atomic increment with an expiry set by the first hit, under a hashed key', async () => {
  const { client, commands } = redis([1, 1, 60_000]);
  await counted(client, 1);
  assert.deepEqual(commands, [
    ['incr', SHARED],
    ['pExpire', SHARED, 60_000, 'NX'],
    ['pTTL', SHARED],
  ]);
  assert.doesNotMatch(JSON.stringify(commands), /user-canary/);
});

test('API-29 a shared count at its limit passes, with the seconds left in its window', async () => {
  const [record] = await counted(redis([1, 1, 1500]).client, 1);
  assert.deepEqual(record, {
    totalHits: 1,
    timeToExpire: 2,
    isBlocked: false,
    timeToBlockExpire: 0,
  });
});

test('API-27 API-29 a shared count past its limit is blocked for the rest of the window, at least one second', async () => {
  for (const [remaining, seconds] of [
    [30_000, 30],
    [-1, 1],
  ] as const) {
    const [record] = await counted(redis([2, 0, remaining]).client, 1);
    assert.deepEqual(record, {
      totalHits: 2,
      timeToExpire: seconds,
      isBlocked: true,
      timeToBlockExpire: seconds,
    });
  }
});

test('API-29 shutdown releases the counts of this process', async () => {
  const storage = new SharedRateLimitStorage(undefined);
  await storage.increment(KEY, 60_000, 1, 60_000, 'route');
  storage.onApplicationShutdown();
  const after = await storage.increment(KEY, 60_000, 1, 60_000, 'route');
  storage.onApplicationShutdown();
  assert.equal(after.totalHits, 1);
});
