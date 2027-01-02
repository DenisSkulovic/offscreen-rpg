// The metrics that the dashboards of the development group draw, as the applications name them. Each is
// measured twice by one instance, because a rate needs two points.
import { randomUUID } from 'node:crypto';
import type { Attributes } from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';

type Kind = 'counter' | 'gauge' | 'seconds' | 'histogram' | 'amounts';

type Measurement = readonly [name: string, kind: Kind, Attributes];

const request = (outcome: string, status?: number): Attributes => ({
  'http.request.method': 'GET',
  'http.route': '/probe/:id',
  'offscreen.http.outcome': outcome,
  ...(status !== undefined && { 'http.response.status_code': status }),
});

const REQUESTS: readonly Measurement[] = [
  request('completed', 200),
  request('completed', 500),
  request('aborted'),
].map((attributes) => ['http.server.request.duration', 'seconds', attributes]);

const POOL = { 'db.client.connection.pool.name': 'probe' };

/** What every process sends, and by which a dashboard knows its last report. */
const REPORT: Measurement = ['nodejs.eventloop.utilization', 'gauge', {}];

const PROCESS: readonly Measurement[] = [
  REPORT,
  ['v8js.memory.heap.used', 'gauge', { 'v8js.heap.space.name': 'new_space' }],
  [
    'db.client.connection.count',
    'gauge',
    { ...POOL, 'db.client.connection.state': 'used' },
  ],
  [
    'offscreen.http.stream.open',
    'gauge',
    { 'offscreen.stream.kind': 'participant' },
  ],
  [
    'offscreen.http.stream.ended',
    'counter',
    {
      'offscreen.stream.kind': 'participant',
      'offscreen.stream.end': 'reader_left',
    },
  ],
  ['db.client.connection.limit', 'gauge', POOL],
  ['db.client.connection.pending_requests', 'gauge', POOL],
  [
    'db.client.operation.duration',
    'seconds',
    { 'db.system.name': 'postgresql' },
  ],
];

const VITALS = (
  [
    ['largest_contentful_paint', 'seconds'],
    ['interaction_to_next_paint', 'seconds'],
    ['cumulative_layout_shift', 'histogram'],
  ] as const
).map(([name, kind]): Measurement => [
  `offscreen.web.vitals.${name}`,
  kind,
  { 'http.route': '/probe/:id' },
]);

const SOURCE = {
  'messaging.system': 'temporal',
  'messaging.destination.name': 'probe',
  'offscreen.worker.role': 'story-play',
};

const UNIT = { ...SOURCE, 'offscreen.worker.unit.kind': 'attemptRun' };

const WORK: readonly Measurement[] = [
  ['offscreen.worker.unit.active', 'gauge', UNIT],
  ['offscreen.worker.unit.limit', 'gauge', SOURCE],
  ...['completed', 'dead_lettered'].map((outcome): Measurement => [
    'messaging.process.duration',
    'seconds',
    { ...UNIT, 'offscreen.worker.outcome': outcome },
  ]),
  ['offscreen.worker.unit.unstarted', 'counter', UNIT],
  ['offscreen.worker.unit.wait.duration', 'seconds', UNIT],
  ['offscreen.worker.drain.duration', 'seconds', SOURCE],
  ['offscreen.worker.drain.units_stopped', 'counter', UNIT],
  ['offscreen.worker.source.connected', 'gauge', SOURCE],
];

/** A call to a dependency that completed and one that failed, by what was called. */
const calls = (
  name: string,
  prefix: string,
  called: Attributes,
  failed: string,
): Measurement[] =>
  ['completed', failed].map((outcome) => [
    name,
    'seconds',
    { ...called, [`${prefix}.outcome`]: outcome },
  ]);

const CACHE = { 'offscreen.cache.name': 'probe' };

const DEPENDENCIES: readonly Measurement[] = [
  ...calls(
    'offscreen.redis.command.duration',
    'offscreen.redis',
    { 'offscreen.redis.command': 'get' },
    'timeout',
  ),
  ...calls(
    'offscreen.object_storage.operation.duration',
    'offscreen.object_storage',
    { 'offscreen.object_storage.operation': 'get' },
    'unavailable',
  ),
  ...calls(
    'offscreen.temporal.workflow.start.duration',
    'offscreen.temporal',
    { 'offscreen.temporal.workflow_type': 'probe' },
    'unavailable',
  ),
  ...calls(
    'offscreen.billing.stripe.operation.duration',
    'offscreen.billing.stripe',
    { 'offscreen.billing.stripe.operation': 'read_price' },
    'server_error',
  ),
  ...['hit', 'miss'].map((outcome): Measurement => [
    'offscreen.cache.requests',
    'counter',
    { ...CACHE, 'offscreen.cache.outcome': outcome },
  ]),
  ['offscreen.cache.load.duration', 'seconds', CACHE],
  ['offscreen.cache.evictions', 'counter', CACHE],
];

const MODEL = {
  'gen_ai.operation.name': 'chat',
  'gen_ai.provider.name': 'scripted',
  'gen_ai.request.model': 'probe',
};

const ATTEMPT = {
  'offscreen.story.step.kind': 'continuation',
  'offscreen.story.mode': 'scripted',
};

/** What Story Play and Model Execution measure of the Storyteller (SP-473, MEX-217 to MEX-219). */
const STORYTELLER: readonly Measurement[] = [
  [
    'offscreen.story.attempt.duration',
    'seconds',
    { ...ATTEMPT, 'offscreen.story.attempt.outcome': 'published' },
  ],
  [
    'offscreen.story.attempt.duration',
    'seconds',
    {
      ...ATTEMPT,
      'offscreen.story.attempt.outcome': 'failed',
      'offscreen.story.attempt.reason': 'deadline',
    },
  ],
  ...['accepted', 'failed'].map((outcome): Measurement => [
    'gen_ai.client.operation.duration',
    'seconds',
    {
      ...MODEL,
      'offscreen.model_call.outcome': outcome,
      'offscreen.model_call.dispatch': 'sent',
    },
  ]),
  ...['input', 'output'].map((type): Measurement => [
    'gen_ai.client.token.usage',
    'amounts',
    { ...MODEL, 'gen_ai.token.type': type },
  ]),
  [
    'offscreen.model_call.cost',
    'amounts',
    {
      'gen_ai.provider.name': 'scripted',
      'gen_ai.request.model': 'probe',
    },
  ],
];

const APPLICATIONS = {
  'game-api': [...REQUESTS, ...PROCESS, ...DEPENDENCIES],
  'game-web': [...REQUESTS, ...VITALS, REPORT],
  'game-worker': [...WORK, ...STORYTELLER, REPORT],
};

/** Sends the metrics of one application to the group. */
export async function sendMetrics(
  endpoint: string,
  service: keyof typeof APPLICATIONS,
): Promise<void> {
  const provider = new MeterProvider({
    resource: resourceFromAttributes({
      'service.name': service,
      'service.instance.id': randomUUID(),
      'deployment.environment.name': 'development',
    }),
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({ url: endpoint }),
      }),
    ],
  });
  const meter = provider.getMeter('probe');
  const record: Record<Kind, (name: string, attributes: Attributes) => void> = {
    counter: (name, attributes) => {
      meter.createCounter(name).add(1, attributes);
    },
    gauge: (name, attributes) => {
      meter.createGauge(name, unitOf(name)).record(1, attributes);
    },
    seconds: (name, attributes) => {
      meter.createHistogram(name, { unit: 's' }).record(0.01, attributes);
    },
    histogram: (name, attributes) => {
      meter.createHistogram(name, { unit: '1' }).record(0.01, attributes);
    },
    // An amount of things that are no unit of measurement, which Prometheus leaves out of the name.
    amounts: (name, attributes) => {
      meter.createHistogram(name, { unit: '{thing}' }).record(1, attributes);
    },
  };
  for (const round of ['first', 'second']) {
    for (const [name, kind, attributes] of APPLICATIONS[service]) {
      record[kind](name, attributes);
    }
    await (round === 'first' ? provider.forceFlush() : provider.shutdown());
  }
}

/** Prometheus names a metric after its unit. */
function unitOf(name: string) {
  if (
    name === 'nodejs.eventloop.utilization' ||
    name === 'offscreen.worker.source.connected'
  ) {
    return { unit: '1' };
  }
  return name === 'v8js.memory.heap.used' ? { unit: 'By' } : {};
}
