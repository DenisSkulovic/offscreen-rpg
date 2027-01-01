// What the API notes of its requests and the Worker of its passages, for the tests of the alerts
// about failures (OBG-57, OBG-58). argv[2] is JSON: { endpoint, requests, passages }, each entry with
// a `count` of how many of its kind happened. Every run is a new process, as after a restart, so its
// request counts start a series of their own.
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from '@opentelemetry/sdk-logs';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { z } from 'zod';

const count = z.number().int().positive();

const { endpoint, requests, passages } = z
  .object({
    endpoint: z.string(),
    requests: z.array(
      z.object({
        count,
        status: z.number(),
        route: z.string(),
        outcome: z.enum(['completed', 'aborted']),
      }),
    ),
    passages: z.array(
      z.object({
        count,
        outcome: z.enum(['published', 'failed']),
        reason: z.string().optional(),
        stepKind: z.enum(['setup', 'opening', 'continuation']),
      }),
    ),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

const resource = (service: string) =>
  resourceFromAttributes({
    'service.name': service,
    'service.instance.id': randomUUID(),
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

const meters = new MeterProvider({
  resource: resource('game-api'),
  readers: [
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: endpoint }),
    }),
  ],
});
const duration = meters
  .getMeter('offscreen.http')
  .createHistogram('http.server.request.duration', { unit: 's' });

const api = logs('game-api');
for (const request of requests) {
  for (let index = 0; index < request.count; index += 1) {
    duration.record(0.01, {
      'http.request.method': 'GET',
      'http.response.status_code': request.status,
      'offscreen.http.outcome': request.outcome,
      'http.route': request.route,
    });
    api.getLogger('probe').emit({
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
}

const worker = logs('game-worker');
for (const { count: ended, ...passage } of passages) {
  for (let index = 0; index < ended; index += 1) {
    worker.getLogger('probe').emit({
      body: 'story attempt ended',
      severityText: passage.outcome === 'published' ? 'info' : 'warn',
      attributes: {
        service: 'game-worker',
        attemptId: randomUUID(),
        mode: 'scripted',
        ...passage,
      },
    });
  }
}

await Promise.all([api.shutdown(), worker.shutdown(), meters.shutdown()]);
