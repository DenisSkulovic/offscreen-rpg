import type { CanActivate, ExecutionContext } from '@nestjs/common';
import {
  applyDecorators,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiSecurity } from '@nestjs/swagger';
import type { Request } from 'express';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import {
  SessionCheckService,
  type AuthenticatedRequest,
} from './session-check.service.js';

const IS_PUBLIC = 'offscreen:public';

/** Opens a route or controller to callers without a session; every other route needs one. */
export const Public = () =>
  applyDecorators(SetMetadata(IS_PUBLIC, true), ApiSecurity({}));

const CLOSED_ALLOWED = 'offscreen:closed-account';

/** Opens a route or controller to the session of a closed account too (API-131). */
export const ClosedAccountAllowed = () => SetMetadata(CLOSED_ALLOWED, true);

export type { AuthenticatedRequest };

/**
 * The global, fail-closed session check: only a verified, database-backed session reaches a
 * handler, unless the route is marked {@link Public}.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly checks: SessionCheckService,
    private readonly reflector: Reflector,
    private readonly operations: OperationTraceClient,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.isMarked(IS_PUBLIC, context)) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const resolution = await this.operations.traceOperation(
      'auth.verify_session',
      () => this.checks.lookUp(request),
    );
    if (resolution.kind === 'unavailable') {
      throw new ServiceUnavailableException('Identity service unavailable');
    }
    if (resolution.kind === 'authenticated') {
      Object.assign(request, { user: resolution.user });
      return true;
    }
    if (
      resolution.kind === 'closed' &&
      this.isMarked(CLOSED_ALLOWED, context)
    ) {
      const { user, sessionId, closedAt, restorableUntil } = resolution;
      Object.assign(request, {
        user,
        closure: { sessionId, closedAt, restorableUntil },
      });
      return true;
    }
    throw new UnauthorizedException();
  }

  private isMarked(mark: string, context: ExecutionContext): boolean {
    return this.reflector.getAllAndOverride<boolean>(mark, [
      context.getHandler(),
      context.getClass(),
    ]);
  }
}
