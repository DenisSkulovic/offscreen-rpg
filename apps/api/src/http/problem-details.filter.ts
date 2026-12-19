import { STATUS_CODES } from 'node:http';
import {
  Catch,
  HttpException,
  Logger as NestCommonLogger,
  type ArgumentsHost,
  type HttpServer,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { AuthorityDenied } from '@offscreen/stories';
import type { Logger } from '@offscreen/observability';
import { AuditUnavailable } from '@offscreen/story-play/inspection';
import { CodecBusyError } from '@offscreen/text-versioning';
import { PlayerStreamLimitError } from '@offscreen/story-play/progress';
import {
  StoryPlayOutcomeUnknown,
  StoryPlayUnavailable,
  SubscriptionLimitReached,
} from '@offscreen/story-play/renewal';
import type { Request, Response } from 'express';
import {
  REFUSAL_STATUS,
  RETRY_AFTER_SECONDS,
  RefusalError,
  isRefusalCode,
  type RefusalCode,
} from './refusal-codes.js';

type Problem = Readonly<{ status: number; code: RefusalCode }>;

/** The form of the id `assignRequestId` generates; any other value is neither logged nor sent. */
const REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
  if (exception instanceof AuthorityDenied) {
    return refusal('not_available');
  }
  if (exception instanceof AuditUnavailable) {
    return refusal('not_available');
  }
  if (
    exception instanceof PlayerStreamLimitError ||
    exception instanceof SubscriptionLimitReached
  ) {
    return refusal('rate_limited');
  }
  if (exception instanceof StoryPlayUnavailable) {
    return refusal('unavailable');
  }
  if (exception instanceof StoryPlayOutcomeUnknown) {
    return refusal('outcome_unknown');
  }
  if (exception instanceof CodecBusyError) {
    return refusal('content_busy');
  }
  if (error.status === 'commitUnknown') {
    return refusal('outcome_unknown');
  }
  if (isRefusalCode(error.code)) {
    return refusal(error.code);
  }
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

const fallbackLogger = new NestCommonLogger('ProblemDetails');

/**
 * The one error renderer of `/api`: RFC 9457 Problem Details with a stable `code` and nothing
 * taken from the error's text. Also used by the raw Better Auth mount, which Nest filters do not
 * reach; that mount writes nothing before its handler settles, so a failure carries no auth header.
 */
export function sendProblem(
  exception: unknown,
  request: Request,
  response: Response,
  logger?: Logger,
): void {
  const problem = classify(exception);
  logServerFailure(problem, request.id, logger);
  // A stream already under way closes with no diagnostic payload.
  if (response.headersSent) {
    response.end();
    return;
  }
  const until =
    exception instanceof RefusalError ? exception.extra?.until : undefined;
  const retryAfter =
    until === undefined
      ? RETRY_AFTER_SECONDS[problem.code]
      : Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 1000));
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
function logServerFailure(
  { code, status }: Problem,
  requestId: unknown,
  logger: Logger | undefined,
): void {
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

/** Renders every `/api` exception with {@link sendProblem}; routes outside `/api` (health) keep Nest's native bodies. */
@Catch()
export class ProblemDetailsFilter extends BaseExceptionFilter {
  constructor(
    applicationRef: HttpServer,
    private readonly logger?: Logger,
  ) {
    super(applicationRef);
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    if (!request.originalUrl.startsWith('/api/')) {
      super.catch(exception, host);
      return;
    }
    sendProblem(exception, request, http.getResponse<Response>(), this.logger);
  }
}
