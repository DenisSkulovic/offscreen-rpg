import { randomUUID } from 'node:crypto';
import { register } from 'node:module';
import { trace } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import {
  AggregationType,
  PeriodicExportingMetricReader,
  type ViewOptions,
} from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';
import { BoundedShutdown } from '../shutdown/bounded-shutdown.state.js';
import { postgresMetrics } from './postgres-metrics.client.js';
import { spanExport } from './span-export.client.js';
import {
  BATCH,
  type Telemetry,
  type TelemetryOptions,
} from './telemetry.types.js';

const METRIC_INTERVAL_MS = 15_000;

/** The `fetch` instrumentation's own metric names its peer; only its spans are wanted. */
const NO_FETCH_METRICS: ViewOptions = {
  meterName: '@opentelemetry/instrumentation-undici',
  aggregation: { type: AggregationType.DROP },
};

/** The service, a new instance id and the deployment: every signal's only resource attributes. */
function identity(options: TelemetryOptions) {
  return resourceFromAttributes({
    'service.name': options.serviceName,
    'service.instance.id': randomUUID(),
    ...(options.deployment
      ? { 'deployment.environment.name': options.deployment }
      : {}),
  });
}

/** Span export, sampling and the `fetch` client spans; nothing without `traces`. */
function traceParts(url: string, options: TelemetryOptions, ratio: number) {
  if (options.traces !== true) {
    return { spanProcessors: [], instrumentations: [], views: [] };
  }
  const fetch = options.fetch === true;
  return {
    spanProcessors: [spanExport(url, options)],
    sampler: new TraceIdRatioBasedSampler(ratio),
    instrumentations: fetch ? [new UndiciInstrumentation()] : [],
    views: fetch ? [NO_FETCH_METRICS] : [],
  };
}

export function startSdk(
  options: TelemetryOptions,
  url: string,
  ratio: number,
): Telemetry {
  // ESM imports of CommonJS packages (Pino) bypass `require` patching; the import hook makes
  // instrumentation effective for modules loaded after this point.
  if (options.esmHook !== false) {
    register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  }

  const tracing = traceParts(url, options, ratio);
  const postgres = options.postgres === true ? postgresMetrics() : undefined;
  const sdk = new NodeSDK({
    // Explicit identity only: no host, process or environment-derived resource attributes.
    autoDetectResources: false,
    resource: identity(options),
    logRecordProcessors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url,
          timeoutMillis: BATCH.exportTimeoutMillis,
        }),
        ...BATCH,
      }),
    ],
    metricReaders: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url,
          timeoutMillis: BATCH.exportTimeoutMillis,
        }),
        exportIntervalMillis: METRIC_INTERVAL_MS,
        exportTimeoutMillis: BATCH.exportTimeoutMillis,
      }),
    ],
    spanProcessors: tracing.spanProcessors,
    ...(tracing.sampler ? { sampler: tracing.sampler } : {}),
    instrumentations: [
      new PinoInstrumentation(),
      new RuntimeNodeInstrumentation({ monitoringPrecision: 5000 }),
      ...(postgres ? [postgres.instrumentation] : []),
      ...tracing.instrumentations,
    ],
    views: [...(postgres?.views ?? []), ...tracing.views],
  });
  sdk.start();
  // Bound to the registered provider explicitly: a bundler (Next's, for Web) can give an
  // instrumentation its own copy of the API, whose tracer then never records.
  for (const instrumentation of tracing.instrumentations) {
    instrumentation.setTracerProvider(trace.getTracerProvider());
  }
  postgres?.withoutSpans();

  let stopped: Promise<void> | undefined;
  return {
    shutdown() {
      stopped ??= new BoundedShutdown(() => sdk.shutdown())
        .finished()
        .then(() => undefined);
      return stopped;
    },
  };
}
