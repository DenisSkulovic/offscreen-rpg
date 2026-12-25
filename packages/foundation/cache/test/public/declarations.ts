import {
  createMemoryCache,
  createRedisClient,
  createSubscriber,
  findRedisConfig,
} from '@offscreen/cache';
import type {
  MemoryCache,
  RedisClient,
  RedisSubscriber,
} from '@offscreen/cache';

export function verifyPublicTypes(env: {
  REDIS_URL?: string;
}): Promise<string | null> {
  const url = findRedisConfig(env)?.url ?? 'redis://cache:pw@127.0.0.1';
  const client: RedisClient = createRedisClient(url, () => undefined);
  // @ts-expect-error async reporters violate the synchronous reporter contract
  createRedisClient(url, () => Promise.resolve(undefined));
  const subscriber: RedisSubscriber = createSubscriber(client, () => undefined);
  subscriber.close();
  return client.get('type-check');
}

export function verifyMemoryCacheTypes(): number | undefined {
  const cache: MemoryCache<{ readonly size: number }> = createMemoryCache({
    name: 'types',
    maxBytes: 1,
    lifetimeMs: 1,
  });
  // @ts-expect-error a primitive cannot be told from nothing kept
  createMemoryCache<string>({ name: 'types', maxBytes: 1, lifetimeMs: 1 });
  return cache.find('type-check')?.size;
}
