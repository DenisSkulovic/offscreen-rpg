import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from '@offscreen/observability';
import { pinoHttp } from 'pino-http';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

/** The response never finished: the connection or the response stream ended first. */
const isAborted = (res: ServerResponse) => !res.writableFinished;

/**
 * The only fields of a completion record; a value outside its bounds is omitted.
 * An aborted response has a status only if its headers were sent.
 */
function completionFields(
  req: IncomingMessage,
  res: ServerResponse,
  value: { responseTime?: unknown },
) {
  const { id } = req;
  const { statusCode } = res;
  const { responseTime } = value;
  return {
    requestId: typeof id === 'string' && UUID.test(id) ? id : undefined,
    responseTime:
      typeof responseTime === 'number' &&
      Number.isFinite(responseTime) &&
      responseTime >= 0
        ? responseTime
        : undefined,
    method: METHODS.has(req.method ?? '') ? req.method : 'OTHER',
    status:
      // Before the headers are sent, `statusCode` is Node's default, not a response.
      (!isAborted(res) || res.headersSent) &&
      Number.isInteger(statusCode) &&
      statusCode >= 100 &&
      statusCode <= 599
        ? statusCode
        : undefined,
  };
}

/**
 * One safe terminal record per request: server-generated id, method, status and
 * duration. A response that never finished is `request aborted` at info, because a
 * client leaving is not by itself a server fault. Never the URL, query, headers,
 * body, cookies or error detail.
 * Installed on the Express instance before Nest's own middleware so early refusals,
 * 404s and aborted requests are covered.
 */
export function requestLogging(logger: Logger) {
  return pinoHttp({
    logger,
    genReqId: () => randomUUID(),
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
    customSuccessObject: (req, res, value) => completionFields(req, res, value),
    customErrorObject: (req, res, _error, value) =>
      completionFields(req, res, value),
  });
}
