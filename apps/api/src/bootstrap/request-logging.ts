import { randomUUID } from 'node:crypto';
import type { Logger } from '@offscreen/observability';
import { pinoHttp } from 'pino-http';

/**
 * One safe completion record per request: server-generated id, method, status and
 * duration. Never the URL, query, headers, body, cookies or error detail.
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
    customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'error' : 'info'),
    customSuccessMessage: () => 'request completed',
    customErrorMessage: () => 'request failed',
    customSuccessObject: (req, res, value) => ({
      requestId: req.id,
      responseTime: value.responseTime,
      method: req.method,
      status: res.statusCode,
    }),
    customErrorObject: (req, res, _error, value) => ({
      requestId: req.id,
      responseTime: value.responseTime,
      method: req.method,
      status: res.statusCode,
    }),
  });
}
