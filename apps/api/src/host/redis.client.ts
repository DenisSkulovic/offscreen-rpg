import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createRedisClient, type RedisClient } from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import { PROCESS_REDIS } from './host.providers.js';

/**
 * The process's one Redis client, for the shared rate-limit counts and the story hints; undefined
 * without `REDIS_URL`. It connects in the background: Redis is optional, so startup and readiness
 * never wait for it.
 */
export class ProcessRedisClient {
  open(url: string | undefined, logger: Logger): RedisClient | undefined {
    if (url === undefined) {
      return undefined;
    }
    const redis = createRedisClient(url, (report) => {
      const level = report === 'restored' ? 'info' : 'warn';
      logger[level]({ report }, 'redis commands connection');
    });
    // Rejects only when the client is destroyed.
    void redis.connect().catch(() => undefined);
    return redis;
  }

  /** Idempotent, so a failed startup and the app's shutdown may both call it. */
  close(redis: RedisClient | undefined): void {
    if (redis?.isOpen) {
      redis.destroy();
    }
  }
}

/** The app closes the client it was given. */
@Injectable()
export class ProcessRedisLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(PROCESS_REDIS) private readonly redis: RedisClient | undefined,
  ) {}

  onApplicationShutdown(): void {
    new ProcessRedisClient().close(this.redis);
  }
}
