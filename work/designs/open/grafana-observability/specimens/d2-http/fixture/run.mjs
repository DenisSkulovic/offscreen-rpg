/* global process, console, setTimeout, Buffer */
// node run.mjs <variant>   Telemetry setup mirrors packages/foundation/observability startTelemetry.
import { register } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  InMemoryLogRecordExporter,
  SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs';
import {
  AggregationTemporality,
  AggregationType,
  InMemoryMetricExporter,
  PeriodicExportingMetricReader,
  createAllowListAttributesProcessor,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace-base';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';

const variant = process.argv[2];
const raw = variant === 'default';
const traces = variant !== 'metrics-only' && variant !== 'otlp-metrics-only';
const useExpress = variant !== 'http-only';
const otlp = variant.startsWith('otlp');

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

const spans = new InMemorySpanExporter();
const logs = new InMemoryLogRecordExporter();
const metrics = new InMemoryMetricExporter(AggregationTemporality.DELTA);
const url = process.env.OTLP_URL;
const reader = new PeriodicExportingMetricReader({
  exporter: otlp ? new OTLPMetricExporter({ url }) : metrics,
  exportIntervalMillis: 600_000,
});
const logProcessor = new SimpleLogRecordProcessor({
  exporter: otlp ? new OTLPLogExporter({ url }) : logs,
});

// "proposed" controls: everything below is a native option.
const DROP_AT_START = [
  'url.path',
  'url.query',
  'client.address',
  'network.peer.address',
  'network.peer.port',
  'user_agent.original',
  'server.address',
  'server.port',
  'http.request.method_original',
];
const httpConfig = raw
  ? {}
  : {
      disableOutgoingRequestInstrumentation: variant === 'incoming-only',
      startIncomingSpanHook: () =>
        Object.fromEntries(DROP_AT_START.map((k) => [k, undefined])),
    };
const expressConfig = raw
  ? {}
  : { ignoreLayersType: ['middleware', 'router', 'request_handler'] };
const views = raw
  ? []
  : [
      {
        instrumentName: 'http.server.request.duration',
        meterName: '@opentelemetry/instrumentation-http',
        attributesProcessors: [
          createAllowListAttributesProcessor([
            'http.request.method',
            'http.route',
            'http.response.status_code',
            'error.type',
          ]),
        ],
      },
      {
        instrumentName: 'http.client.request.duration',
        aggregation: { type: AggregationType.DROP },
      },
    ];

const sdk = new NodeSDK({
  autoDetectResources: false,
  resource: resourceFromAttributes({
    'service.name': 'game-api',
    'service.instance.id': randomUUID(),
    'deployment.environment.name': 'development',
  }),
  logRecordProcessors: [logProcessor],
  metricReaders: [reader],
  views,
  spanProcessors: traces ? [new SimpleSpanProcessor(spans)] : [],
  ...(traces
    ? { sampler: new TraceIdRatioBasedSampler(variant === 'unsampled' ? 0 : 1) }
    : {}),
  ...(raw ? {} : { textMapPropagator: new W3CTraceContextPropagator() }),
  instrumentations: [
    new PinoInstrumentation(
      variant === 'no-log-correlation' ? { disableLogCorrelation: true } : {},
    ),
    new HttpInstrumentation(httpConfig),
    ...(useExpress ? [new ExpressInstrumentation(expressConfig)] : []),
  ],
});
sdk.start();

const net = await import('node:net');
const tls = await import('node:tls');

// raw TCP sink for outgoing calls: records exactly the headers that left the process
const outgoing = [];
const sink = net.createServer((s) =>
  s.once('data', (d) => {
    outgoing.push(
      String(d)
        .split('\r\n')
        .filter((l) => /^(GET|traceparent|tracestate|baggage)/i.test(l)),
    );
    s.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
  }),
);
await new Promise((r) => sink.listen(0, '127.0.0.1', r));
process.env.SINK_PORT = String(sink.address().port);

const { createApp, stdout } = await import('./app.mjs');
const https =
  variant === 'https'
    ? { key: readFileSync('tls.key'), cert: readFileSync('tls.crt') }
    : undefined;
const app = await createApp(https);
const port = app.getHttpServer().address().port;

// raw-socket client, so the client side is never instrumented
function send({ method, path, headers = {}, body, abortAfterMs }) {
  return new Promise((resolve) => {
    const sock = https
      ? tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false })
      : net.connect(port, '127.0.0.1');
    let data = '';
    const h = {
      host: 'sentinel-host.test:8443',
      connection: 'close',
      ...headers,
      ...(body && { 'content-length': Buffer.byteLength(body) }),
    };
    sock.write(
      `${method} ${path} HTTP/1.1\r\n${Object.entries(h)
        .map(([k, v]) => `${k}: ${v}\r\n`)
        .join('')}\r\n${body ?? ''}`,
    );
    sock.on('data', (d) => (data += d));
    sock.on('close', () => resolve(data.split(' ')[1] ?? 'no-response'));
    sock.on('error', () => {});
    if (abortAfterMs) setTimeout(() => sock.destroy(), abortAfterMs);
  });
}

const secrets = {
  authorization: 'Bearer SENTINEL-BEARER',
  cookie: 'x.session_token=SENTINEL-COOKIE',
  'user-agent': 'SENTINEL-UA',
  'x-forwarded-for': '203.0.113.77',
  baggage: 'user=SENTINEL-BAGGAGE',
};
const q = '?token=SENTINEL-QUERY&sig=SENTINEL-SIG';
const ok = { origin: 'https://app.test', 'content-type': 'application/json' };
const cases = [
  ['200-static', 'GET', '/api/stories/home'],
  ['200-param', 'GET', `/api/stories/SENTINEL-PATH-1${q}`],
  ['200-two-params', 'GET', '/api/stories/SENTINEL-PATH-2/publications/777'],
  ['404-under-api', 'GET', `/api/nope/SENTINEL-PATH-404${q}`],
  ['404-root', 'GET', '/SENTINEL-PATH-ROOT'],
  ['404-trailing-slash', 'GET', '/api/stories/home/'],
  ['404-head', 'HEAD', '/api/stories/home'],
  ['500-nest-throw', 'GET', '/api/stories/SENTINEL-PATH-3/boom'],
  ['500-express-next', 'POST', '/api/auth/sign-in/social', ok, '{}'],
  [
    '403-origin',
    'PUT',
    '/api/stories/SENTINEL-PATH-4/decisions/op',
    { origin: 'https://evil.test' },
  ],
  [
    '401-launch-parser',
    'POST',
    '/api/stories/launch-quotes',
    { ...ok, cookie: '' },
    '{}',
  ],
  [
    '400-bad-json',
    'PUT',
    '/api/stories/SENTINEL-PATH-5/decisions/op',
    ok,
    '{SENTINEL-BODY',
  ],
  ['health', 'GET', '/healthz/live'],
  ['unknown-method', 'SENTINELBREW', '/api/stories/home'],
  ['propfind', 'PROPFIND', '/api/stories/home'],
  [
    'abort-before-headers',
    'GET',
    '/api/stories/SENTINEL-PATH-6/slow',
    {},
    undefined,
    150,
  ],
  [
    'abort-sse',
    'GET',
    '/api/stories/SENTINEL-PATH-7/events',
    {},
    undefined,
    150,
  ],
  ['outbound', 'GET', '/api/stories/SENTINEL-PATH-8/outbound'],
  ['no-traceparent', 'GET', '/api/stories/home'],
];

const kind = ['INTERNAL', 'SERVER', 'CLIENT', 'PRODUCER', 'CONSUMER'];
const out = { variant, cases: [] };
let n = 0;
for (const [name, method, path, extra = {}, body, abortAfterMs] of cases) {
  const traceId = (++n).toString(16).padStart(32, 'a');
  const trace =
    name === 'no-traceparent'
      ? {}
      : {
          traceparent: `00-${traceId}-b7ad6b7169203331-01`,
          tracestate: 'vendor=SENTINEL-TRACESTATE',
        };
  const marks = [
    spans.getFinishedSpans().length,
    logs.getFinishedLogRecords().length,
    stdout.length,
    metrics.getMetrics().length,
    outgoing.length,
  ];
  const status = await send({
    method,
    path,
    headers: { ...secrets, ...trace, ...extra },
    body,
    abortAfterMs,
  });
  await sleep(120);
  await reader.forceFlush();
  out.cases.push({
    name,
    method,
    status,
    sentTraceId: trace.traceparent && traceId,
    spans: spans
      .getFinishedSpans()
      .slice(marks[0])
      .map((s) => ({
        name: s.name,
        kind: kind[s.kind],
        scope: s.instrumentationScope,
        traceId: s.spanContext().traceId,
        traceFlags: s.spanContext().traceFlags,
        traceState: s.spanContext().traceState?.serialize(),
        parent: s.parentSpanContext?.spanId,
        attributes: s.attributes,
        events: s.events.map(({ name, attributes }) => ({ name, attributes })),
        links: s.links,
        status: s.status,
      })),
    metrics: metrics
      .getMetrics()
      .slice(marks[3])
      .flatMap((rm) => rm.scopeMetrics)
      .flatMap((sm) =>
        sm.metrics.map((m) => ({
          scope: sm.scope,
          name: m.descriptor.name,
          unit: m.descriptor.unit,
          type: m.dataPointType,
          points: m.dataPoints.map((p) => ({
            attributes: p.attributes,
            count: p.value.count,
            sum: p.value.sum,
            boundaries: p.value.buckets?.boundaries,
          })),
        })),
      )
      .filter((m) => m.points.length),
    logs: logs
      .getFinishedLogRecords()
      .slice(marks[1])
      .map((l) => ({
        scope: l.instrumentationScope,
        body: l.body,
        severity: l.severityNumber,
        attributes: l.attributes,
        traceId: l.spanContext?.traceId,
        spanId: l.spanContext?.spanId,
        traceFlags: l.spanContext?.traceFlags,
      })),
    stdout: stdout.slice(marks[2]),
    outgoing: outgoing.slice(marks[4]),
  });
}
await app.close().catch(() => {});
sink.close();
await sdk.shutdown().catch((e) => console.error('shutdown', e.message));
mkdirSync('out', { recursive: true });
writeFileSync(`out/${variant}.json`, JSON.stringify(out, null, 1));
process.exit(0);
