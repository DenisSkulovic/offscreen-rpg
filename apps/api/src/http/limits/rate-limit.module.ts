import { ThrottlerModule } from '@nestjs/throttler';
import type { RedisClient } from '@offscreen/cache';
import { isStoryWork } from './rate-limit.guard.js';
import { SharedRateLimitStorage } from './rate-limit-storage.client.js';
import {
  RATE_LIMITS,
  acrossRoutes,
  addressOf,
  userIdOf,
  type TrackedRequest,
} from './rate-limit.rules.js';

/** Without a Redis client, every process counts on its own. */
export const rateLimitModule = (redis: RedisClient | undefined) =>
  ThrottlerModule.forRoot({
    storage: new SharedRateLimitStorage(redis),
    // `Retry-After` is set once, by the guard below; no per-throttler header variants.
    setHeaders: false,
    getTracker: (request) => {
      const id = userIdOf(request);
      return id !== undefined ? `account:${id}` : addressOf(request);
    },
    throttlers: [
      { name: 'route', ttl: RATE_LIMITS.windowMs, limit: RATE_LIMITS.perRoute },
      {
        name: 'story-account',
        ttl: RATE_LIMITS.windowMs,
        limit: RATE_LIMITS.storyWorkPerAccount,
        // Story work is never public, so the global AuthGuard has set the user.
        skipIf: (context) =>
          !isStoryWork(context) ||
          !context.switchToHttp().getRequest<TrackedRequest>().user,
        getTracker: (request) => `account:${userIdOf(request) ?? ''}`,
        generateKey: acrossRoutes,
      },
      {
        name: 'story-address',
        ttl: RATE_LIMITS.windowMs,
        limit: RATE_LIMITS.storyWorkPerAddress,
        skipIf: (context) => !isStoryWork(context),
        getTracker: (request) => addressOf(request),
        generateKey: acrossRoutes,
      },
    ],
  });
