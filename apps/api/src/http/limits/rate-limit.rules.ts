import type { ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import ipaddr from 'ipaddr.js';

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

/** The metadata key of a route that creates a story or starts Storyteller work. */
export const STORY_WORK = 'offscreen:story-work';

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

/** An IPv6 client holds a whole /64 network, so the network is counted, not the address (API-85). */
const networkOf = (ip: string): string => {
  // A link-local address may name its interface: `fe80::1%eth0`.
  const unzoned = ip.replace(/%.*$/, '');
  if (!ipaddr.IPv6.isValid(unzoned)) {
    return ip;
  }
  // `process` answers an IPv4-mapped address as the IPv4 address it carries.
  const address = ipaddr.process(unzoned);
  return address instanceof ipaddr.IPv6
    ? `${new ipaddr.IPv6([...address.parts.slice(0, 4), 0, 0, 0, 0]).toString()}/64`
    : address.toString();
};

/** Express leaves `ip` unset only once the socket is gone; such a request shares one count. */
export const addressOf = (request: { ip?: string | undefined }) =>
  `address:${networkOf(request.ip ?? 'gone')}`;

/** One key per throttler and tracker, so the story-work limits span all their routes. */
export const acrossRoutes = (
  _context: ExecutionContext,
  tracker: string,
  name: string,
) => `${name}:${tracker}`;

/** Every route counts a signed-in caller by account, any other by address. */
export const trackCaller = (request: { ip?: string | undefined }): string =>
  userIdOf(request) === undefined ? addressOf(request) : trackAccount(request);

export const trackAccount = (request: unknown): string =>
  `account:${userIdOf(request) ?? ''}`;

export const isStoryWork = (context: ExecutionContext): boolean =>
  Reflect.getMetadata(STORY_WORK, context.getHandler()) === true;

/** Story work is never public, so the global AuthGuard has set the user. */
export const skipsAccountLimit = (context: ExecutionContext): boolean =>
  !isStoryWork(context) ||
  !context.switchToHttp().getRequest<TrackedRequest>().user;

export const skipsAddressLimit = (context: ExecutionContext): boolean =>
  !isStoryWork(context);
