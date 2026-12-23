import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import { requestSpanName } from './request-outcome.rules.js';

export type RequestSpan = Readonly<{ span: Span; requestContext: Context }>;

/** How a finished or abandoned request is described. */
export type RequestDescription = Readonly<{
  method: string;
  route: string | undefined;
  status: number | undefined;
  outcome: 'completed' | 'aborted';
}>;

/** The server span of one request. No telemetry fault reaches the response. */
export class RequestSpanClient {
  constructor(private readonly tracer: Tracer) {}

  /**
   * The request's span, joined to the request's W3C `traceparent`, and the context that carries it.
   * Only Web's server sets it: the release route and Web's development forwarding remove it from
   * browser requests (WEB-55). `tracestate` and `baggage` are never read: they carry caller data.
   */
  start(
    method: string,
    headers: IncomingMessage['headers'],
  ): RequestSpan | undefined {
    try {
      const { traceparent } = headers;
      const parent = propagation.extract(
        ROOT_CONTEXT,
        typeof traceparent === 'string' ? { traceparent } : {},
      );
      const span = this.tracer.startSpan(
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
  bind({ requestContext }: RequestSpan, res: ServerResponse): void {
    try {
      context.bind(requestContext, res);
    } catch {
      // Without it only the records of that close lose their trace IDs.
    }
  }

  /** Runs the rest of the middleware inside the request's context. */
  continueWithin({ requestContext }: RequestSpan, next: () => void): void {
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

  end({ span }: RequestSpan, description: RequestDescription): void {
    try {
      this.describe(span, description);
      span.end();
    } catch {
      // A telemetry fault never reaches the response.
    }
  }

  private describe(
    span: Span,
    { method, route, status, outcome }: RequestDescription,
  ): void {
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
  }
}
