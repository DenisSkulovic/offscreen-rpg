import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  createRedisClient,
  readRedisConfig,
  withRedisDeadline,
  type RedisClient,
} from '../../src/index.js';

// Real Redis fixture. NOT run by `test` or CI. Requires an owner-authorized, freshly created, disposable
// loopback Redis with generated ACL credentials supplied privately as CACHE_TEST_REDIS_URL. It never reads
// REDIS_URL, never prints the URL, never flushes or reconfigures the server and only touches its own keys.

const supplied = process.env['CACHE_TEST_REDIS_URL'];
const config = readRedisConfig(
  supplied === undefined ? {} : { REDIS_URL: supplied },
);
assert.ok(config, 'CACHE_TEST_REDIS_URL is required for the integration suite');
const target = new URL(config.url);
assert.ok(
  target.hostname === '127.0.0.1' || target.hostname === '[::1]',
  'integration suite connects to loopback only',
);

const prefix = `cache-test:${randomUUID()}:`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect(url: string, ms = 2000): Promise<RedisClient> {
  const client = createRedisClient(url, () => undefined);
  let timer: NodeJS.Timeout | undefined;
  const connecting = client.connect();
  connecting.catch(() => undefined);
  try {
    await Promise.race([
      connecting,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('connect timeout')), ms);
      }),
    ]);
    return client;
  } catch (error) {
    client.destroy();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

test(
  'GET miss, SET with expiry, exact read, DEL and isolation by key',
  { timeout: 10_000 },
  async () => {
    const client = await connect(config.url);
    const a = `${prefix}a`;
    const b = `${prefix}b`;
    try {
      assert.equal(await withRedisDeadline(client, (r) => r.get(a)), null);
      await withRedisDeadline(client, (r) =>
        r.set(a, 'one', { expiration: { type: 'EX', value: 30 } }),
      );
      await withRedisDeadline(client, (r) =>
        r.set(b, 'two', { expiration: { type: 'EX', value: 30 } }),
      );
      assert.equal(await withRedisDeadline(client, (r) => r.get(a)), 'one');
      await withRedisDeadline(client, (r) => r.del(a));
      assert.equal(await withRedisDeadline(client, (r) => r.get(a)), null);
      assert.equal(await withRedisDeadline(client, (r) => r.get(b)), 'two');
    } finally {
      await withRedisDeadline(client, (r) => r.del([a, b])).catch(
        () => undefined,
      );
      client.destroy();
    }
  },
);

test(
  'absolute expiry removes a key without refreshing it',
  { timeout: 10_000 },
  async () => {
    const client = await connect(config.url);
    const key = `${prefix}expiry`;
    try {
      const at = new Date(Date.now() + 1500);
      await withRedisDeadline(client, (r) =>
        r.set(key, 'v', { expiration: { type: 'PXAT', value: at.getTime() } }),
      );
      assert.equal(await withRedisDeadline(client, (r) => r.get(key)), 'v');
      for (let i = 0; i < 20; i += 1) {
        await wait(250);
        if ((await withRedisDeadline(client, (r) => r.get(key))) === null) {
          return;
        }
      }
      assert.fail('key did not expire');
    } finally {
      await withRedisDeadline(client, (r) => r.del(key)).catch(() => undefined);
      client.destroy();
    }
  },
);

test(
  'wrong credentials fail once on a one-shot diagnostic client without retrying',
  { timeout: 10_000 },
  async () => {
    const wrong = new URL(config.url);
    wrong.password = `wrong-${randomUUID()}`;
    const { createClient } = await import('redis');
    const client = createClient({
      url: wrong.toString(),
      socket: { reconnectStrategy: false, connectTimeout: 500 },
    });
    client.on('error', () => undefined);
    try {
      await assert.rejects(
        Promise.race([
          client.connect(),
          wait(2000).then(() => Promise.reject(new Error('auth timeout'))),
        ]),
        (error: unknown) =>
          error instanceof Error && error.message !== 'auth timeout',
      );
    } finally {
      client.destroy();
    }
  },
);

test(
  'runtime ACL permits GET/SET/DEL and denies read-only admin commands',
  { timeout: 10_000 },
  async () => {
    const client = await connect(config.url);
    try {
      await assert.rejects(
        withRedisDeadline(client, (r) => r.configGet('maxmemory')),
        (error: unknown) =>
          error instanceof Error && /NOPERM/i.test(error.message),
      );
    } finally {
      client.destroy();
    }
  },
);
