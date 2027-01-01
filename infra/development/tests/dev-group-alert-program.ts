// A program that reports to the group as the Worker or the API does, for the tests of the alerts.
// argv[2] is JSON: { endpoint, program, mode }. It measures every second until SIGTERM, which is an
// orderly stop and notes `worker stopped` (WRK-35) or `api stopped` (API-133), or SIGKILL, which notes
// nothing. With `mode` `stop` or `crash` it measures once and ends that way at once.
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

const { endpoint, program, mode } = z
  .object({
    endpoint: z.string(),
    program: z.enum(['worker', 'api']),
    mode: z.enum(['run', 'stop', 'crash']),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

const resource = resourceFromAttributes({
  'service.name': `game-${program}`,
  'service.instance.id': randomUUID(),
  'deployment.environment.name': 'development',
});
const meters = new MeterProvider({
  resource,
  readers: [
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: endpoint }),
      exportIntervalMillis: 1000,
      exportTimeoutMillis: 1000,
    }),
  ],
});
meters
  .getMeter('probe')
  .createObservableGauge('nodejs.eventloop.utilization', { unit: '1' })
  .addCallback((result) => {
    result.observe(0.1);
  });
const logs = new LoggerProvider({
  resource,
  processors: [
    new BatchLogRecordProcessor({
      exporter: new OTLPLogExporter({ url: endpoint }),
    }),
  ],
});

/** The order of a real stop: the record, then what telemetry still holds. */
async function stop(): Promise<void> {
  logs.getLogger('probe').emit({
    body: `${program} stopped`,
    severityText: 'info',
    attributes: { service: `game-${program}` },
  });
  await logs.shutdown();
  await meters.shutdown();
}

if (mode === 'run') {
  const running = setInterval(() => undefined, 1000);
  await new Promise((resolve) => process.once('SIGTERM', resolve));
  clearInterval(running);
  await stop();
} else if (mode === 'stop') {
  await stop();
} else {
  await meters.shutdown();
}
