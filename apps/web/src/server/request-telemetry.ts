import { subscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import {
  context,
  createContextKey,
  metrics,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
  type Histogram,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import type { Logger } from '@offscreen/observability';
import { routeOf } from '../telemetry/routes';

/** The standard HTTP server duration boundaries, in seconds. */
const BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];
const METHODS = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

/** What `onRequestError` learns about a request while it is served. */
interface Failure {
  errorClass?: string;
  reference?: string;
}
const FAILURE = createContextKey('offscreen.web.request-failure');

interface ObservedRequest {
  readonly started: number;
  readonly method: string;
  readonly route: string | undefined;
  readonly span: Span;
  readonly context: Context;
  readonly failure: Failure;
}

interface Instruments {
  readonly duration: Histogram;
  readonly tracer: Tracer;
  readonly logger: Logger;
}

/**
 * Not Web's pages or route handlers (WEB-40): Next's static assets and image optimizer, and the
 * API, which development forwards through this server and which observes itself.
 */
const isUnobserved = (pathname: string) =>
  /^\/(_next\/(static|image)|api)(\/|$)/.test(pathname);

/** A new trace for the request, never the browser's: Web's server span is its root. */
function startRequest(
  tracer: Tracer,
  message: IncomingMessage,
): ObservedRequest | undefined {
  const pathname = (message.url ?? '/').split('?')[0] ?? '/';
  if (isUnobserved(pathname)) {
    return undefined;
  }
  const method =
    message.method !== undefined && METHODS.has(message.method)
      ? message.method
      : '_OTHER';
  const route = routeOf(pathname);
  const name = method === '_OTHER' ? 'HTTP' : method;
  const span = tracer.startSpan(
    route === undefined ? name : `${name} ${route}`,
    {
      kind: SpanKind.SERVER,
      attributes: {
        'http.request.method': method,
        ...(route !== undefined && { 'http.route': route }),
      },
    },
    ROOT_CONTEXT,
  );
  const failure: Failure = {};
  return {
    started: performance.now(),
    method,
    route,
    span,
    context: trace.setSpan(ROOT_CONTEXT, span).setValue(FAILURE, failure),
    failure,
  };
}

/** One duration, the span's end and, for a failure, one record inside the request's trace. */
function endRequest(
  { duration, logger }: Instruments,
  request: ObservedRequest,
  response: ServerResponse,
): void {
  const status = response.headersSent ? response.statusCode : undefined;
  const aborted = !response.writableFinished;
  const outcome = aborted ? 'aborted' : 'completed';
  const { method, route, span, failure } = request;
  duration.record((performance.now() - request.started) / 1000, {
    'http.request.method': method,
    ...(status !== undefined && { 'http.response.status_code': status }),
    'offscreen.http.outcome': outcome,
    ...(route !== undefined && { 'http.route': route }),
  });
  span.setAttributes({
    ...(status !== undefined && { 'http.response.status_code': status }),
    'offscreen.http.outcome': outcome,
  });
  if (aborted || failure.errorClass !== undefined || (status ?? 0) >= 500) {
    span.setStatus({ code: SpanStatusCode.ERROR });
    context.with(request.context, () => {
      logger.error(
        {
          method,
          ...(route !== undefined && { route }),
          ...(status !== undefined && { status }),
          ...failure,
        },
        aborted ? 'request aborted' : 'request failed',
      );
    });
  }
  span.end();
}

const contexts = new WeakMap<IncomingMessage, Context>();
const wrapped = new WeakSet<Server>();

/**
 * Runs the server's `request` listeners, and so all of Next's work for a request, inside that
 * request's context. Node publishes `http.server.request.start` just before it emits `request`.
 */
function runRequestsInContext(server: Server): void {
  if (wrapped.has(server)) {
    return;
  }
  wrapped.add(server);
  const emit = server.emit.bind(server) as (
    event: string | symbol,
    ...args: unknown[]
  ) => boolean;
  server.emit = ((event: string | symbol, ...args: unknown[]) => {
    const requestContext =
      event === 'request'
        ? contexts.get(args[0] as IncomingMessage)
        : undefined;
    return requestContext
      ? context.with(requestContext, () => emit(event, ...args))
      : emit(event, ...args);
  }) as Server['emit'];
}

/**
 * Observes each request Web's HTTP server receives (WEB-40 to WEB-42): one duration by method,
 * route template, status and outcome; one new trace whose server span is the parent of
 * everything Next and `fetch` do for it; and one log record if it failed. The URL is read only to
 * find the route template. Next offers no hook around a whole request, hence Node's channel.
 * Call once, after telemetry has started; with telemetry off it records nothing.
 */
export function observeRequests(logger: Logger): void {
  const instruments: Instruments = {
    duration: metrics
      .getMeter('offscreen.http')
      .createHistogram('http.server.request.duration', {
        unit: 's',
        advice: { explicitBucketBoundaries: BOUNDARIES },
      }),
    tracer: trace.getTracer('offscreen.http'),
    logger,
  };
  subscribe('http.server.request.start', (published) => {
    const { request, response, server } = published as {
      request: IncomingMessage;
      response: ServerResponse;
      server: Server;
    };
    try {
      const observed = startRequest(instruments.tracer, request);
      if (!observed) {
        return;
      }
      let ended = false;
      const end = () => {
        if (!ended) {
          ended = true;
          try {
            endRequest(instruments, observed, response);
          } catch {
            // A telemetry fault never reaches the response.
          }
        }
      };
      response.once('finish', end);
      response.once('close', end);
      contexts.set(request, observed.context);
      runRequestsInContext(server);
    } catch {
      // Unobserved, never disturbed.
    }
  });
}

/**
 * Next's `onRequestError` (instrumentation.ts): keeps the error's name and the reference the
 * error page shows (its digest) for the request's failure record (WEB-42, WEB-43). Never the
 * error's message or stack.
 */
export function recordRequestError(error: unknown): void {
  const failure = context.active().getValue(FAILURE) as Failure | undefined;
  if (!failure) {
    return;
  }
  failure.errorClass = error instanceof Error ? error.name : typeof error;
  const digest = (error as { digest?: unknown } | null)?.digest;
  if (typeof digest === 'string') {
    failure.reference = digest;
  }
}
