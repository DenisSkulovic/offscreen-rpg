import { SetMetadata, type ExecutionContext } from '@nestjs/common';
import {
  ThrottlerGuard,
  ThrottlerModule,
  type ThrottlerLimitDetail,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import type { RedisClient } from '@offscreen/cache';
import type { Logger } from '@offscreen/observability';
import { sendProblem } from './problem-details.filter.js';
import { RefusalError } from './refusal-codes.js';
import { SharedRateLimitStorage } from './shared-rate-limit-storage.js';

/**
 * Policy (API-27, API-28): requests per window, counted across all API processes through Redis
 * and in each process while Redis is unavailable (API-29).
 */
const RATE_LIMITS = {
  windowMs: 60_000,
  /** Every Nest route, per account when signed in, otherwise per client address. */
  perRoute: 300,
  /** Story creation and every command that starts Storyteller work, across those routes. */
  storyWorkPerAccount: 20,
  storyWorkPerAddress: 60,
  /** Each Better Auth operation, per client address. */
  authPerAddress: 30,
} as const;

const STORY_WORK = 'offscreen:story-work';

/** Marks a route that creates a story or starts Storyteller work. */
export const StoryWork = () => SetMetadata(STORY_WORK, true);

const isStoryWork = (context: ExecutionContext) =>
  Reflect.getMetadata(STORY_WORK, context.getHandler()) === true;

type TrackedRequest = Request & { user?: { id: string } };

/** The signed-in account the global AuthGuard set on the request, if any. */
const userIdOf = (request: unknown): string | undefined => {
  const user: unknown =
    typeof request === 'object' && request !== null
      ? Reflect.get(request, 'user')
      : undefined;
  const id: unknown =
    typeof user === 'object' && user !== null
      ? Reflect.get(user, 'id')
      : undefined;
  return typeof id === 'string' ? id : undefined;
};

/** Express leaves `ip` unset only once the socket is gone; such a request shares one count. */
const addressOf = (request: { ip?: string | undefined }) =>
  `address:${request.ip ?? 'gone'}`;

/** One key per throttler and tracker, so the story-work limits span all their routes. */
const acrossRoutes = (
  _context: ExecutionContext,
  tracker: string,
  name: string,
) => `${name}:${tracker}`;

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

/** Runs after the global `AuthGuard`, so a signed-in caller is counted by account. */
export class RateLimitGuard extends ThrottlerGuard {
  protected override throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    context
      .switchToHttp()
      .getResponse<Response>()
      .setHeader('Retry-After', String(Math.max(1, detail.timeToBlockExpire)));
    throw new RefusalError('rate_limited');
  }
}

/** The same limit for the raw Better Auth mount, which Nest guards do not reach. */
export function limitAuthRoute(storage: ThrottlerStorage, logger?: Logger) {
  return (request: Request, response: Response, next: NextFunction) => {
    const { windowMs, authPerAddress } = RATE_LIMITS;
    storage
      .increment(
        `auth:${request.path}:${addressOf(request)}`,
        windowMs,
        authPerAddress,
        windowMs,
        'auth-address',
      )
      .then(({ isBlocked, timeToBlockExpire }) => {
        if (!isBlocked) {
          next();
          return;
        }
        response.setHeader(
          'Retry-After',
          String(Math.max(1, timeToBlockExpire)),
        );
        sendProblem(
          new RefusalError('rate_limited'),
          request,
          response,
          logger,
        );
      }, next);
  };
}
