import {
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Auth } from './auth.js';
import { AuthOperations } from './auth-operations.js';

export const AUTH = Symbol('AUTH');

export type AuthenticatedUser = Readonly<{
  id: string;
  name: string;
  email: string;
}>;

export interface IdentityResolver {
  requireUser(headers: Request['headers']): Promise<AuthenticatedUser>;
}

@Injectable()
export class IdentityService implements IdentityResolver {
  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly operations: AuthOperations,
  ) {}

  async requireUser(headers: Request['headers']) {
    const session = await this.operations
      .run(() =>
        this.auth.api.getSession({
          headers: fromNodeHeaders(headers),
          query: { disableRefresh: true },
        }),
      )
      .catch((error: unknown) => {
        if (error instanceof ServiceUnavailableException) throw error;
        throw new ServiceUnavailableException('Identity service unavailable');
      });
    if (!session) throw new UnauthorizedException();
    return {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    };
  }
}
