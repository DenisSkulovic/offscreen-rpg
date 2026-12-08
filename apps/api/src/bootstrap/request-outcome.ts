// How a finished or abandoned request is described, shared by the request log and the
// request metric so that the two cannot disagree.
import type { IncomingMessage, ServerResponse } from 'node:http';

const METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

/** The method if it is one of the known ones; each signal names the rest its own way. */
export const knownMethod = (req: IncomingMessage) =>
  METHODS.has(req.method ?? '') ? req.method : undefined;

/** The response never finished: the connection or the response stream ended first. */
export const isAborted = (res: ServerResponse) => !res.writableFinished;

/** The status sent to the client. An aborted response has one only if its headers were sent. */
export function sentStatus(res: ServerResponse): number | undefined {
  // Before the headers are sent, `statusCode` is Node's default, not a response.
  if (isAborted(res) && !res.headersSent) return undefined;
  const { statusCode } = res;
  return Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599
    ? statusCode
    : undefined;
}
