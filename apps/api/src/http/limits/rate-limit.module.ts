import { ThrottlerModule } from '@nestjs/throttler';
import type { RedisClient } from '@offscreen/cache';
import { SharedRateLimitStorage } from './rate-limit-storage.client.js';
import {
  RATE_LIMITS,
  acrossRoutes,
  addressOf,
  skipsAccountLimit,
  skipsAddressLimit,
  trackAccount,
  trackCaller,
} from './rate-limit.rules.js';

/** Without a Redis client, every process counts on its own. */
export const rateLimitModule = (redis: RedisClient | undefined) =>
  ThrottlerModule.forRoot({
    storage: new SharedRateLimitStorage(redis),
    // `Retry-After` is set once, by the guard below; no per-throttler header variants.
    setHeaders: false,
    getTracker: trackCaller,
    throttlers: [
      { name: 'route', ttl: RATE_LIMITS.windowMs, limit: RATE_LIMITS.perRoute },
      {
        name: 'story-account',
        ttl: RATE_LIMITS.windowMs,
        limit: RATE_LIMITS.storyWorkPerAccount,
        skipIf: skipsAccountLimit,
        getTracker: trackAccount,
        generateKey: acrossRoutes,
      },
      {
        name: 'story-address',
        ttl: RATE_LIMITS.windowMs,
        limit: RATE_LIMITS.storyWorkPerAddress,
        skipIf: skipsAddressLimit,
        getTracker: addressOf,
        generateKey: acrossRoutes,
      },
    ],
  });
