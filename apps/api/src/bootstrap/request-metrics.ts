import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  context,
  metrics,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import {
  isAborted,
  knownMethod,
  knownRoute,
  requestSpanName,
  sentStatus,
} from './request-outcome.js';

/** The standard HTTP server duration boundaries, in seconds. */
const BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

/**
 * The request's span, joined to the request's W3C `traceparent`, and the context that carries it.
 * Only Web's server sets it: the release route and Web's development forwarding remove it from
 * browser requests (WEB-55). `tracestate` and `baggage` are never read: they carry caller data.
 */
function startRequestSpan(
  tracer: Tracer,
  method: string,
  headers: IncomingMessage['headers'],
) {
  try {
    const { traceparent } = headers;
    const parent = propagation.extract(
      ROOT_CONTEXT,
      typeof traceparent === 'string' ? { traceparent } : {},
    );
    const span = tracer.startSpan(
      requestSpanName(method),
      {
        kind: SpanKind.SERVER,
        attributes: { 'http.request.method': method },
      },
      parent,
    );
    return { span, requestContext: trace.setSpan(parent, span) };
  } catch {
    return undefined;
  }
}

/**
 * Makes listeners added to the response from now on run inside the request's context. An
 * abandoned response closes from the socket, where that context would otherwise be lost.
 */
function bindResponse(requestContext: Context, res: ServerResponse) {
  try {
    context.bind(requestContext, res);
  } catch {
    // Without it only the records of that close lose their trace IDs.
  }
}

/** Runs the rest of the middleware inside the request's context. */
function nextWithin(requestContext: Context, next: () => void) {
  const state = { passedOn: false };
  try {
    context.with(requestContext, () => {
      state.passedOn = true;
      next();
    });
  } catch (error) {
    // A failure of the application is not ours to handle.
    if (state.passedOn) {
      throw error;
    }
    next();
  }
}

function endRequestSpan(
  span: Span,
  method: string,
  route: string | undefined,
  status: number | undefined,
  outcome: 'completed' | 'aborted',
) {
  span.updateName(requestSpanName(method, route));
  span.setAttributes({
    ...(status !== undefined && { 'http.response.status_code': status }),
    ...(route !== undefined && { 'http.route': route }),
    'offscreen.http.outcome': outcome,
  });
  // No description and no exception: either could carry request or error content.
  if (outcome === 'completed' && status !== undefined && status >= 500) {
    span.setStatus({ code: SpanStatusCode.ERROR });
  }
  span.end();
}

/**
 * Records one duration and ends one server span for each request when its response
 * finishes or its connection closes: method, status if sent, whether it completed, and the
 * matched route template if it is a listed one. The URL is never read. A stream's duration
 * is its whole lifetime.
 *
 * Call after telemetry has started: a meter taken earlier stays a no-op, which is also
 * what meter and tracer are with telemetry off. Written here instead of using the HTTP
 * instrumentation, which records an abandoned request as a successful 200.
 */
export function requestMetricsAndSpan() {
  const duration = metrics
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: BOUNDARIES },
    });
  const tracer = trace.getTracer('offscreen.http');
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const started = performance.now();
    const method = knownMethod(req) ?? '_OTHER';
    const traced = startRequestSpan(tracer, method, req.headers);
    if (traced) {
      bindResponse(traced.requestContext, res);
    }
    let recorded = false;
    const record = () => {
      if (recorded) {
        return;
      }
      recorded = true;
      const status = sentStatus(res);
      const route = knownRoute(req);
      const outcome = isAborted(res) ? 'aborted' : 'completed';
      try {
        duration.record((performance.now() - started) / 1000, {
          'http.request.method': method,
          ...(status !== undefined && { 'http.response.status_code': status }),
          'offscreen.http.outcome': outcome,
          ...(route !== undefined && { 'http.route': route }),
        });
      } catch {
        // A telemetry fault never reaches the response.
      }
      try {
        if (traced) {
          endRequestSpan(traced.span, method, route, status, outcome);
        }
      } catch {
        // The same for the span.
      }
    };
    res.once('finish', record);
    res.once('close', record);
    if (traced) {
      nextWithin(traced.requestContext, next);
    } else {
      next();
    }
  };
}
