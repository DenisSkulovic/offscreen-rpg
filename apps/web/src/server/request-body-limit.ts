import 'server-only';
import { subscribe } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import {
  IncomingMessage,
  ServerResponse,
  type IncomingHttpHeaders,
} from 'node:http';
import { REQUEST_BODY_LIMIT_BYTES } from '../config/request-body-limit';
import { SECURITY_HEADERS } from '../config/security-headers';

/**
 * Policy (WEB-93): how long a body may take to arrive whole. Node's own limit on a request is
 * five minutes, and its check of it runs twice a minute.
 */
const BODY_DEADLINE_MS = 10_000;

const REFUSAL_HEADERS = {
  ...Object.fromEntries(SECURITY_HEADERS.map((h) => [h.key, h.value])),
  // Closing ends the upload; Node would otherwise read all of it to reuse the connection.
  connection: 'close',
  'content-length': '0',
};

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

/** Ends the connection of a body still on its way at the deadline (WEB-93). */
function awaitBody(request: IncomingMessage): void {
  if (Number(request.headers['content-length'] ?? 0) > 0) {
    const deadline = setTimeout(() => {
      // Node sets `complete` once the whole message has arrived, whether or not it was read.
      if (!request.complete) {
        request.socket.destroy();
      }
    }, BODY_DEADLINE_MS).unref();
    request.once('close', () => {
      clearTimeout(deadline);
    });
  }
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
        response.writeHead(status, REFUSAL_HEADERS).end();
        return true;
      }
      awaitBody(request);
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
 * Refuses long bodies before Next reads them (WEB-90), and drops late ones (WEB-93): Next keeps a
 * body in memory before any route runs, and prints the address of one over its own limit. It offers
 * no hook that runs earlier, hence Node's channel, published just before the server emits
 * `request`. Call once.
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
