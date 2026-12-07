import { createRedisClient, createSubscriber } from '@offscreen/cache';
import { readStarterRelease } from '@offscreen/content-packages';
import type { Logger } from '@offscreen/observability';
import { createHintPublisher } from '@offscreen/story-play/progress';
import { readStoryConfig } from '../config/env.schema.js';
import type { StorySurface } from '../modules/story-play/story-surface.js';

/**
 * The process connections of the story routes. Redis carries content-free hints only, so
 * startup does not wait for it. No writer route, funding provider or attempt starter is
 * composed yet: quotes and commands answer 503.
 */
export async function createStorySurface(
  env: Record<string, string | undefined>,
  logger: Logger,
): Promise<StorySurface> {
  const config = readStoryConfig(env);
  const release = await readStarterRelease(config.starterContentDir);
  const report = () => void logger.warn('redis connection error') as undefined;
  const redis = createRedisClient(config.redisUrl, report);
  const subscriber = createSubscriber(redis, report);
  void redis.connect().catch(report);
  void subscriber.connect().catch(report);
  const publisher = createHintPublisher(redis);
  return {
    keys: config.quoteKeys,
    quoteTtlSeconds: config.quoteTtlSeconds,
    release,
    subscriber,
    hints: { storyChanged: (storyId) => publisher.publish(storyId) },
    close: () => {
      subscriber.close();
      redis.destroy();
    },
  };
}
