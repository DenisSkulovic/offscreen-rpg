import type { NestMiddleware } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import type { ProblemClient } from '../problems/problem.client.js';
import { RefusalError } from '../problems/refusal.errors.js';
import { RATE_LIMITS, addressOf } from './rate-limit.rules.js';

/** The per-address limit of the raw Better Auth mount, which Nest guards do not reach. */
export class AuthRateLimitMiddleware implements NestMiddleware<
  Request,
  Response
> {
  constructor(
    private readonly storage: ThrottlerStorage,
    private readonly problems: ProblemClient,
  ) {}

  use(request: Request, response: Response, next: NextFunction): void {
    const { windowMs, authPerAddress } = RATE_LIMITS;
    this.storage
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
        const refusal = new RefusalError('rate_limited');
        this.problems.send(refusal, request, response);
      }, next);
  }
}
