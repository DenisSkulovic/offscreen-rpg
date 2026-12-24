import { expect, test } from '@playwright/test';
import { startStubApi, type StubApi } from './support/stub-api';
import {
  startOtlpReceiver,
  type ExportedSpan,
  type OtlpReceiver,
} from './support/otlp-receiver';
import { startWebServer, type WebServer } from './support/web-server';

const STORY_ID = '0b9e3c4f-6a1d-4c7e-9f2a-3d5b8e1c7a90';
const COOKIE_VALUE = 'cookie-value-never-recorded';
const QUERY_VALUE = 'query-value-never-recorded';
const BROWSER_SECRET = 'browser-message-never-recorded';
const BROWSER_TRACE = '11111111111111111111111111111111';
const LCP = 'offscreen.web.vitals.largest_contentful_paint';
const SERVER = 2;
const CLIENT = 3;

// One server and one export: the metric interval is 15 s, so every case reads the same export.
test.describe.configure({ mode: 'serial' });

let api: StubApi;
let receiver: OtlpReceiver;
let web: WebServer;
let failureReference = '';
/** The `traceparent` the API received for the successful `/account` request. */
let accountCall: { traceId: string; spanId: string } = {
  traceId: '',
  spanId: '',
};

/** Runs in the page before its scripts: marks the document once they listen for failures (WEB-51). */
function markListening() {
  const add = window.addEventListener.bind(window);
  window.addEventListener = (
    type: string,
    ...rest: [EventListenerOrEventListenerObject, AddEventListenerOptions?]
  ) => {
    add(type, ...rest);
    if (type === 'unhandledrejection') {
      document.documentElement.dataset.listening = '';
    }
  };
}

test.beforeAll(async ({ request, browser }) => {
  test.setTimeout(90_000);
  api = await startStubApi();
  receiver = await startOtlpReceiver();
  web = await startWebServer(api.port, {
    OTEL_SDK_DISABLED: 'false',
    OTEL_EXPORTER_OTLP_ENDPOINT: receiver.endpoint,
    DEPLOYMENT_ENVIRONMENT: 'development',
  });
  const headers = { cookie: `session=${COOKIE_VALUE}` };

  // A page that reads the session from the API, with a query value to keep out.
  const callsBefore = api.traceparents.length;
  expect(
    (
      await request.get(`${web.origin}/account?q=${QUERY_VALUE}`, { headers })
    ).status(),
  ).toBe(200);
  const [, traceId = '', spanId = ''] =
    api.traceparents[callsBefore]?.split('-') ?? [];
  accountCall = { traceId, spanId };

  // A page with an identifier in its path, carrying a browser trace to ignore.
  await request.get(`${web.origin}/stories/${STORY_ID}/history`, {
    headers: {
      ...headers,
      traceparent: `00-${BROWSER_TRACE}-2222222222222222-01`,
    },
  });
  // A route handler, and a static asset, which is not observed.
  await request.get(`${web.origin}/healthz/ready`);
  // Without a session: a signed-in visitor is sent on to Home, whose links the browser prefetches.
  api.meStatus = 401;
  const signIn = await request.get(`${web.origin}/sign-in`);
  const asset = /\/_next\/static\/[^"]+\.js/.exec(await signIn.text())?.[0];
  if (asset === undefined) {
    throw new Error('the sign-in page links no static script');
  }
  await request.get(`${web.origin}${asset}`);

  // A failed request: the session read fails, and the error page shows a reference.
  api.meStatus = 500;
  const page = await browser.newPage();
  await page.setExtraHTTPHeaders(headers);
  await page.goto(`${web.origin}/account`);
  const shown = await page.getByText(/^Reference: /).textContent();
  failureReference = shown?.replace('Reference: ', '') ?? '';
  await page.close();
  api.meStatus = 200;

  // An aborted request: the client leaves while the session read is still waiting.
  api.meDelayMs = 3_000;
  const controller = new AbortController();
  const aborted = fetch(`${web.origin}/home`, {
    headers,
    signal: controller.signal,
  }).catch(() => undefined);
  setTimeout(() => {
    controller.abort();
  }, 500);
  await aborted;
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  api.meDelayMs = 0;

  // A page in a browser: an unhandled error, then an input that settles its largest paint.
  api.meStatus = 401;
  const reporting = await browser.newPage();
  const reports: string[] = [];
  reporting.on('request', (sent) => {
    if (new URL(sent.url()).pathname === '/browser-reports') {
      reports.push(sent.url());
    }
  });
  await reporting.addInitScript(markListening);
  await reporting.goto(`${web.origin}/sign-in?q=${QUERY_VALUE}`);
  // An error or input before the page's script listens is one that nothing reports.
  await reporting.waitForSelector('html[data-listening]');
  await reporting.evaluate((message) => {
    setTimeout(() => {
      throw new TypeError(message);
    });
  }, BROWSER_SECRET);
  await reporting.mouse.click(1, 1);
  // The error, and the paint once the browser is idle; a beacon has no response to await.
  await expect
    .poll(() => reports.length, { message: 'the browser sent its reports' })
    .toBeGreaterThanOrEqual(2);
  await reporting.close({ runBeforeUnload: true });
  api.meStatus = 200;

  // The metric interval is 15 s; spans and logs go out within 5 s.
  const exported = { timeout: 40_000, intervals: [1_000] };
  await expect
    .poll(
      () =>
        receiver
          .histogram('http.server.request.duration')
          .some((point) => point.attributes['http.route'] === '/home'),
      { ...exported, message: 'the aborted request is exported' },
    )
    .toBe(true);
  await expect
    .poll(() => receiver.histogram(LCP).length, {
      ...exported,
      message: "the browser's paint is exported",
    })
    .toBeGreaterThan(0);
});

test.afterAll(async () => {
  await web.stop();
  await receiver.close();
  await api.close();
});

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

const serverSpans = (name: string) =>
  receiver
    .spans()
    .filter(
      (span) =>
        span.scope === 'offscreen.http' &&
        span.kind === SERVER &&
        span.name === name,
    );

test('WEB-40 each page and route-handler request records one duration by method, route, status and outcome', () => {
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

test('WEB-41 a request is one trace: Web server span, Next under it, and the API call that carries it', () => {
  const spans = receiver.spans();
  const call = spans.find((span) => span.spanId === accountCall.spanId);
  expect(call, 'the API call has no exported span').toBeDefined();
  expect(call?.scope).toBe('@opentelemetry/instrumentation-undici');
  expect(call?.kind).toBe(CLIENT);
  expect(call?.name).toBe('GET');
  expect(call?.traceId).toBe(accountCall.traceId);

  const [root] = serverSpans('GET /account').filter(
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
  const [history] = serverSpans('GET /stories/[storyId]/history');
  expect(history?.parentSpanId).toBe('');
  expect(history?.traceId).not.toBe(BROWSER_TRACE);
  expect(spans.some((span) => span.traceId === BROWSER_TRACE)).toBe(false);
});

test('WEB-42 WEB-43 a failed request writes one record in its trace, with the reference the page showed', () => {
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
  const [failedSpan] = serverSpans('GET /account').filter(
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
    serverSpans('GET /home').some(
      (span) =>
        span.traceId === abortedRecords[0]?.traceId &&
        span.attributes['offscreen.http.outcome'] === 'aborted',
    ),
  ).toBe(true);
});

test('WEB-47 no diagnostic carries a URL, path or query value, cookie, identity, or an error message or stack', () => {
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

test('WEB-51 WEB-54 a page in a browser reports its vitals and an unhandled error, each recorded once by route template', () => {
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
