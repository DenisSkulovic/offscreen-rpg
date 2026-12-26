import { expect } from '@playwright/test';
import type { ExportedSpan, OtlpReceiver } from './support/otlp-receiver';
import {
  BROWSER_SECRET,
  BROWSER_TRACE,
  COOKIE_VALUE,
  LCP,
  QUERY_VALUE,
  STORY_ID,
  test,
} from './support/observed-server';

const SERVER = 2;
const CLIENT = 3;

/** The span's ancestors, nearest first, among the exported spans of its trace. */
function ancestors(span: ExportedSpan, spans: ExportedSpan[]): ExportedSpan[] {
  const chain: ExportedSpan[] = [];
  let current = span;
  for (;;) {
    const parent = spans.find(
      (candidate) =>
        candidate.traceId === current.traceId &&
        candidate.spanId === current.parentSpanId,
    );
    if (!parent) {
      return chain;
    }
    chain.push(parent);
    current = parent;
  }
}

const serverSpans = (receiver: OtlpReceiver, name: string) =>
  receiver
    .spans()
    .filter(
      (span) =>
        span.scope === 'offscreen.http' &&
        span.kind === SERVER &&
        span.name === name,
    );

test('WEB-40 each page and route-handler request records one duration by method, route, status and outcome', ({
  observed: { receiver },
}) => {
  const points = receiver.histogram('http.server.request.duration');
  const count = (route: string, outcome: string, status?: number) =>
    points
      .filter(
        ({ attributes }) =>
          attributes['http.route'] === route &&
          attributes['http.request.method'] === 'GET' &&
          attributes['offscreen.http.outcome'] === outcome &&
          (status === undefined ||
            attributes['http.response.status_code'] === status),
      )
      .reduce((sum, point) => sum + point.count, 0);
  expect(count('/account', 'completed', 200)).toBe(1);
  expect(count('/stories/[storyId]/history', 'completed')).toBe(1);
  expect(count('/healthz/ready', 'completed', 200)).toBe(1);
  expect(count('/home', 'aborted')).toBe(1);
  // The failed /account request is its own observation, whatever status Next streamed.
  expect(
    points
      .filter(({ attributes }) => attributes['http.route'] === '/account')
      .reduce((sum, point) => sum + point.count, 0),
  ).toBe(2);
  // Static assets are not observed: every point names a route or none.
  for (const { attributes } of points) {
    expect(String(attributes['http.route'] ?? '')).not.toContain('_next');
  }
});

test('WEB-41 a request is one trace: Web server span, Next under it, and the API call that carries it', ({
  observed: { receiver, accountCall },
}) => {
  const spans = receiver.spans();
  const call = spans.find((span) => span.spanId === accountCall.spanId);
  expect(call, 'the API call has no exported span').toBeDefined();
  expect(call?.scope).toBe('@opentelemetry/instrumentation-undici');
  expect(call?.kind).toBe(CLIENT);
  expect(call?.name).toBe('GET');
  expect(call?.traceId).toBe(accountCall.traceId);

  const [root] = serverSpans(receiver, 'GET /account').filter(
    (span) => span.traceId === accountCall.traceId,
  );
  expect(root, 'no Web server span in the call trace').toBeDefined();
  expect(root?.parentSpanId).toBe('');
  if (call === undefined) {
    throw new Error('the API call has no exported client span');
  }
  expect(ancestors(call, spans).at(-1)?.spanId).toBe(root?.spanId);
  const handled = spans.find(
    (span) =>
      span.traceId === accountCall.traceId &&
      span.attributes['next.span_type'] === 'BaseServer.handleRequest',
  );
  expect(handled?.parentSpanId).toBe(root?.spanId);

  // Every exported span of the trace descends from Web's server span.
  for (const span of spans.filter((s) => s.traceId === accountCall.traceId)) {
    if (span.spanId !== root?.spanId) {
      expect(ancestors(span, spans).at(-1)?.spanId).toBe(root?.spanId);
    }
  }

  // The browser's trace context is never joined.
  const [history] = serverSpans(receiver, 'GET /stories/[storyId]/history');
  expect(history?.parentSpanId).toBe('');
  expect(history?.traceId).not.toBe(BROWSER_TRACE);
  expect(spans.some((span) => span.traceId === BROWSER_TRACE)).toBe(false);
});

test('WEB-42 WEB-43 a failed request writes one record in its trace, with the reference the page showed', ({
  observed: { receiver, failureReference },
}) => {
  const logs = receiver.logs();
  expect(failureReference).not.toBe('');
  const failed = logs.filter((log) => log.body === 'request failed');
  expect(failed).toHaveLength(1);
  const [record] = failed;
  expect(record?.attributes).toMatchObject({
    method: 'GET',
    route: '/account',
    errorClass: 'SessionBackendError',
    reference: failureReference,
  });
  expect(typeof record?.attributes.status).toBe('number');
  const [failedSpan] = serverSpans(receiver, 'GET /account').filter(
    (span) => span.traceId === record?.traceId,
  );
  expect(failedSpan, 'the record is outside its request trace').toBeDefined();

  const abortedRecords = logs.filter((log) => log.body === 'request aborted');
  expect(abortedRecords).toHaveLength(1);
  expect(abortedRecords[0]?.attributes).toMatchObject({
    method: 'GET',
    route: '/home',
  });
  expect(
    serverSpans(receiver, 'GET /home').some(
      (span) =>
        span.traceId === abortedRecords[0]?.traceId &&
        span.attributes['offscreen.http.outcome'] === 'aborted',
    ),
  ).toBe(true);
});

test('WEB-47 no diagnostic carries a URL, path or query value, cookie, identity, or an error message or stack', ({
  observed: { receiver },
}) => {
  const exported = (['logs', 'metrics', 'traces'] as const)
    .map((signal) => receiver.bodies(signal))
    .join('\n');
  for (const value of [
    STORY_ID,
    COOKIE_VALUE,
    QUERY_VALUE,
    'http://',
    'game-api',
    'ada@example.com',
    'Identity service unavailable',
    BROWSER_SECRET,
    '    at ',
  ]) {
    expect(exported).not.toContain(value);
  }
});

test('WEB-51 WEB-54 WEB-79 a page in a browser reports its vitals and an unhandled error, each recorded once by route template', ({
  observed: { receiver },
}) => {
  const lcp = receiver.histogram(LCP);
  expect(lcp.map((point) => point.attributes)).toEqual([
    { 'http.route': '/sign-in' },
  ]);
  expect(lcp[0]?.count).toBe(1);
  const errors = receiver
    .logs()
    .filter((record) => record.body === 'browser error');
  expect(errors).toHaveLength(1);
  expect(errors[0]?.attributes).toEqual({
    service: 'game-web',
    route: '/sign-in',
    errorClass: 'TypeError',
    reference: expect.stringMatching(/^[0-9a-f]{16}$/),
  });
  expect(
    receiver
      .histogram('http.server.request.duration')
      .filter((point) => point.attributes['http.route'] === '/browser-reports')
      .map((point) => point.attributes['http.response.status_code']),
  ).toEqual([204]);
});
