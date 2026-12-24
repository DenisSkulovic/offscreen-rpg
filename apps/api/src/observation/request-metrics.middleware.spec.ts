import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import {
  metrics,
  trace,
  type Span,
  type Tracer,
  type TracerProvider,
} from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import {
  exchange,
  type ExchangeInput,
} from '../../test/fixtures/observation-exchange.js';
import { ended, lastEnded } from '../../test/fixtures/observation-telemetry.js';
import { stub } from '../../test/fixtures/stub.js';
import { RequestMetricsMiddleware } from './request-metrics.middleware.js';

class CollectingReader extends MetricReader {
  protected override onForceFlush(): Promise<void> {
    return Promise.resolve();
  }
  protected override onShutdown(): Promise<void> {
    return Promise.resolve();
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
      list
        // The telemetry startup's own instruments are not the API's.
        .filter(() => scope.name === 'offscreen.http')
        .map((metric) => ({ scope: scope.name, ...metric })),
    );
  };
}

type Exchange = ReturnType<typeof exchange>;

/** Serves one request behind the real middleware and lets `serve` answer or abandon it. */
async function observe(
  serve: (served: Exchange) => Promise<void>,
  input: ExchangeInput = {},
) {
  const collect = recording();
  const served = exchange({
    url: '/things/SECRET-PATH?token=SECRET-QUERY',
    headers: { authorization: 'Bearer SECRET-BEARER' },
    route: '/things/:id',
    ...input,
  });
  let passedOn = false;
  new RequestMetricsMiddleware().use(served.request, served.response, () => {
    passedOn = true;
  });
  assert.ok(passedOn);
  await serve(served);
  // The connection closing after a finished response records nothing more.
  if (!served.response.closed) {
    await served.disconnect();
  }
  const recorded = await collect();
  assert.ok(!JSON.stringify(recorded).includes('SECRET'), 'no raw content');
  return recorded;
}

const attributes = (method: string, outcome: string, status?: number) => ({
  'http.request.method': method,
  'offscreen.http.outcome': outcome,
  ...(status && { 'http.response.status_code': status }),
});

const cases: {
  name: string;
  method?: string;
  serve: (served: Exchange) => Promise<void>;
  expected: Record<string, unknown>;
}[] = [
  {
    name: 'a completed 200',
    serve: ({ complete }) => complete('ok'),
    expected: attributes('GET', 'completed', 200),
  },
  {
    name: 'a completed 500',
    serve: ({ response, complete }) => {
      response.statusCode = 500;
      return complete('SECRET-BODY');
    },
    expected: attributes('GET', 'completed', 500),
  },
  {
    name: 'a completed streaming response',
    serve: ({ response, complete }) => {
      response.write('first');
      return complete('last');
    },
    expected: attributes('GET', 'completed', 200),
  },
  {
    name: 'a disconnect before the headers',
    serve: ({ disconnect }) => disconnect(),
    expected: attributes('GET', 'aborted'),
  },
  {
    name: 'a disconnect after the headers',
    serve: ({ response, disconnect }) => {
      response.write('SECRET-CHUNK');
      return disconnect();
    },
    expected: attributes('GET', 'aborted', 200),
  },
  {
    name: 'an unknown method',
    method: 'PROPFIND',
    serve: ({ complete }) => complete(),
    expected: attributes('_OTHER', 'completed', 200),
  },
];

for (const { name, method, serve, expected } of cases) {
  test(`API-49 ${name} is recorded once`, async () => {
    const recorded = await observe(serve, method ? { method } : {});
    assert.equal(recorded.length, 1);
    const metric = recorded[0];
    assert.equal(metric?.scope, 'offscreen.http');
    assert.equal(metric.descriptor.name, 'http.server.request.duration');
    assert.equal(metric.descriptor.unit, 's');
    assert.equal(metric.dataPoints.length, 1);
    assert.deepEqual(metric.dataPoints[0]?.attributes, expected);
    assert.partialDeepStrictEqual(metric.dataPoints[0], {
      value: { count: 1 },
    });
  });
}

test('API-49 the duration is in seconds, in the standard buckets', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const [metric] = await observe(({ complete }) => {
    now += 120;
    return complete();
  });
  assert.partialDeepStrictEqual(metric?.dataPoints[0], {
    value: {
      sum: 0.12,
      buckets: {
        boundaries: [
          0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5,
          10,
        ],
      },
    },
  });
});

test('API-49 API-51 the request runs inside its span, and one description ends both', async () => {
  const collect = recording();
  const served = exchange({ route: '/api/me' });
  const before = ended.length;
  let active: string | undefined;
  new RequestMetricsMiddleware().use(served.request, served.response, () => {
    active = trace.getActiveSpan()?.spanContext().spanId;
  });
  await served.complete();
  await served.disconnect();
  assert.equal(ended.length, before + 1);
  assert.equal(lastEnded().name, 'GET /api/me');
  assert.equal(lastEnded().spanContext().spanId, active);
  assert.deepEqual(lastEnded().attributes, {
    'http.request.method': 'GET',
    'http.route': '/api/me',
    'http.response.status_code': 200,
    'offscreen.http.outcome': 'completed',
  });
  const [metric] = await collect();
  assert.deepEqual(metric?.dataPoints[0]?.attributes, {
    ...attributes('GET', 'completed', 200),
    'http.route': '/api/me',
  });
});

test('API-63 a failing meter leaves the response alone', async () => {
  metrics.disable();
  metrics.setGlobalMeterProvider({
    getMeter: () =>
      stub<ReturnType<typeof metrics.getMeter>>({
        createHistogram: () => ({
          record: () => {
            throw new Error('meter failed');
          },
        }),
      }),
  });
  const middleware = new RequestMetricsMiddleware();
  for (let i = 0; i < 2; i++) {
    const served = exchange();
    middleware.use(served.request, served.response, () => {
      void 0;
    });
    await served.complete('ok');
    assert.equal(served.response.writableFinished, true);
  }
});

// Last: they replace the global tracer provider.
const tracerFaults: [string, Tracer['startSpan']][] = [
  [
    'cannot start a span',
    () => {
      throw new Error('tracer failed');
    },
  ],
  [
    'cannot end a span',
    () =>
      stub<Span>({
        spanContext: () => ({ traceId: '', spanId: '', traceFlags: 0 }),
        updateName: () => {
          throw new Error('span failed');
        },
      }),
  ],
];
for (const [name, startSpan] of tracerFaults) {
  test(`API-63 a tracer that ${name} leaves the response and the metric alone`, async () => {
    const collect = recording();
    trace.disable();
    trace.setGlobalTracerProvider(
      stub<TracerProvider>({
        getTracer: () => stub<Tracer>({ startSpan }),
      }),
    );
    onTestFinished(() => {
      trace.disable();
    });
    const served = exchange();
    let passedOn = 0;
    new RequestMetricsMiddleware().use(served.request, served.response, () => {
      passedOn += 1;
    });
    await served.complete('ok');
    assert.equal(passedOn, 1);
    const [metric] = await collect();
    assert.partialDeepStrictEqual(metric?.dataPoints[0], {
      value: { count: 1 },
    });
  });
}
