import {
  createRedisClient,
  createSubscriber,
  readRedisConfig,
  type RedisClient,
  type RedisSubscriber,
} from '@offscreen/cache';

export function verifyPublicTypes(env: {
  REDIS_URL?: string;
}): Promise<string | null> {
  const url = readRedisConfig(env)?.url ?? 'redis://cache:pw@127.0.0.1';
  const client: RedisClient = createRedisClient(url, () => undefined);
  // @ts-expect-error async reporters violate the synchronous reporter contract
  createRedisClient(url, async () => undefined);
  const subscriber: RedisSubscriber = createSubscriber(client, () => undefined);
  void subscriber;
  return client.get('type-check');
}
