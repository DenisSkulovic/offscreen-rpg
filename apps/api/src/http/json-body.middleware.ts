import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { BILLING_WEBHOOK_PATH } from './origin.middleware.js';
import type { ProblemClient } from './problems/problem.client.js';
import { RefusalError } from './problems/refusal.errors.js';

/**
 * API-12: a JSON route takes an `application/json` body or none; the parsers refuse an encoded one.
 * `Content-Length: 0` is what a browser sends for no body. Mounted under `/api`.
 */
export class JsonBodyMiddleware implements NestMiddleware<Request, Response> {
  constructor(private readonly problems: ProblemClient) {}

  use(request: Request, response: Response, next: NextFunction): void {
    // The auth routes and the raw webhook keep their own parsers.
    if (
      request.path.startsWith('/auth/') ||
      request.path === BILLING_WEBHOOK_PATH ||
      this.isAdmitted(request)
    ) {
      next();
      return;
    }
    const refusal = new RefusalError('unsupported_media_type');
    this.problems.send(refusal, request, response);
  }

  private isAdmitted(request: Request): boolean {
    const sent =
      request.headers['transfer-encoding'] !== undefined ||
      Number(request.headers['content-length'] ?? 0) > 0;
    return !sent || request.is('application/json') === 'application/json';
  }
}
