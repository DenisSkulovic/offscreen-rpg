import { createRedisClient } from '@offscreen/cache';
import { toNoticeChannel } from '@offscreen/story-play/worker';
import type { WorkerConfig } from '../config/env.schema.js';
import type { RoleLog } from '../host/worker-host.types.js';

/** What the role uses of a Redis client. */
interface NoticeRedis {
  connect(): Promise<unknown>;
  publish(channel: string, message: string): Promise<unknown>;
  destroy(): void;
}
type CreateRedis = (url: string, onError: () => undefined) => NoticeRedis;

/**
 * The role's optional Redis connections, each connecting in the background: story hints travel on
 * the cache's, development previews on their own user's (WRK-31, WRK-52).
 */
export class StoryNoticesClient {
  /** The previews' connection, when they are offered. */
  readonly previews: NoticeRedis | undefined;
  private readonly cache: NoticeRedis | undefined;

  constructor(
    config: Pick<WorkerConfig, 'REDIS_URL' | 'PREVIEW_REDIS_URL'>,
    private readonly log: RoleLog,
    private readonly createRedis: CreateRedis = createRedisClient,
  ) {
    this.cache = this.open(config.REDIS_URL);
    this.previews = this.open(config.PREVIEW_REDIS_URL);
  }

  /** Content-free and best effort (SP-180). */
  async publishHint(storyId: string): Promise<void> {
    await this.cache?.publish(toNoticeChannel(storyId), '1').catch(() => {
      // Readers recover by their next read.
      this.log('story notice not sent');
    });
  }

  close(): void {
    this.cache?.destroy();
    this.previews?.destroy();
  }

  private open(url: string | undefined): NoticeRedis | undefined {
    if (url === undefined) {
      return undefined;
    }
    const redis = this.createRedis(url, () => {
      this.log('redis error');
      return undefined;
    });
    redis.connect().catch(() => {
      this.log('redis connection error');
    });
    return redis;
  }
}
