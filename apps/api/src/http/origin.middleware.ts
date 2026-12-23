import type { NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { ProblemClient } from './problems/problem.client.js';
import { RefusalError } from './problems/refusal.errors.js';

export const BILLING_WEBHOOK_PATH = '/billing/webhook';

/** What every `/api` request passes first; mounted under `/api`, so paths are relative to it. */
export class OriginMiddleware implements NestMiddleware<Request, Response> {
  constructor(
    private readonly origin: string,
    private readonly problems: ProblemClient,
  ) {}

  use(request: Request, response: Response, next: NextFunction): void {
    // Express answers HEAD from GET routes; no operation is admitted for it.
    if (request.method === 'HEAD') {
      response.status(404).end();
      return;
    }
    // The address through the trusted proxy hops only (`trust proxy`).
    request.headers['x-offscreen-client-ip'] = request.ip ?? '127.0.0.1';
    response.setHeader('Cache-Control', 'no-store');
    if (this.isForeignChange(request)) {
      const refusal = new RefusalError('invalid_origin');
      this.problems.send(refusal, request, response);
      return;
    }
    next();
  }

  private isForeignChange(request: Request): boolean {
    return (
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
      !request.path.startsWith('/auth/') &&
      // Stripe sends no Origin; its signature authenticates the webhook (API-77).
      request.path !== BILLING_WEBHOOK_PATH &&
      request.headers.origin !== this.origin
    );
  }
}
