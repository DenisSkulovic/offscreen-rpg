// Real Redis clients that never open a socket: what would go out is answered here.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { createRedisClient, type RedisClient } from '@offscreen/cache';

export const unreported = (): undefined => undefined;

/** A client of an address nothing listens on; nothing connects it unless a case does. */
export const unconnectedRedis = (): RedisClient =>
  createRedisClient('redis://127.0.0.1:1', unreported);

/** Where the SDK's client keeps a method, for a client that a case cannot reach. */
export function redisPrototype(method: keyof RedisClient): RedisClient {
  const isClient = (value: unknown): value is RedisClient =>
    typeof value === 'object' && value !== null;
  const above = (child: object): RedisClient => {
    const parent: unknown = Object.getPrototypeOf(child);
    assert.ok(isClient(parent));
    return parent;
  };
  let owner = above(unconnectedRedis());
  while (!Object.hasOwn(owner, method)) {
    owner = above(owner);
  }
  return owner;
}

/**
 * A client whose subscriber connection is a second client with its network calls answered,
 * and what was done with that connection, in order.
 */
export function redisWithSubscriber(
  t: TestContext,
  { connect = (): Promise<void> => Promise.resolve() } = {},
): Readonly<{
  redis: RedisClient;
  connection: RedisClient;
  done: string[];
}> {
  const done: string[] = [];
  const connection = unconnectedRedis();
  t.mock.method(connection, 'connect', async () => {
    await connect();
    done.push('connected');
    return connection;
  });
  t.mock.method(connection, 'destroy', () => {
    done.push('destroyed');
  });
  const redis = unconnectedRedis();
  t.mock.method(redis, 'duplicate', () => connection);
  return { redis, connection, done };
}
