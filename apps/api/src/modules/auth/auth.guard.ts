import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { resolveSession, type Auth } from '@offscreen/authn';
import type { CurrentUser } from '@offscreen/authn/schemas';
import { AuthOperations } from './auth-operations.js';

export const AUTH = Symbol('AUTH');

export type AuthenticatedRequest = Request & { user: CurrentUser };

/** Only the cookie crosses into the SDK; no other caller header can influence the lookup. */
function lookupSession(
  auth: Auth,
  operations: AuthOperations,
  request: Request,
) {
  const headers = new Headers();
  if (request.headers.cookie) headers.set('cookie', request.headers.cookie);
  return operations.run(() => resolveSession(auth, headers));
}

/**
 * For a response that outlives the guard: whether the session that opened it is still current.
 * The owner tag binds user and session, so a different session of the same user does not pass.
 */
export function sessionStillCurrent(
  auth: Auth,
  operations: AuthOperations,
  request: AuthenticatedRequest,
): () => Promise<boolean> {
  const { id, ownerTag } = request.user;
  return async () => {
    const now = await lookupSession(auth, operations, request);
    return (
      now.status === 'authenticated' &&
      now.user.id === id &&
      now.user.ownerTag === ownerTag
    );
  };
}

/** Fail-closed session check: only a verified, database-backed session reaches a handler. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly operations: AuthOperations,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const resolution = await lookupSession(this.auth, this.operations, request);
    if (resolution.status === 'unavailable') {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    if (resolution.status !== 'authenticated')
      throw new UnauthorizedException();
    (request as AuthenticatedRequest).user = resolution.user;
    return true;
  }
}
