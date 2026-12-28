import { HttpException } from '@nestjs/common';
import { readDatabaseFailure } from '@offscreen/db';
import { AuthorityDenied } from '@offscreen/stories';
import { CodecBusyError } from '@offscreen/text-versioning';
import {
  REFUSAL_STATUS,
  isRefusalCode,
  type RefusalCode,
} from './refusal.rules.js';

export type Problem = Readonly<{ status: number; code: RefusalCode }>;

interface ThrownFields {
  code?: unknown;
  status?: unknown;
  type?: unknown;
  expose?: unknown;
}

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

function fromHttpException(exception: HttpException): Problem {
  const body = exception.getResponse();
  const code =
    typeof body === 'object' ? (body as { code?: unknown }).code : undefined;
  return isRefusalCode(code)
    ? refusal(code)
    : fromStatus(exception.getStatus());
}

function fromErrorClass(exception: object): Problem | undefined {
  // Concealment: a denied membership and a missing resource are one body.
  if (exception instanceof AuthorityDenied) {
    return refusal('not_available');
  }
  return exception instanceof CodecBusyError
    ? refusal('content_busy')
    : undefined;
}

function fromOwnCode(error: ThrownFields): Problem | undefined {
  if (error.status === 'commitUnknown') {
    return refusal('outcome_unknown');
  }
  return isRefusalCode(error.code) ? refusal(error.code) : undefined;
}

/** No connection could be had (API-102); an earlier step of the request may have been stored. */
function fromDatabase(exception: object): Problem | undefined {
  return readDatabaseFailure(exception)?.kind === 'no_connection'
    ? refusal('unavailable')
    : undefined;
}

/** body-parser's own client errors (size, encoding, charset, aborted read). */
function fromBodyParser({
  expose,
  type,
  status,
}: ThrownFields): Problem | undefined {
  if (expose !== true || typeof type !== 'string') {
    return undefined;
  }
  return typeof status === 'number' && status >= 400 && status < 500
    ? fromStatus(status)
    : undefined;
}

/** Reads only `code`, `status`, `name` and the framework status; never a message. */
export function classifyProblem(exception: unknown): Problem {
  if (exception instanceof HttpException) {
    return fromHttpException(exception);
  }
  if (typeof exception !== 'object' || exception === null) {
    return refusal('internal_error');
  }
  return (
    fromErrorClass(exception) ??
    fromOwnCode(exception) ??
    fromDatabase(exception) ??
    fromBodyParser(exception) ??
    refusal('internal_error')
  );
}
