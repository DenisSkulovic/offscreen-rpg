// node run.mjs <variant>   (needs PGPORT; see ../README.md)
//
// off          no pg instrumentation: the SQL baseline
// raw          instrumentation as shipped (only enhancedDatabaseReporting:false), spans exported
// admission    Views; spans left to a drop processor like the API's `admitSpan`
// recommended  Views; instrumentation given a no-op tracer; connect spans off
// worker       as recommended, without any tracer provider (the Worker's shape)
// worker-raw   no Views, no tracer override, no tracer provider
import { register, createRequire } from 'node:module';
import { createServer } from 'node:net';
import { writeFileSync, mkdirSync } from 'node:fs';
import {
  context,
  metrics,
  trace,
  ProxyTracerProvider,
  SpanKind,
  diag,
  DiagLogLevel,
} from '@opentelemetry/api';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  AggregationTemporality,
  AggregationType,
  MetricReader,
  createAllowListAttributesProcessor,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TraceIdRatioBasedSampler,
} from '@opentelemetry/sdk-trace-base';

const variant = process.argv[2];
const PG = '@opentelemetry/instrumentation-pg';
const traced = !variant.startsWith('worker');
const views = ['admission', 'recommended', 'worker'].includes(variant);
const noopTracer = ['recommended', 'worker'].includes(variant);

const warnings = [];
const note = (...parts) => warnings.push(parts.join(' ').slice(0, 300));
diag.setLogger(
  { error: note, warn: note, info() {}, debug() {}, verbose() {} },
  DiagLogLevel.WARN,
);

register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

/** Delta, so each case reads only its own observations. */
class Reader extends MetricReader {
  constructor() {
    super({
      aggregationTemporalitySelector: () => AggregationTemporality.DELTA,
    });
  }
  async onForceFlush() {}
  async onShutdown() {}
}
const reader = new Reader();
const spans = new InMemorySpanExporter();
const simple = new SimpleSpanProcessor(spans);
/** What the API does today: only its own scopes reach the export queue. */
const onlyApiScopes = {
  onStart() {},
  onEnd(span) {
    if (span.instrumentationScope.name.startsWith('offscreen.'))
      simple.onEnd(span);
  },
  forceFlush: () => simple.forceFlush(),
  shutdown: () => simple.shutdown(),
};

const instrumentation =
  variant === 'off'
    ? undefined
    : new PgInstrumentation({
        enhancedDatabaseReporting: false,
        addSqlCommenterCommentToQueries: false,
        enableTraceContextPropagation: false,
        ignoreConnectSpans: noopTracer,
      });

const sdk = new NodeSDK({
  autoDetectResources: false,
  resource: resourceFromAttributes({ 'service.name': 'specimen' }),
  metricReaders: [reader],
  logRecordProcessors: [],
  spanProcessors: traced ? [variant === 'raw' ? simple : onlyApiScopes] : [],
  ...(traced && { sampler: new TraceIdRatioBasedSampler(1) }),
  instrumentations: [
    new PinoInstrumentation(),
    ...(instrumentation ? [instrumentation] : []),
  ],
  ...(views && {
    views: [
      {
        meterName: PG,
        instrumentName: 'db.client.operation.duration',
        attributesProcessors: [
          createAllowListAttributesProcessor(['db.system.name', 'error.type']),
        ],
      },
      ...['count', 'pending_requests', 'max'].map((name) => ({
        meterName: PG,
        instrumentName: `db.client.connection.${name}`,
        aggregation: { type: AggregationType.DROP },
      })),
    ],
  }),
});
sdk.start();
// After start(), which registers the instrumentation against the global tracer.
if (noopTracer) instrumentation.setTracerProvider(new ProxyTracerProvider());

const require = createRequire(import.meta.url);
const { createDatabase, sql, pg } = require('./db.cjs');
const { pino } = await import('pino');
const logLines = [];
const logger = pino(
  { base: {} },
  { write: (line) => logLines.push(JSON.parse(line)) },
);

// Stands for the GAME-OBS-09A meter: same instrument names, another scope.
metrics
  .getMeter('offscreen.db.pool')
  .createObservableUpDownCounter('db.client.connection.count', {
    unit: '{connection}',
  })
  .addCallback((result) =>
    result.observe(1, { 'db.client.connection.pool.name': 'runtime' }),
  );

const port = Number(process.env.PGPORT);
const base = {
  host: '127.0.0.1',
  port,
  database: `canarydb_${variant.replace('-', '_')}`,
};
const config = {
  ...base,
  user: 'canaryuser',
  password: 'canarypassword',
  application_name: 'canaryapp',
};

const results = [];
const metricShapes = new Map();
const otherMetrics = new Set();
async function collect() {
  const { resourceMetrics, errors } = await reader.collect();
  if (errors.length) note('collect errors', String(errors[0]));
  const observed = [];
  for (const { scope, metrics: list } of resourceMetrics.scopeMetrics) {
    for (const metric of list) {
      const { name, unit } = metric.descriptor;
      if (name !== 'db.client.operation.duration') {
        if (metric.dataPoints.length) otherMetrics.add(`${scope.name} ${name}`);
        continue;
      }
      for (const point of metric.dataPoints) {
        metricShapes.set(`${scope.name}|${scope.version}`, {
          scope: scope.name,
          version: scope.version,
          name,
          unit,
          type: metric.dataPointType,
          boundaries: point.value.buckets.boundaries,
        });
        if (point.value.count) {
          observed.push({
            attributes: point.attributes,
            count: point.value.count,
            seconds: Number(point.value.sum.toFixed(4)),
          });
        }
      }
    }
  }
  return observed;
}

async function step(name, work) {
  let outcome = 'ok';
  let errorCode;
  const started = performance.now();
  try {
    await work();
  } catch (error) {
    outcome = 'error';
    const cause = error.cause ?? error;
    errorCode = cause.code ?? `(no code: ${cause.message.slice(0, 40)})`;
  }
  const wallSeconds = Number(((performance.now() - started) / 1000).toFixed(4));
  await new Promise((resolve) => setTimeout(resolve, 20));
  const observed = await collect();
  results.push({ case: name, outcome, errorCode, wallSeconds, observed });
}

const runtime = createDatabase({
  ...config,
  max: 2,
  statement_timeout: 10_000,
});
const second = createDatabase({
  ...config,
  max: 1,
  application_name: 'canaryapp2',
});
const { pool, db } = runtime;
const direct = new pg.Client(config);

await step('direct client connect', () => direct.connect());
await step('direct promise query ok', () =>
  direct.query('SELECT $1::text AS canarysql', ['canaryparam']),
);
await step('direct promise query unique violation', () =>
  direct.query('INSERT INTO t(id) VALUES ($1)', [1]),
);
await step(
  'direct callback query unique violation',
  () =>
    new Promise((resolve, reject) =>
      direct.query('INSERT INTO t(id) VALUES ($1)', [1], (error) =>
        error ? reject(error) : resolve(),
      ),
    ),
);
await step('pooled query ok', () =>
  pool.query('SELECT $1::text AS canarysql', ['canaryparam']),
);
await step('pooled query unique violation', () =>
  pool.query('INSERT INTO t(id) VALUES ($1)', [1]),
);
await step('prepared statement name', () =>
  pool.query({ name: 'canaryplan', text: 'SELECT $1::int', values: [1] }),
);
await step('leading comment and newline', () =>
  pool.query('/*canarycomment*/\nSELECT\n1 AS canarycolumn'),
);
await step('drizzle query ok', () =>
  db.execute(sql`select ${'canaryparam'}::text as canarysql`),
);
await step('drizzle query unique violation', () =>
  db.execute(sql`insert into t(id) values (${1})`),
);
await step('transaction commit (begin, insert, commit)', () =>
  db.transaction(async (tx) => {
    await tx.execute(sql`insert into t(id) values (${2})`);
  }),
);
await step('transaction constraint violation (begin, insert, rollback)', () =>
  db.transaction(async (tx) => {
    await tx.execute(sql`insert into t(id) values (${1})`);
  }),
);
await step('transaction thrown by application (begin, rollback)', () =>
  db.transaction(async () => {
    throw new Error('application');
  }),
);
await step('deferred constraint fails at commit', () =>
  db.transaction(async (tx) => {
    await tx.execute(sql`insert into d(id) values (${999})`);
  }),
);
await step('statement timeout, pooled', () =>
  pool.query({ text: 'SET statement_timeout = 50; SELECT pg_sleep(1)' }),
);
await pool.query('SET statement_timeout = 10000');
await collect();
await step(
  'statement timeout, in transaction (begin, set, sleep, rollback)',
  () =>
    db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = 50`);
      await tx.execute(sql`select pg_sleep(1)`);
    }),
);
await step('client query_timeout, pooled', () =>
  pool.query({ text: 'SELECT pg_sleep(0.4)', query_timeout: 50 }),
);
await new Promise((resolve) => setTimeout(resolve, 600));
await collect();
await step('server terminates the connection, pooled', () =>
  pool.query('SELECT pg_terminate_backend(pg_backend_pid())'),
);
await step('server terminates the connection, direct promise', async () => {
  const doomed = new pg.Client(config);
  doomed.on('error', () => {});
  await doomed.connect();
  await doomed.query('SELECT pg_terminate_backend(pg_backend_pid())');
});

const unused = createServer();
await new Promise((resolve) => unused.listen(0, '127.0.0.1', resolve));
const closedPort = unused.address().port;
await new Promise((resolve) => unused.close(resolve));
await step('connection refused, pooled', async () => {
  const refused = createDatabase({ ...config, port: closedPort });
  try {
    await refused.pool.query('SELECT 1');
  } finally {
    await refused.pool.end();
  }
});
await step('wrong password, pooled', async () => {
  const wrong = createDatabase({ ...config, password: 'canarywrong' });
  try {
    await wrong.pool.query('SELECT 1');
  } finally {
    await wrong.pool.end();
  }
});
await step('pool acquisition timeout', async () => {
  const tiny = createDatabase({
    ...config,
    max: 1,
    connectionTimeoutMillis: 100,
  });
  const held = await tiny.pool.connect();
  try {
    await tiny.pool.query('SELECT 1');
  } finally {
    held.release();
    await tiny.pool.end();
  }
});
await step('wait for a pool connection is outside the duration', async () => {
  const held = await second.pool.connect();
  const waiting = second.pool.query('SELECT 1 AS waited');
  await new Promise((resolve) => setTimeout(resolve, 300));
  held.release();
  await waiting;
});
await step(
  'wait behind another query on one client is inside the duration',
  async () => {
    await Promise.all([
      direct.query('SELECT pg_sleep(0.2)'),
      direct.query('SELECT 1 AS queued'),
    ]);
  },
);
await step('two pools at once', () =>
  Promise.all([
    pool.query('SELECT 1 AS one'),
    second.db.execute(sql`select 2`),
  ]),
);

// Request-like context, as `request-metrics.ts` and `operation-tracing.ts` build it.
const correlation = [];
const ids = (span) =>
  span && `${span.spanContext().traceId}/${span.spanContext().spanId}`;
const tracer = trace.getTracer('offscreen.http');
const where = (label, expected) => {
  logger.info(label);
  const line = logLines.at(-1);
  correlation.push({
    at: label,
    logged: line.trace_id ? `${line.trace_id}/${line.span_id}` : null,
    expected: expected ?? null,
    activeSpan: ids(trace.getSpan(context.active())) ?? null,
  });
};
const fresh = createDatabase({ ...config, max: 1 });
await step('queries inside request and operation spans', () =>
  tracer.startActiveSpan(
    'GET /request',
    { kind: SpanKind.SERVER },
    async (request) => {
      const expected = request.isRecording() ? ids(request) : undefined;
      await fresh.pool.query('SELECT 1');
      where('after first pooled query, new connection', expected);
      await trace
        .getTracer('offscreen.api.operations')
        .startActiveSpan('story.read_view', async (operation) => {
          const inner = operation.isRecording() ? ids(operation) : undefined;
          await fresh.db.execute(sql`select 1`);
          where('after drizzle query in operation', inner);
          await new Promise((resolve) =>
            fresh.pool.query('SELECT 1', () => {
              where('inside pooled query callback', inner);
              resolve();
            }),
          );
          await fresh.db.transaction(async (tx) => {
            await tx.execute(sql`select 1`);
            where('inside transaction', inner);
          });
          const held = await fresh.pool.connect();
          where('after pool.connect', inner);
          held.release();
          operation.end();
        });
      request.end();
    },
  ),
);
await step(
  'query outside any request, on a connection opened inside one',
  async () => {
    await fresh.pool.query('SELECT 1');
    where('outside a request');
  },
);

await direct.end();
await Promise.all([pool.end(), second.pool.end(), fresh.pool.end()]);
await collect();

const exported = spans.getFinishedSpans().map((span) => ({
  scope: span.instrumentationScope.name,
  name: span.name,
  attributes: span.attributes,
  status: span.status,
  events: span.events.map((event) => event.attributes),
}));
const canaries = (value) =>
  [...new Set(JSON.stringify(value).match(/canary[a-z_0-9]*/gi) ?? [])].sort();
const every = results.flatMap((result) => result.observed);
const report = {
  variant,
  metricShapes: [...metricShapes.values()],
  attributeKeys: [
    ...new Set(every.flatMap(({ attributes }) => Object.keys(attributes))),
  ].sort(),
  errorTypes: [
    ...new Set(
      every.map(({ attributes }) => attributes['error.type']).filter(Boolean),
    ),
  ],
  canariesInMetrics: canaries(every),
  portInMetrics: JSON.stringify(every.map((o) => o.attributes)).includes(
    String(port),
  ),
  otherMetrics: [...otherMetrics].sort(),
  spanScopes: Object.fromEntries(
    Object.entries(Object.groupBy(exported, (span) => span.scope)).map(
      ([k, v]) => [k, v.length],
    ),
  ),
  canariesInSpans: canaries(exported.filter((span) => span.scope === PG)),
  cases: results,
  correlation,
  warnings: [...new Set(warnings)],
};
mkdirSync('evidence', { recursive: true });
writeFileSync(
  `evidence/${variant}.json`,
  JSON.stringify(report, null, 1) + '\n',
);
await sdk.shutdown();
