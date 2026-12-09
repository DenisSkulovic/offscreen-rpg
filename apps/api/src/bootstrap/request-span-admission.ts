// The only span the API exports: the server span of `request-metrics.ts`. Anything else a
// library creates in this process is dropped before it is queued. The Collector checks the
// same shape again (`infra/platform/observability/dev/collector.yaml`).
//
// Loaded before telemetry starts, so it must not import Pino or a framework.
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { ReadableSpan } from '@offscreen/observability/startup';
import { isListedRoute, requestSpanName } from './request-outcome.js';

const ATTRIBUTES = new Set([
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'offscreen.http.outcome',
]);
const METHOD = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|_OTHER)$/;

export function isRequestSpan(span: ReadableSpan): boolean {
  const {
    'http.request.method': method,
    'http.route': route,
    'http.response.status_code': status,
    'offscreen.http.outcome': outcome,
  } = span.attributes;
  if (typeof method !== 'string' || !METHOD.test(method)) {
    return false;
  }
  if (outcome !== 'completed' && outcome !== 'aborted') {
    return false;
  }
  if (
    route !== undefined &&
    (typeof route !== 'string' || !isListedRoute(method, route))
  ) {
    return false;
  }
  if (
    status !== undefined &&
    (typeof status !== 'number' ||
      !Number.isInteger(status) ||
      status < 100 ||
      status > 599)
  ) {
    return false;
  }
  // A completed response always has a status.
  if (outcome === 'completed' && status === undefined) {
    return false;
  }

  const failed =
    outcome === 'completed' && status !== undefined && status >= 500;
  return (
    span.instrumentationScope.name === 'offscreen.http' &&
    !span.instrumentationScope.version &&
    !span.instrumentationScope.schemaUrl &&
    span.kind === SpanKind.SERVER &&
    span.name === requestSpanName(method, route) &&
    span.parentSpanContext === undefined &&
    span.spanContext().traceState === undefined &&
    span.events.length === 0 &&
    span.links.length === 0 &&
    span.status.message === undefined &&
    span.status.code ===
      (failed ? SpanStatusCode.ERROR : SpanStatusCode.UNSET) &&
    Object.keys(span.attributes).every((key) => ATTRIBUTES.has(key))
  );
}
