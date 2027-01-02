import 'server-only';
import { subscribe } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import {
  IncomingMessage,
  ServerResponse,
  type IncomingHttpHeaders,
} from 'node:http';
import { REQUEST_BODY_LIMIT_BYTES } from '../config/request-body-limit';

/** The status that refuses a request for its body, by what it declares (WEB-90). */
export function refusalOfBody(
  headers: IncomingHttpHeaders,
): 411 | 413 | undefined {
  if (headers['transfer-encoding'] !== undefined) {
    return 411;
  }
  return Number(headers['content-length'] ?? 0) > REQUEST_BODY_LIMIT_BYTES
    ? 413
    : undefined;
}

/** Answers a refused request in place of the server's `request` listeners, which are Next's. */
function guard(server: EventEmitter): void {
  const emit = server.emit.bind(server);
  server.emit = (event: string | symbol, ...args: unknown[]) => {
    const [request, response] = args;
    if (
      event === 'request' &&
      request instanceof IncomingMessage &&
      response instanceof ServerResponse
    ) {
      const status = refusalOfBody(request.headers);
      if (status !== undefined) {
        // Closing ends the upload; Node would otherwise read all of it to reuse the connection.
        response
          .writeHead(status, { connection: 'close', 'content-length': '0' })
          .end();
        return true;
      }
    }
    return emit(event, ...args);
  };
}

function isRequestStart(
  published: unknown,
): published is { server: EventEmitter } {
  return (
    typeof published === 'object' &&
    published !== null &&
    'server' in published &&
    published.server instanceof EventEmitter
  );
}

/**
 * Refuses long bodies before Next reads them (WEB-90): Next keeps a body in memory before any
 * route runs, and prints the address of one over its own limit. Next offers no hook that runs
 * earlier, hence Node's channel, published just before the server emits `request`. Call once.
 */
export function limitRequestBodies(): void {
  const guarded = new WeakSet<EventEmitter>();
  subscribe('http.server.request.start', (published) => {
    if (isRequestStart(published) && !guarded.has(published.server)) {
      guarded.add(published.server);
      guard(published.server);
    }
  });
}
