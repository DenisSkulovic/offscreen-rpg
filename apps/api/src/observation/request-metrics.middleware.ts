import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestMiddleware } from '@nestjs/common';
import { metrics, trace } from '@opentelemetry/api';
import {
  isAborted,
  knownMethod,
  knownRoute,
  sentStatus,
} from './request-outcome.rules.js';
import {
  RequestSpanClient,
  type RequestDescription,
} from './request-span.client.js';

/** The standard HTTP server duration boundaries, in seconds. */
const BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

/**
 * Records one duration and ends one server span for each request when its response
 * finishes or its connection closes: method, status if sent, whether it completed, and the
 * matched route template if it is a listed one. The URL is never read. A stream's duration
 * is its whole lifetime.
 *
 * Create after telemetry has started: a meter taken earlier stays a no-op, which is also
 * what meter and tracer are with telemetry off. Written here instead of using the HTTP
 * instrumentation, which records an abandoned request as a successful 200.
 */
export class RequestMetricsMiddleware implements NestMiddleware<
  IncomingMessage,
  ServerResponse
> {
  private readonly duration = metrics
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: BOUNDARIES },
    });

  private readonly spans = new RequestSpanClient(
    trace.getTracer('offscreen.http'),
  );

  use(req: IncomingMessage, res: ServerResponse, next: () => void): void {
    const started = performance.now();
    const method = knownMethod(req) ?? '_OTHER';
    const traced = this.spans.start(method, req.headers);
    if (traced) {
      this.spans.bind(traced, res);
    }
    let recorded = false;
    const record = () => {
      if (recorded) {
        return;
      }
      recorded = true;
      const description: RequestDescription = {
        method,
        status: sentStatus(res),
        route: knownRoute(req),
        outcome: isAborted(res) ? 'aborted' : 'completed',
      };
      this.recordDuration(started, description);
      if (traced) {
        this.spans.end(traced, description);
      }
    };
    res.once('finish', record);
    res.once('close', record);
    if (traced) {
      this.spans.continueWithin(traced, next);
    } else {
      next();
    }
  }

  private recordDuration(
    started: number,
    { method, route, status, outcome }: RequestDescription,
  ): void {
    try {
      this.duration.record((performance.now() - started) / 1000, {
        'http.request.method': method,
        ...(status !== undefined && { 'http.response.status_code': status }),
        'offscreen.http.outcome': outcome,
        ...(route !== undefined && { 'http.route': route }),
      });
    } catch {
      // A telemetry fault never reaches the response.
    }
  }
}
