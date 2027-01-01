// What the API notes of its requests and the Worker of its passages, for the tests of the alerts
// about failures (OBG-57, OBG-58), and the calls refused for the supplier account that the Worker
// records (OBG-59, OBG-60). argv[2] is JSON: { endpoint, requests, passages, refusals }. Each entry says
// how old it is, `ago` in seconds, so that a test can put it inside or outside a window. A passage
// entry is `count` records. A request entry is what one API process, `process`, has counted by then
// of one status and route, with one record of it. The SDK gives a sample no time but the present one,
// so each is collected from it and dated before it is sent.
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from '@opentelemetry/sdk-logs';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { z } from 'zod';

const count = z.number().int().positive();
const ago = z.number().nonnegative();

const { endpoint, requests, passages, refusals } = z
  .object({
    endpoint: z.string(),
    requests: z.array(
      z.object({
        process: z.string(),
        count,
        ago,
        status: z.number(),
        route: z.string(),
        outcome: z.enum(['completed', 'aborted']),
      }),
    ),
    passages: z.array(
      z.object({
        count,
        ago,
        outcome: z.enum(['published', 'failed']),
        reason: z.string().optional(),
        stepKind: z.enum(['setup', 'opening', 'continuation']),
        mode: z.enum(['live', 'scripted']),
      }),
    ),
    refusals: z.array(
      z.object({
        count,
        ago,
        reason: z.enum(['key_rejected', 'credit_short', 'in_flight_budget']),
      }),
    ),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

const now = Date.now();
const moment = (seconds: number) => now - seconds * 1000;

const resource = (service: string, instance: string = randomUUID()) =>
  resourceFromAttributes({
    'service.name': service,
    'service.instance.id': instance,
    'deployment.environment.name': 'development',
  });

const logs = (service: string) =>
  new LoggerProvider({
    resource: resource(service),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ url: endpoint }),
        // More than one run sends of each.
        maxQueueSize: 10_000,
      }),
    ],
  });

const metrics = new OTLPMetricExporter({ url: endpoint });

/** A reader that sends nothing by itself. */
class Held extends MetricReader {
  protected onForceFlush = () => Promise.resolve();
  protected onShutdown = () => Promise.resolve();
}

/** What one API process had counted `seconds` ago. */
async function exported(instance: string, seconds: number): Promise<void> {
  const reader = new Held();
  const meters = new MeterProvider({
    resource: resource('game-api', instance),
    readers: [reader],
  });
  const duration = meters
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', { unit: 's' });
  for (const request of requests) {
    if (request.process !== instance || request.ago !== seconds) {
      continue;
    }
    for (let index = 0; index < request.count; index += 1) {
      duration.record(0.01, {
        'http.request.method': 'GET',
        'http.response.status_code': request.status,
        'offscreen.http.outcome': request.outcome,
        'http.route': request.route,
      });
    }
  }
  const { resourceMetrics } = await reader.collect();
  const milliseconds = moment(seconds);
  const time = [
    Math.floor(milliseconds / 1000),
    (milliseconds % 1000) * 1_000_000,
  ];
  for (const { metrics: collected } of resourceMetrics.scopeMetrics) {
    for (const { dataPoints } of collected) {
      for (const point of dataPoints) {
        Object.assign(point, { startTime: time, endTime: time });
      }
    }
  }
  await new Promise<void>((resolve, reject) => {
    metrics.export(resourceMetrics, ({ error }) => {
      if (error === undefined) {
        resolve();
      } else {
        reject(error);
      }
    });
  });
  await meters.shutdown();
}

const api = logs('game-api');
for (const request of requests) {
  api.getLogger('probe').emit({
    timestamp: moment(request.ago),
    body: `request ${request.outcome}`,
    severityText: request.status >= 500 ? 'error' : 'info',
    attributes: {
      service: 'game-api',
      method: 'GET',
      status: request.status,
      route: request.route,
    },
  });
}

const worker = logs('game-worker');
for (const { count: ended, ago: age, ...passage } of passages) {
  for (let index = 0; index < ended; index += 1) {
    worker.getLogger('probe').emit({
      timestamp: moment(age),
      body: 'story attempt ended',
      severityText: passage.outcome === 'published' ? 'info' : 'warn',
      attributes: {
        service: 'game-worker',
        attemptId: randomUUID(),
        ...passage,
      },
    });
  }
}

for (const { count: refused, ago: age, reason } of refusals) {
  for (let index = 0; index < refused; index += 1) {
    worker.getLogger('probe').emit({
      // A store keeps one of records that are alike to the time.
      timestamp: moment(age) - index,
      body: 'model call refused for the supplier account',
      severityText: 'error',
      attributes: { service: 'game-worker', reason },
    });
  }
}

await Promise.all([api.shutdown(), worker.shutdown()]);
// A process at a time, its oldest samples first: a store takes none that is older than the last.
for (const request of requests.toSorted((a, b) => b.ago - a.ago)) {
  await exported(request.process, request.ago);
}
await metrics.shutdown();
