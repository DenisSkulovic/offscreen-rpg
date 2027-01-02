import { createRedisClient, type RedisReport } from '@offscreen/cache';
import { toNoticeChannel } from '@offscreen/story-play/worker';
import type { StoryPlaySettings } from '../config/env.schema.js';
import type { RoleLog } from '../host/worker-host.types.js';

/** What the role uses of a Redis client. */
interface NoticeRedis {
  connect(): Promise<unknown>;
  publish(channel: string, message: string): Promise<unknown>;
  destroy(): void;
}
type CreateRedis = (
  url: string,
  report: (word: RedisReport) => undefined,
) => NoticeRedis;

/**
 * The role's optional Redis connections, each connecting in the background: story hints travel on
 * the cache's, development previews on their own user's (WRK-31, WRK-52).
 */
export class StoryNoticesClient {
  /** The previews' connection, when they are offered. */
  readonly previews: NoticeRedis | undefined;
  private readonly cache: NoticeRedis | undefined;

  constructor(
    config: Pick<StoryPlaySettings, 'REDIS_URL' | 'PREVIEW_REDIS_URL'>,
    private readonly log: RoleLog,
    private readonly createRedis: CreateRedis = createRedisClient,
  ) {
    this.cache = this.open('commands', config.REDIS_URL);
    this.previews = this.open('previews', config.PREVIEW_REDIS_URL);
  }

  /** Content-free and best effort (SP-180). */
  async publishHint(storyId: string): Promise<void> {
    // Readers recover by their next read; the Redis figures count the failure (CA-61).
    await this.cache
      ?.publish(toNoticeChannel(storyId), '1')
      .catch(() => undefined);
  }

  close(): void {
    this.cache?.destroy();
    this.previews?.destroy();
  }

  private open(
    connection: 'commands' | 'previews',
    url: string | undefined,
  ): NoticeRedis | undefined {
    if (url === undefined) {
      return undefined;
    }
    // One record for each report of a connection (WRK-89).
    const redis = this.createRedis(url, (report) => {
      this.log(`redis ${connection} connection ${report}`);
    });
    // Rejects only when close() ends the client.
    redis.connect().catch(() => undefined);
    return redis;
  }
}
