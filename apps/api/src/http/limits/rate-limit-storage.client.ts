import { createHash } from 'node:crypto';
import type { OnApplicationShutdown } from '@nestjs/common';
import {
  ThrottlerStorageService,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { RedisClient } from '@offscreen/cache';

type ThrottlerStorageRecord = Awaited<
  ReturnType<ThrottlerStorage['increment']>
>;

/**
 * API-29: counts shared by every API process through Redis, a fixed window per key. When Redis
 * is not configured, not connected or fails a command (the client rejects within its deadline),
 * the request is counted in this process instead, under the same limits.
 */
export class SharedRateLimitStorage
  implements ThrottlerStorage, OnApplicationShutdown
{
  private readonly local = new ThrottlerStorageService();

  constructor(private readonly redis: RedisClient | undefined) {}

  /** The library's signature: key, window, limit, block duration and throttler name. */
  async increment(
    ...hit: Parameters<ThrottlerStorage['increment']>
  ): Promise<ThrottlerStorageRecord> {
    const [key, ttl, limit] = hit;
    if (this.redis?.isReady) {
      try {
        return await this.incrementShared(this.redis, key, ttl, limit);
      } catch {
        // Redis is never authority: the local count stands in.
      }
    }
    return this.local.increment(...hit);
  }

  /** The window starts with the first hit and is blocked once it passes the limit. */
  private async incrementShared(
    redis: RedisClient,
    key: string,
    ttl: number,
    limit: number,
  ): Promise<ThrottlerStorageRecord> {
    // Hashed: the throttler's keys carry account ids and client addresses.
    const shared = `rate:${createHash('sha256').update(key).digest('base64url')}`;
    const [hits, , remaining] = await redis
      .multi()
      .incr(shared)
      .pExpire(shared, ttl, 'NX')
      .pTTL(shared)
      .exec();
    if (typeof hits !== 'number' || typeof remaining !== 'number') {
      throw new Error('Unexpected Redis reply to the rate-limit transaction');
    }
    const seconds = Math.max(1, Math.ceil(remaining / 1000));
    const isBlocked = hits > limit;
    return {
      totalHits: hits,
      timeToExpire: seconds,
      isBlocked,
      timeToBlockExpire: isBlocked ? seconds : 0,
    };
  }

  onApplicationShutdown(): void {
    this.local.onApplicationShutdown();
  }
}
