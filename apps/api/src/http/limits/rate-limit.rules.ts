import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Policy (API-27, API-28): requests per window, counted across all API processes through Redis
 * and in each process while Redis is unavailable (API-29).
 */
export const RATE_LIMITS = {
  windowMs: 60_000,
  /** Every Nest route, per account when signed in, otherwise per client address. */
  perRoute: 300,
  /** Story creation and every command that starts Storyteller work, across those routes. */
  storyWorkPerAccount: 20,
  storyWorkPerAddress: 60,
  /** Each Better Auth operation, per client address. */
  authPerAddress: 30,
} as const;

export type TrackedRequest = Request & { user?: { id: string } };

/** The signed-in account the global AuthGuard set on the request, if any. */
export const userIdOf = (request: unknown): string | undefined => {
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
export const addressOf = (request: { ip?: string | undefined }) =>
  `address:${request.ip ?? 'gone'}`;

/** One key per throttler and tracker, so the story-work limits span all their routes. */
export const acrossRoutes = (
  _context: ExecutionContext,
  tracker: string,
  name: string,
) => `${name}:${tracker}`;
