import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from '@offscreen/observability';
import { pinoHttp } from 'pino-http';
import {
  isAborted,
  knownMethod,
  knownRoute,
  sentStatus,
} from './request-outcome.rules.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The only fields of a completion record; a value outside its bounds is omitted. */
function completionFields(
  req: IncomingMessage,
  res: ServerResponse,
  value: { responseTime?: unknown },
) {
  const { id } = req;
  const { responseTime } = value;
  return {
    requestId: typeof id === 'string' && UUID.test(id) ? id : undefined,
    responseTime:
      typeof responseTime === 'number' &&
      Number.isFinite(responseTime) &&
      responseTime >= 0
        ? responseTime
        : undefined,
    method: knownMethod(req) ?? 'OTHER',
    status: sentStatus(res),
    route: knownRoute(req),
  };
}

/**
 * One safe terminal record per request: server-generated id, method, status, duration and
 * the matched route template if it is a listed one. A response that never finished is
 * `request aborted` at info, because a client leaving is not by itself a server fault.
 * Never the URL, query, headers, body, cookies or error detail.
 * Installed on the Express instance before Nest's own middleware so early refusals,
 * 404s and aborted requests are covered.
 */
export function requestLogging(logger: Logger) {
  return pinoHttp({
    logger,
    // The id `assignRequestId` gave the request.
    genReqId: (req) => req.id,
    serializers: {
      req: () => undefined,
      res: () => undefined,
      err: () => undefined,
    },
    customLogLevel: (_req, res) =>
      !isAborted(res) && res.statusCode >= 500 ? 'error' : 'info',
    customSuccessMessage: (_req, res) =>
      isAborted(res) ? 'request aborted' : 'request completed',
    customErrorMessage: (_req, res) =>
      isAborted(res) ? 'request aborted' : 'request failed',
    customSuccessObject: (req, res, value: { responseTime?: unknown }) =>
      completionFields(req, res, value),
    customErrorObject: (req, res, _error, value: { responseTime?: unknown }) =>
      completionFields(req, res, value),
  });
}
