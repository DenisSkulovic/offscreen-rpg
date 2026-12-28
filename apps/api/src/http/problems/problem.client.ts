import { STATUS_CODES } from 'node:http';
import { Logger as NestCommonLogger } from '@nestjs/common';
import type { Logger } from '@offscreen/observability';
import type { Request, Response } from 'express';
import { classifyProblem, type Problem } from './problem.rules.js';
import { RefusalError } from './refusal.errors.js';
import { RETRY_AFTER_SECONDS } from './refusal.rules.js';

/** The form of the id `assignRequestId` generates; any other value is neither logged nor sent. */
const REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const fallbackLogger = new NestCommonLogger('ProblemDetails');

/** GitHub sends the browser here, so a person reads the answer: a page of ours, not a problem body. */
const SIGN_IN_CALLBACK = '/api/auth/callback/github';
/** The Web application's sign-in page with its failure notice, on the same origin as the callback. */
const SIGN_IN_FAILED = '/sign-in?error=signin';

/**
 * The one error renderer of `/api`: RFC 9457 Problem Details with a stable `code` and nothing
 * taken from the error's text. Also used by the raw Better Auth mount, which Nest filters do not
 * reach; that mount writes nothing before its handler settles, so a failure carries no auth header.
 */
export class ProblemClient {
  constructor(private readonly logger?: Logger) {}

  send(exception: unknown, request: Request, response: Response): void {
    const problem = classifyProblem(exception);
    this.logServerFailure(problem, request.id);
    // A stream already under way closes with no diagnostic payload.
    if (response.headersSent) {
      response.end();
      return;
    }
    if (request.method === 'GET' && request.path === SIGN_IN_CALLBACK) {
      response.redirect(302, SIGN_IN_FAILED);
      return;
    }
    const retryAfter = RETRY_AFTER_SECONDS[problem.code];
    // A limiter that knows the exact wait has already set it.
    if (retryAfter !== undefined && !response.hasHeader('Retry-After')) {
      response.setHeader('Retry-After', String(retryAfter));
    }
    response
      .status(problem.status)
      .type('application/problem+json')
      .send(
        JSON.stringify({
          type: 'about:blank',
          title: STATUS_CODES[problem.status],
          status: problem.status,
          code: problem.code,
          ...(typeof request.id === 'string' &&
            REQUEST_ID.test(request.id) && { requestId: request.id }),
          ...(exception instanceof RefusalError && exception.extra),
        }),
      );
  }

  /** Records a 5xx by its classification only; nothing from the error or the request. */
  private logServerFailure(
    { code, status }: Problem,
    requestId: unknown,
  ): void {
    const { logger } = this;
    if (!logger) {
      if (code === 'internal_error') {
        fallbackLogger.error('unhandled request error');
      }
      return;
    }
    if (status < 500) {
      return;
    }
    logger.error(
      {
        code,
        status,
        ...(typeof requestId === 'string' &&
          REQUEST_ID.test(requestId) && { requestId }),
      },
      'request exception',
    );
  }
}
