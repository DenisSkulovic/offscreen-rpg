import {
  createRedisClient,
  createSubscriber,
  findRedisConfig,
} from '@offscreen/cache';
import type { RedisClient, RedisSubscriber } from '@offscreen/cache';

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
