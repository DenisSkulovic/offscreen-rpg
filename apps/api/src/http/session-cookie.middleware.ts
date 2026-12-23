import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { ProblemClient } from './problems/problem.client.js';
import { RefusalError } from './problems/refusal.errors.js';

/** API-13: a larger body is read only for a caller that presents a session cookie. */
export class SessionCookieMiddleware implements NestMiddleware<
  Request,
  Response
> {
  constructor(private readonly problems: ProblemClient) {}

  use(request: Request, response: Response, next: NextFunction): void {
    if (request.headers.cookie?.includes('session_token=')) {
      next();
      return;
    }
    const refusal = new RefusalError('unauthenticated');
    this.problems.send(refusal, request, response);
  }
}
