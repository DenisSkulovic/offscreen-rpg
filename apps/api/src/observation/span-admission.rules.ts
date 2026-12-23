// The only spans the API exports: the server span of `request-metrics.middleware.ts` and the operation
// spans of `operation-trace.client.ts`. Anything else a library creates in this process is dropped
// before it is queued. The Collector checks the same shapes again
// (`infra/platform/observability/dev/collector.yaml`).
//
// Loaded before telemetry starts, so it must not import Pino or a framework.
import {
  isSpanContextValid,
  SpanKind,
  SpanStatusCode,
} from '@opentelemetry/api';
import type { ReadableSpan } from '@offscreen/observability/startup';
import { OPERATION_NAMES, OPERATION_SCOPE } from './operation-trace.client.js';
import { isListedRoute, requestSpanName } from './request-outcome.rules.js';

// One runtime enum, two declarations: ReadableSpan is typed against the CommonJS typings of
// @opentelemetry/api, this module imports the ES-module ones. The numeric values are the same.
const sameValue = (actual: number, expected: number): boolean =>
  actual === expected;
const isKind = (span: ReadableSpan, kind: number): boolean =>
  sameValue(span.kind, kind);
const hasStatus = (span: ReadableSpan, code: number): boolean =>
  sameValue(span.status.code, code);

const ATTRIBUTES = new Set([
  'http.request.method',
  'http.route',
  'http.response.status_code',
  'offscreen.http.outcome',
]);
const METHOD = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|_OTHER)$/;

/** What both span families must be: from the named scope, and carrying nothing extra. */
function isBare(span: ReadableSpan, scope: string, failed: boolean): boolean {
  return (
    span.instrumentationScope.name === scope &&
    !span.instrumentationScope.version &&
    !span.instrumentationScope.schemaUrl &&
    span.spanContext().traceState === undefined &&
    span.events.length === 0 &&
    span.links.length === 0 &&
    span.status.message === undefined &&
    hasStatus(span, failed ? SpanStatusCode.ERROR : SpanStatusCode.UNSET)
  );
}

/** A root span, or one joined to the trace context the request carried. */
function isRootOrJoined({ parentSpanContext: parent }: ReadableSpan): boolean {
  return (
    parent === undefined ||
    (isSpanContextValid(parent) && parent.isRemote === true)
  );
}

type RequestAttributes = Readonly<{
  method: string;
  route: string | undefined;
  status: number | undefined;
  outcome: 'completed' | 'aborted';
}>;

const isListedOrAbsent = (
  method: string,
  route: unknown,
): route is string | undefined =>
  route === undefined ||
  (typeof route === 'string' && isListedRoute(method, route));

const isStatusOrAbsent = (status: unknown): status is number | undefined =>
  status === undefined ||
  (typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 100 &&
    status <= 599);

/** The request span's attributes if each holds a value the middleware can record. */
function readRequestAttributes({
  attributes,
}: ReadableSpan): RequestAttributes | undefined {
  const {
    'http.request.method': method,
    'http.route': route,
    'http.response.status_code': status,
    'offscreen.http.outcome': outcome,
  } = attributes;
  if (typeof method !== 'string' || !METHOD.test(method)) {
    return undefined;
  }
  if (outcome !== 'completed' && outcome !== 'aborted') {
    return undefined;
  }
  return isListedOrAbsent(method, route) && isStatusOrAbsent(status)
    ? { method, route, status, outcome }
    : undefined;
}

export function isRequestSpan(span: ReadableSpan): boolean {
  const request = readRequestAttributes(span);
  // A completed response always has a status.
  if (
    !request ||
    (request.outcome === 'completed' && request.status === undefined)
  ) {
    return false;
  }
  const { method, route, status, outcome } = request;
  const failed =
    outcome === 'completed' && status !== undefined && status >= 500;
  return (
    isBare(span, 'offscreen.http', failed) &&
    isKind(span, SpanKind.SERVER) &&
    span.name === requestSpanName(method, route) &&
    isRootOrJoined(span) &&
    Object.keys(span.attributes).every((key) => ATTRIBUTES.has(key))
  );
}

export function isOperationSpan(span: ReadableSpan): boolean {
  const outcome = span.attributes['offscreen.operation.outcome'];
  const parent = span.parentSpanContext;
  return (
    (outcome === 'returned' || outcome === 'threw') &&
    isBare(span, OPERATION_SCOPE, outcome === 'threw') &&
    isKind(span, SpanKind.INTERNAL) &&
    (OPERATION_NAMES as readonly string[]).includes(span.name) &&
    parent !== undefined &&
    isSpanContextValid(parent) &&
    !parent.isRemote &&
    Object.keys(span.attributes).length === 1
  );
}

export function isApiSpan(span: ReadableSpan): boolean {
  return isRequestSpan(span) || isOperationSpan(span);
}
