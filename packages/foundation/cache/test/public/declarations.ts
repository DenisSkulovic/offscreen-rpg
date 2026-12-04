import {
  createRedisClient,
  withRedisDeadline,
  type RedisClient,
} from '@offscreen/cache';

export function verifyPublicTypes(url: string): Promise<string | null> {
  const client: RedisClient = createRedisClient(url, () => undefined);
  // @ts-expect-error async reporters violate the synchronous reporter contract
  createRedisClient(url, async () => undefined);
  return withRedisDeadline(client, (redis) => redis.get('type-check'));
}
