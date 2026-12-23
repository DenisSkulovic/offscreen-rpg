import type { CanActivate, ExecutionContext } from '@nestjs/common';
import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { SessionService } from '@offscreen/authn';
import type { CurrentUser } from '@offscreen/authn/schemas';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { AuthOperations } from './auth-operations.js';

const IS_PUBLIC = 'offscreen:public';

/** Opens a route or controller to callers without a session; every other route needs one. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

export type AuthenticatedRequest = Request & { user: CurrentUser };

/** Only the cookie crosses into the SDK; no other caller header can influence the lookup. */
function lookupSession(
  sessions: SessionService,
  operations: AuthOperations,
  request: Request,
) {
  const headers = new Headers();
  if (request.headers.cookie) {
    headers.set('cookie', request.headers.cookie);
  }
  return operations.run(() => sessions.resolveSession(headers));
}

/**
 * For work that outlives the guard: a fresh look at the session that opened the request.
 * The owner tag binds user and session, so a different session of the same user is `changed`.
 */
export function recheckSession(
  sessions: SessionService,
  operations: AuthOperations,
  request: AuthenticatedRequest,
): () => Promise<'current' | 'changed' | 'unauthenticated' | 'unavailable'> {
  const { id, ownerTag } = request.user;
  return async () => {
    const now = await lookupSession(sessions, operations, request);
    if (now.status !== 'authenticated') {
      return now.status;
    }
    return now.user.id === id && now.user.ownerTag === ownerTag
      ? 'current'
      : 'changed';
  };
}

/** The same look, for a response stream that only needs yes or no. */
export function sessionStillCurrent(
  sessions: SessionService,
  operations: AuthOperations,
  request: AuthenticatedRequest,
): () => Promise<boolean> {
  const recheck = recheckSession(sessions, operations, request);
  return async () => (await recheck()) === 'current';
}

/**
 * The global, fail-closed session check: only a verified, database-backed session reaches a
 * handler, unless the route is marked {@link Public}.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    private readonly operations: AuthOperations,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const resolution = await traceOperation('auth.verify_session', () =>
      lookupSession(this.sessions, this.operations, request),
    );
    if (resolution.status === 'unavailable') {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    if (resolution.status !== 'authenticated') {
      throw new UnauthorizedException();
    }
    Object.assign(request, { user: resolution.user });
    return true;
  }
}
