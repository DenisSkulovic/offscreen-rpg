// Real Redis clients that never open a socket: what would go out is answered here.
import assert from 'node:assert/strict';
import { vi } from 'vitest';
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

/** Gives `connection` whenever `owner` is asked for a second connection. */
export function answerDuplicate(
  owner: RedisClient,
  connection: RedisClient,
): void {
  // The SDK types its answer with the modules of a client made by default, which ours are not.
  const duplicating: { duplicate(): unknown } = owner;
  vi.spyOn(duplicating, 'duplicate').mockImplementation(() => connection);
}

/**
 * A client whose subscriber connection is a second client with its network calls answered,
 * and what was done with that connection, in order.
 */
export function redisWithSubscriber({
  connect = (): Promise<void> => Promise.resolve(),
} = {}): Readonly<{
  redis: RedisClient;
  connection: RedisClient;
  done: string[];
}> {
  const done: string[] = [];
  const connection = unconnectedRedis();
  vi.spyOn(connection, 'connect').mockImplementation(async () => {
    await connect();
    done.push('connected');
    return connection;
  });
  vi.spyOn(connection, 'destroy').mockImplementation(() => {
    done.push('destroyed');
  });
  const redis = unconnectedRedis();
  answerDuplicate(redis, connection);
  return { redis, connection, done };
}
