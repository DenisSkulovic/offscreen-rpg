import type { IncomingMessage, ServerResponse } from 'node:http';
import { metrics } from '@opentelemetry/api';
import {
  isAborted,
  knownMethod,
  knownRoute,
  sentStatus,
} from './request-outcome.js';

/** The standard HTTP server duration boundaries, in seconds. */
const BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

/**
 * Records one duration for each request when its response finishes or its connection
 * closes: method, status if sent, whether it completed, and the matched route template if
 * it is a listed one. The URL is never read. A stream's duration is its whole lifetime.
 *
 * Call after telemetry has started: a meter taken earlier stays a no-op, which is also
 * what it is with telemetry off. Written here instead of using the HTTP instrumentation,
 * which records an abandoned request as a successful 200.
 */
export function requestMetrics() {
  const duration = metrics
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: BOUNDARIES },
    });
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const started = performance.now();
    let recorded = false;
    const record = () => {
      if (recorded) return;
      recorded = true;
      try {
        const status = sentStatus(res);
        const route = knownRoute(req);
        duration.record((performance.now() - started) / 1000, {
          'http.request.method': knownMethod(req) ?? '_OTHER',
          ...(status !== undefined && { 'http.response.status_code': status }),
          'offscreen.http.outcome': isAborted(res) ? 'aborted' : 'completed',
          ...(route !== undefined && { 'http.route': route }),
        });
      } catch {
        // A telemetry fault never reaches the response.
      }
    };
    res.once('finish', record);
    res.once('close', record);
    next();
  };
}
