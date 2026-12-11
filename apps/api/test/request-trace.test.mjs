// The request span and its place in the logs, over the built application with the real
// telemetry startup. The Collector address answers nothing, so export is lost: spans are
// read where the application hands them to the export queue.
// Own process (node --test runs each file separately): telemetry is process-global.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { after, test } from 'node:test';
import { startTelemetry } from '@offscreen/observability/startup';
import { isRequestSpan } from '../dist/src/bootstrap/request-span-admission.js';

const ended = [];
const telemetry = startTelemetry({
  serviceName: 'game-api',
  enabled: true,
  endpoint: 'http://127.0.0.1:9',
  deployment: 'development',
  traces: true,
  sampleRatio: 1,
  admitSpan: (span) => {
    ended.push(span);
    return isRequestSpan(span);
  },
});
after(() => telemetry.shutdown());

// Imported after telemetry started, as `start-api.ts` does.
const { context, metrics, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } =
  await import('@opentelemetry/api');
const { defaultPayloadConverter } = await import('@temporalio/client');
const { traceIntoExecutions } =
  await import('../dist/src/bootstrap/execution-trace.js');
const { MeterProvider, MetricReader } =
  await import('@opentelemetry/sdk-metrics');
const { createAuth, deriveOwnerTag } = await import('@offscreen/authn');
const { createLogger } = await import('@offscreen/observability');
const { createApp } = await import('../dist/src/app.js');
const { createLocalInspection } =
  await import('../dist/src/bootstrap/local-inspection.js');
const { default: express } = await import('express');
const { requestMetricsAndSpan } =
  await import('../dist/src/bootstrap/request-metrics.js');
const { readInspectionConfig } =
  await import('../dist/src/config/env.schema.js');

const ORIGIN = 'http://localhost:3000';
const CALLER_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const HOSTILE = {
  traceparent: `00-${CALLER_TRACE}-00f067aa0ba902b7-01`,
  tracestate: 'vendor=SECRET-TRACESTATE',
  baggage: 'user=SECRET-BAGGAGE',
  'user-agent': 'SECRET-AGENT',
  'x-forwarded-for': 'SECRET-FORWARDED',
};
const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';

class CollectingReader extends MetricReader {
  async onForceFlush() {
    void 0;
  }
  async onShutdown() {
    void 0;
  }
}

const requestSpans = () => ended.filter(isRequestSpan);

async function until(condition) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test('API-49 API-51 API-52 each request is one new server span, one observation and correlated logs', async () => {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
    checkConnection: async () => {
      void 0;
    },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'request-trace-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const user = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
  auth.api.getSession = async ({ headers }) => {
    if (headers.get('cookie')?.includes('boom')) {
      throw new Error('SECRET-EXCEPTION');
    }
    return { user, session: { id: 's-1' } };
  };
  let reached;
  const waiting = new Promise((resolve) => (reached = resolve));
  const openDevStream = async ({ storyId } = {}) => {
    if (storyId !== SECOND) {
      reached();
      return new Promise(() => {
        void 0;
      });
    }
    let end;
    const closed = new Promise((resolve) => (end = resolve));
    return {
      close: () => end(),
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          await closed;
          return { done: true };
        },
      }),
    };
  };
  let streams = 0;
  const app = await createApp(database, auth, ORIGIN, {
    logger,
    localInspection: createLocalInspection({
      openDevStream: (...input) =>
        openDevStream(streams++ === 0 ? {} : { storyId: SECOND }, ...input),
    }),
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: {
        subscribe: async () => async () => {
          void 0;
        },
      },
      inspection: readInspectionConfig({
        OFFSCREEN_DEPLOYMENT: 'development-poc',
      }),
    },
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const owner = deriveOwnerTag(auth.ownerTagKey, user.id, 's-1');
  const cookie = 'x.session_token=SECRET-COOKIE';
  const call = async (method, path, { headers, body } = {}) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { origin: ORIGIN, ...HOSTILE, ...headers },
      body,
    });
    await response.arrayBuffer();
    return response.status;
  };
  const leave = async (storyId, open) => {
    const leaving = new AbortController();
    const request = fetch(
      `${url}/api/dev/stories/${storyId}/events?owner=${owner}`,
      { headers: { ...HOSTILE, cookie }, signal: leaving.signal },
    );
    const response = request.then((answer) => answer.text());
    await open(request);
    leaving.abort();
    await assert.rejects(response, { name: 'AbortError' });
  };

  const json = { 'content-type': 'application/json' };
  const statuses = [
    await call('GET', '/api/me', { headers: { cookie } }),
    await call('GET', '/api/me', {
      headers: { cookie: 'x.session_token=boom' },
    }),
    await call('GET', '/api/SECRET-UNMATCHED?token=SECRET-QUERY'),
    await call('POST', '/api/stories/launch-quotes', {
      headers: { origin: 'http://evil.example' },
    }),
    await call('PUT', `/api/stories/${FIRST}/decisions/${SECOND}`, {
      headers: json,
      body: '{SECRET-BODY',
    }),
    await call('POST', '/api/auth/sign-out', {
      headers: json,
      body: '{"SECRET-BODY":1}',
    }),
    await call('GET', `/api/stories/${FIRST}/publications/7`),
    // Fails in the guard, after the route's parser has read the body from the socket.
    await call('POST', '/api/stories/launch-quotes', {
      headers: { ...json, cookie: 'x.session_token=boom' },
      body: '{"SECRET-BODY":1}',
    }),
  ];
  await leave(FIRST, () => waiting);
  await leave(SECOND, async (request) => {
    await request;
  });
  const terminal = () =>
    lines.filter((line) =>
      /^request (completed|failed|aborted)$/.test(line.msg),
    );
  await until(() => terminal().length === 10 && requestSpans().length === 10);
  await app.close();

  assert.deepEqual(statuses.slice(0, 5), [200, 500, 404, 403, 400]);
  const spans = requestSpans();
  assert.deepEqual(
    spans.map((span) => [
      span.name,
      span.attributes['http.response.status_code'],
      span.attributes['offscreen.http.outcome'],
      span.status.code,
    ]),
    [
      ['GET /api/me', 200, 'completed', 0],
      ['GET /api/me', 500, 'completed', 2],
      ['GET', 404, 'completed', 0],
      ['POST', 403, 'completed', 0],
      ['PUT', 400, 'completed', 0],
      // Sign-out fails on the stub database.
      ['POST /api/auth/sign-out', 500, 'completed', 2],
      [
        'GET /api/stories/:storyId/publications/:sequence',
        statuses[6],
        'completed',
        0,
      ],
      ['POST /api/stories/launch-quotes', 500, 'completed', 2],
      ['GET /api/dev/stories/:storyId/events', undefined, 'aborted', 0],
      ['GET /api/dev/stories/:storyId/events', 200, 'aborted', 0],
    ],
  );

  // A span of its own for every request.
  const spanIds = spans.map((span) => span.spanContext().spanId);
  assert.equal(new Set(spanIds).size, spans.length);

  const { resourceMetrics } = await reader.collect();
  const observations = resourceMetrics.scopeMetrics
    .filter((scope) => scope.scope.name === 'offscreen.http')
    .flatMap((scope) => scope.metrics)
    .flatMap((metric) => metric.dataPoints)
    .reduce((sum, point) => sum + point.value.count, 0);
  assert.equal(observations, spans.length);

  // Every record carries the IDs of its own request's span, the two abandoned ones (the
  // last two requests) included.
  const ids = (span) =>
    `${span.spanContext().traceId} ${span.spanContext().spanId}`;
  const logged = (line) => line.trace_id && `${line.trace_id} ${line.span_id}`;
  assert.deepEqual(terminal().map(logged), spans.map(ids));
  assert.deepEqual(
    lines.filter((line) => line.msg === 'request exception').map(logged),
    [ids(spans[1]), ids(spans[5]), ids(spans[7])],
  );

  const admitted = JSON.stringify(
    spans.map((span) => [
      span.name,
      span.attributes,
      span.events,
      span.links,
      span.status,
    ]),
  );
  assert.ok(!admitted.includes('SECRET'), admitted);
  assert.ok(!admitted.includes(FIRST) && !admitted.includes(SECOND));
  assert.ok(!JSON.stringify(lines).includes('SECRET'));
});

test('API-51 a request span joins the W3C trace context the request carries', async () => {
  const server = express();
  server.use(requestMetricsAndSpan());
  server.get('/api/me', (_request, response) => response.end());
  const listener = server.listen(0, '127.0.0.1');
  await new Promise((resolve) => listener.once('listening', resolve));
  const before = ended.length;
  try {
    const { port } = listener.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/me`, {
      headers: { traceparent: HOSTILE.traceparent },
    });
    await response.arrayBuffer();
    await until(() => ended.length > before);
  } finally {
    listener.close();
  }
  const span = ended
    .slice(before)
    .find((item) => item.kind === SpanKind.SERVER);
  assert.equal(span?.spanContext().traceId, CALLER_TRACE);
  assert.equal(span?.parentSpanContext?.spanId, '00f067aa0ba902b7');
});

/** What `traceIntoExecutions` hands on: the start's headers, as decoded by the Worker. */
async function startedHeaders() {
  let headers;
  await traceIntoExecutions.startWithDetails(
    { workflowType: 'attempt', headers: {}, options: {} },
    async (input) => {
      headers = input.headers;
      return { runId: 'r', eagerlyStarted: false };
    },
  );
  return headers;
}

const carried = (headers) =>
  headers['_tracer-data'] &&
  defaultPayloadConverter.fromPayload(headers['_tracer-data']);

test("API-69 a durable execution started in a request carries that request's trace", async () => {
  const server = express();
  server.use(requestMetricsAndSpan());
  let headers;
  server.post('/api/stories/launches', (_request, response) => {
    void startedHeaders().then((started) => {
      headers = started;
      response.end();
    });
  });
  const listener = server.listen(0, '127.0.0.1');
  await new Promise((resolve) => listener.once('listening', resolve));
  const before = ended.length;
  try {
    const { port } = listener.address();
    const response = await fetch(
      `http://127.0.0.1:${port}/api/stories/launches`,
      { method: 'POST', headers: { traceparent: HOSTILE.traceparent } },
    );
    await response.arrayBuffer();
    await until(() => ended.length > before);
  } finally {
    listener.close();
  }
  const span = ended
    .slice(before)
    .find((item) => item.kind === SpanKind.SERVER);
  const { traceId, spanId } = span.spanContext();
  // Only the W3C traceparent, naming the request's own span; nothing of tracestate or baggage.
  assert.deepEqual(carried(headers), {
    traceparent: `00-${traceId}-${spanId}-01`,
  });
  assert.equal(traceId, CALLER_TRACE);
});

test('API-69 a start outside a recorded span carries no trace context', async () => {
  assert.equal(carried(await startedHeaders()), undefined);
  // Outside development the API records no span; a caller's context alone is not carried.
  const remote = trace.setSpan(
    ROOT_CONTEXT,
    trace.wrapSpanContext({
      traceId: CALLER_TRACE,
      spanId: '00f067aa0ba902b7',
      traceFlags: 1,
      isRemote: true,
    }),
  );
  assert.equal(carried(await context.with(remote, startedHeaders)), undefined);
});

test('API-52 a response ended or abandoned amid another request keeps its own IDs', async () => {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  const active = () => trace.getActiveSpan()?.spanContext().spanId;
  const own = {};
  const held = {};
  const server = express();
  server.use(requestMetricsAndSpan());
  server.get('/:name', (request, response) => {
    const { name } = request.params;
    own[name] = active();
    held[name] = response;
    for (const event of ['finish', 'close']) {
      response.once(event, () => logger.info({ name, event }, 'seen'));
    }
    // The second request ends the first one's response from inside its own context.
    if (name === 'second') held.first.end();
  });
  const listening = server.listen(0, '127.0.0.1');
  await new Promise((resolve) => listening.once('listening', resolve));
  const url = `http://127.0.0.1:${listening.address().port}`;

  const first = fetch(`${url}/first`).then((answer) => answer.text());
  await until(() => held.first);
  const leaving = new AbortController();
  const second = fetch(`${url}/second`, { signal: leaving.signal });
  await first;
  leaving.abort();
  await assert.rejects(second, { name: 'AbortError' });
  await until(() => lines.length === 3);
  listening.closeAllConnections();
  listening.close();

  assert.notEqual(own.first, own.second);
  assert.deepEqual(
    lines.map((line) => [line.name, line.event, line.span_id]),
    [
      ['first', 'finish', own.first],
      ['first', 'close', own.first],
      ['second', 'close', own.second],
    ],
  );
});

test('API-51 only the exact request span is admitted', () => {
  const good = {
    'http.request.method': 'GET',
    'http.route': '/api/me',
    'http.response.status_code': 200,
    'offscreen.http.outcome': 'completed',
  };
  const admitted = (
    change = () => {
      void 0;
    },
    options = {},
  ) => {
    const {
      scope = 'offscreen.http',
      name = 'GET /api/me',
      parent = ROOT_CONTEXT,
      kind = SpanKind.SERVER,
      links,
    } = options;
    const span = trace
      .getTracer(scope)
      .startSpan(name, { kind, links, attributes: good }, parent);
    change(span);
    span.end();
    return isRequestSpan(ended.at(-1));
  };
  assert.equal(admitted(), true);

  const other = trace.getTracer('other').startSpan('other', {}, ROOT_CONTEXT);
  const refused = {
    scope: admitted(undefined, { scope: 'better-auth' }),
    name: admitted(undefined, { name: `GET /api/stories/${FIRST}` }),
    kind: admitted(undefined, { kind: SpanKind.CLIENT }),
    parent: admitted(undefined, {
      parent: trace.setSpan(ROOT_CONTEXT, other),
    }),
    link: admitted(undefined, { links: [{ context: other.spanContext() }] }),
    event: admitted((span) => span.addEvent('SECRET')),
    exception: admitted((span) => span.recordException(new Error('SECRET'))),
    description: admitted((span) =>
      span.setStatus({ code: SpanStatusCode.ERROR, message: 'SECRET' }),
    ),
    errorOn200: admitted((span) =>
      span.setStatus({ code: SpanStatusCode.ERROR }),
    ),
    extra: admitted((span) => span.setAttribute('url.path', '/SECRET')),
    route: admitted((span) => span.setAttribute('http.route', '/api/SECRET')),
    status: admitted((span) =>
      span.setAttribute('http.response.status_code', '200'),
    ),
    outcome: admitted((span) =>
      span.setAttribute('offscreen.http.outcome', 'SECRET'),
    ),
    method: admitted((span) =>
      span.setAttribute('http.request.method', 'SECRET'),
    ),
  };
  other.end();
  for (const [what, result] of Object.entries(refused)) {
    assert.equal(result, false, what);
  }
});
