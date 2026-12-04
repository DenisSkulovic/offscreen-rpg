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

/** Fail-closed session check: only a verified, database-backed session reaches a handler. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly operations: AuthOperations,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    // Only the cookie crosses into the SDK; no other caller header can influence the lookup.
    const headers = new Headers();
    if (request.headers.cookie) headers.set('cookie', request.headers.cookie);
    const resolution = await this.operations.run(() =>
      resolveSession(this.auth, headers),
    );
    if (resolution.status === 'unavailable') {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    if (resolution.status !== 'authenticated') throw new UnauthorizedException();
    (request as AuthenticatedRequest).user = resolution.user;
    return true;
  }
}
