import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { metrics, trace } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { createAuthnServices } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../dist/src/app.js';
import { RequestMetricsMiddleware } from '../dist/src/observation/request-metrics.middleware.js';
import { inMemory } from './fixtures/in-memory.mjs';

const requestMetrics = () => {
  const middleware = new RequestMetricsMiddleware();
  return middleware.use.bind(middleware);
};

class CollectingReader extends MetricReader {
  async onForceFlush() {
    void 0;
  }
  async onShutdown() {
    void 0;
  }
}

/** A fresh global meter provider; returns a function that reads what was recorded. */
function recording() {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  return async () => {
    const { resourceMetrics } = await reader.collect();
    return resourceMetrics.scopeMetrics.flatMap(({ scope, metrics: list }) =>
      list.map((metric) => ({ scope: scope.name, ...metric })),
    );
  };
}

/** Serves one request behind the real middleware and lets `client` read or abandon it. */
async function observe(handler, client, method = 'GET') {
  const collect = recording();
  const server = express();
  server.use(requestMetrics());
  let handled;
  let closed;
  const reached = new Promise((resolve) => (handled = resolve));
  const over = new Promise((resolve) => (closed = resolve));
  server.all('/things/:id', (request, response) => {
    // Registered after the middleware's own listeners, so it has recorded by now.
    response.once('close', closed);
    handler(request, response);
    handled();
  });
  const { request: send } = await inMemory(server);
  const outgoing = send({
    method,
    path: '/things/SECRET-PATH?token=SECRET-QUERY',
    headers: { authorization: 'Bearer SECRET-BEARER' },
  });
  outgoing.on('error', () => {
    void 0;
  });
  outgoing.end();
  await client(outgoing, reached);
  await over;
  const recorded = await collect();
  assert.ok(!JSON.stringify(recorded).includes('SECRET'), 'no raw content');
  return recorded;
}

const readAll = async (outgoing) => {
  const [response] = await once(outgoing, 'response');
  response.resume();
  await once(response, 'end');
};
const leaveBeforeHeaders = async (outgoing, reached) => {
  await reached;
  outgoing.destroy();
};
const leaveAfterFirstChunk = async (outgoing) => {
  const [response] = await once(outgoing, 'response');
  response.on('error', () => {
    void 0;
  });
  await once(response, 'data');
  outgoing.destroy();
};

const attributes = (method, outcome, status) => ({
  'http.request.method': method,
  'offscreen.http.outcome': outcome,
  ...(status && { 'http.response.status_code': status }),
});

const cases = [
  {
    name: 'a completed 200',
    handler: (_request, response) => response.end('ok'),
    client: readAll,
    expected: attributes('GET', 'completed', 200),
  },
  {
    name: 'a completed 500',
    handler: (_request, response) => {
      response.statusCode = 500;
      response.end('SECRET-BODY');
    },
    client: readAll,
    expected: attributes('GET', 'completed', 500),
  },
  {
    name: 'a completed streaming response',
    handler: (_request, response) => {
      response.write('first');
      setImmediate(() => response.end('last'));
    },
    client: readAll,
    expected: attributes('GET', 'completed', 200),
  },
  {
    name: 'a disconnect before the headers',
    handler: () => {
      void 0;
    },
    client: leaveBeforeHeaders,
    expected: attributes('GET', 'aborted'),
  },
  {
    name: 'a disconnect after the headers',
    handler: (_request, response) => response.write('SECRET-CHUNK'),
    client: leaveAfterFirstChunk,
    expected: attributes('GET', 'aborted', 200),
  },
  {
    name: 'an unknown method',
    method: 'PROPFIND',
    handler: (_request, response) => response.end(),
    client: readAll,
    expected: attributes('_OTHER', 'completed', 200),
  },
];

for (const { name, method, handler, client, expected } of cases) {
  test(`API-49 ${name} is recorded once`, async () => {
    const recorded = await observe(handler, client, method);
    assert.equal(recorded.length, 1);
    const [{ scope, descriptor, dataPoints }] = recorded;
    assert.equal(scope, 'offscreen.http');
    assert.equal(descriptor.name, 'http.server.request.duration');
    assert.equal(descriptor.unit, 's');
    assert.equal(dataPoints.length, 1);
    assert.deepEqual(dataPoints[0].attributes, expected);
    assert.equal(dataPoints[0].value.count, 1);
  });
}

test('API-49 the duration is in seconds, in the standard buckets', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const [{ dataPoints }] = await observe((_request, response) => {
    now += 120;
    response.end();
  }, readAll);
  const { sum, buckets } = dataPoints[0].value;
  assert.equal(sum, 0.12);
  assert.deepEqual(
    buckets.boundaries,
    [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10],
  );
});

test('API-63 a failing meter leaves the response alone', async () => {
  metrics.disable();
  metrics.setGlobalMeterProvider({
    getMeter: () => ({
      createHistogram: () => ({
        record: () => {
          throw new Error('meter failed');
        },
      }),
    }),
  });
  const server = express();
  server.use(requestMetrics());
  server.get('/', (_request, response) => response.end('ok'));
  const { fetch, url } = await inMemory(server);
  for (let i = 0; i < 2; i++) {
    assert.equal(await (await fetch(url)).text(), 'ok');
  }
});

for (const [name, startSpan] of [
  [
    'cannot start a span',
    () => {
      throw new Error('tracer failed');
    },
  ],
  [
    'cannot end a span',
    () => ({
      spanContext: () => ({ traceId: '', spanId: '', traceFlags: 0 }),
      updateName: () => {
        throw new Error('span failed');
      },
    }),
  ],
]) {
  test(`API-63 a tracer that ${name} leaves the response and the metric alone`, async (t) => {
    const collect = recording();
    trace.disable();
    trace.setGlobalTracerProvider({ getTracer: () => ({ startSpan }) });
    t.after(() => trace.disable());
    const server = express();
    server.use(requestMetrics());
    server.get('/', (_request, response) => response.end('ok'));
    const { fetch, url } = await inMemory(server);
    assert.equal(await (await fetch(url)).text(), 'ok');
    const [{ dataPoints }] = await collect();
    assert.equal(dataPoints[0].value.count, 1);
  });
}

const silent = createLogger(
  { serviceName: 'game-api', level: 'silent' },
  {
    write: () => {
      void 0;
    },
  },
);

for (const [name, logger] of [
  ['without a logger', undefined],
  ['with logging silenced', silent],
]) {
  test(`API-49 the application records its requests ${name}`, async () => {
    const collect = recording();
    const database = {
      close: async () => {
        void 0;
      },
      db: {},
      checkConnection: async () => {
        void 0;
      },
    };
    const origin = 'http://localhost:3000';
    const { auth, sessions } = createAuthnServices(database.db, {
      origin,
      secret: 'request-metrics-placeholder-secret-1234',
      githubClientId: 'test',
      githubClientSecret: 'test',
    });
    const app = await createApp(database, { auth, sessions }, origin, {
      logger,
    });
    const { fetch, url } = await inMemory(app);
    await fetch(`${url}/healthz/live`);
    await fetch(`${url}/api/nothing-here`);
    // Refused by middleware before any Nest handler.
    await fetch(`${url}/api/anything`, {
      method: 'POST',
      headers: { origin: 'http://evil.example' },
    });
    await app.close();
    const [{ dataPoints }] = await collect();
    assert.deepEqual(
      dataPoints
        .map(({ attributes: a, value }) => [
          a['http.request.method'],
          a['http.response.status_code'],
          value.count,
        ])
        .sort(),
      [
        ['GET', 200, 1],
        ['GET', 404, 1],
        ['POST', 403, 1],
      ],
    );
  });
}
