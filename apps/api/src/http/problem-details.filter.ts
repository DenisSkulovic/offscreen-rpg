import { STATUS_CODES } from 'node:http';
import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { AuthorityDenied } from '@offscreen/stories';
import { AuditUnavailable } from '@offscreen/story-play/inspection';
import { CodecBusyError } from '@offscreen/text-versioning';
import { PlayerStreamLimitError } from '@offscreen/story-play/progress';
import type { Request, Response } from 'express';
import {
  REFUSAL_STATUS,
  RETRY_AFTER_SECONDS,
  RefusalError,
  isRefusalCode,
  type RefusalCode,
} from './refusal-codes.js';

type Problem = Readonly<{ status: number; code: RefusalCode }>;

const BY_STATUS: Partial<Record<number, RefusalCode>> = {
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_available',
  413: 'body_too_large',
  415: 'unsupported_media_type',
  429: 'rate_limited',
  503: 'unavailable',
};

const refusal = (code: RefusalCode): Problem => ({
  status: REFUSAL_STATUS[code],
  code,
});

const fromStatus = (status: number): Problem => ({
  status,
  code:
    BY_STATUS[status] ?? (status < 500 ? 'invalid_request' : 'internal_error'),
});

/** Reads only `code`, `status`, `name` and the framework status; never a message. */
function classify(exception: unknown): Problem {
  if (exception instanceof HttpException) {
    const body = exception.getResponse();
    const code =
      typeof body === 'object' ? (body as { code?: unknown }).code : undefined;
    return isRefusalCode(code)
      ? refusal(code)
      : fromStatus(exception.getStatus());
  }
  if (typeof exception !== 'object' || exception === null) {
    return refusal('internal_error');
  }
  const error = exception as {
    code?: unknown;
    status?: unknown;
    type?: unknown;
    expose?: unknown;
  };
  // Concealment: a denied membership and a missing resource are one body.
  if (exception instanceof AuthorityDenied) return refusal('not_available');
  if (exception instanceof AuditUnavailable) return refusal('not_available');
  if (exception instanceof PlayerStreamLimitError) {
    return refusal('rate_limited');
  }
  if (exception instanceof CodecBusyError) return refusal('content_busy');
  if (error.status === 'commitUnknown') return refusal('outcome_unknown');
  if (isRefusalCode(error.code)) return refusal(error.code);
  // body-parser's own client errors (size, encoding, charset, aborted read).
  if (
    error.expose === true &&
    typeof error.type === 'string' &&
    typeof error.status === 'number' &&
    error.status >= 400 &&
    error.status < 500
  ) {
    return fromStatus(error.status);
  }
  return refusal('internal_error');
}

/**
 * The one error renderer of `/api`: RFC 9457 Problem Details with a stable `code` and nothing
 * taken from the error's text. Routes outside `/api` (health) keep Nest's native bodies.
 */
@Catch()
export class ProblemDetailsFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  override catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    if (!http.getRequest<Request>().originalUrl.startsWith('/api/')) {
      super.catch(exception, host);
      return;
    }
    const problem = classify(exception);
    if (problem.code === 'internal_error') {
      this.logger.error('unhandled request error');
    }
    const response = http.getResponse<Response>();
    // A stream already under way closes with no diagnostic payload.
    if (response.headersSent) {
      response.end();
      return;
    }
    const retryAfter = RETRY_AFTER_SECONDS[problem.code];
    if (retryAfter !== undefined) {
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
          ...(problem.code === 'launch_unknown' &&
            exception instanceof RefusalError && {
              certainAfter: exception.certainAfter,
            }),
        }),
      );
  }
}
