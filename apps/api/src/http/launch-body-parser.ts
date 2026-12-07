import express, {
  type Application,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { parseCookies } from 'better-auth/cookies';
import { RefusalError } from './refusal-codes.js';

/** Any configured cookie prefix, with or without `__Secure-`. */
const SESSION_COOKIE_NAME = /[.-]session_token$/;

/**
 * A cheap presence check so an anonymous caller never causes a large parse.
 * It authenticates nothing: `AuthGuard` still verifies the session.
 */
function requireSessionCookie(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  const cookies = parseCookies(request.headers.cookie ?? '');
  const present = [...cookies].some(
    ([name, value]) => SESSION_COOKIE_NAME.test(name) && value !== '',
  );
  next(present ? undefined : new RefusalError('unauthenticated'));
}

/** `express.json` skips another media type silently; these routes refuse it. */
function requireJson(
  request: Request,
  _response: Response,
  next: NextFunction,
): void {
  next(
    request.is('application/json') === false
      ? new RefusalError('unsupported_media_type')
      : undefined,
  );
}

/**
 * The 256 KiB parser of exactly the two launch routes (FSX §4.2). Mount before the global
 * 64 KiB parser, which skips a body that was already read.
 */
export function mountLaunchBodyParser(server: Application): void {
  const parse = express.json({
    limit: '256kb',
    strict: true,
    inflate: false,
    type: 'application/json',
  });
  const chain = [requireSessionCookie, requireJson, parse];
  server.post('/api/stories/launch-quotes', ...chain);
  server.put('/api/stories/launches/:launchId', ...chain);
}
