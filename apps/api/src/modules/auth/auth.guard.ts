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
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return true;
    }
    const request = context.switchToHttp().getRequest<Request>();
    const resolution = await this.operations.traceOperation(
      'auth.verify_session',
      () => this.checks.lookUp(request),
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
