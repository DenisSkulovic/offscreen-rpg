import { randomUUID } from 'node:crypto';
import { register } from 'node:module';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  BatchSpanProcessor,
  TraceIdRatioBasedSampler,
  type ReadableSpan,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { postgresMetrics } from './postgres-metrics.js';
import { boundedShutdown } from './shutdown.js';

export type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

export interface TelemetryOptions {
  readonly serviceName: string;
  /** OTLP/gRPC endpoint, for example `http://obs-collector:4317`. Absent means local logs only. */
  readonly endpoint?: string | undefined;
  /** Export is off unless explicitly `true`. */
  readonly enabled?: boolean | undefined;
  /** Explicit safe spans; Web keeps this `false`. */
  readonly traces?: boolean | undefined;
  /** With traces on, a span for which this is not `true` is dropped before the export queue. */
  readonly admitSpan?: ((span: ReadableSpan) => boolean) | undefined;
  /** Fraction of new traces recorded, in [0, 1]; default 1 (every trace). */
  readonly sampleRatio?: number | undefined;
  /** `pg` query durations, and no `pg` spans; API and Worker set it in development. */
  readonly postgres?: boolean | undefined;
  /** Deployment environment name, for example `development`. */
  readonly deployment?: string | undefined;
  /**
   * Register the ESM import hook so Pino loaded from ESM is instrumented (default true).
   * A bundled host that does not log through Pino from ESM, such as Next standalone, passes false.
   */
  readonly esmHook?: boolean | undefined;
}

export interface Telemetry {
  /** Idempotent: repeated calls return the same promise. */
  shutdown: () => Promise<void>;
}

const NOOP: Telemetry = { shutdown: () => Promise.resolve() };

const BATCH = {
  maxQueueSize: 512,
  maxExportBatchSize: 128,
  exportTimeoutMillis: 3000,
} as const;
const METRIC_INTERVAL_MS = 15_000;

/** Passes `next` only the ended spans `admit` accepts. A span `admit` throws on is dropped. */
function dropUnadmitted(
  admit: (span: ReadableSpan) => boolean,
  next: SpanProcessor,
): SpanProcessor {
  return {
    onStart: (span, parentContext) => {
      next.onStart(span, parentContext);
    },
    onEnd(span) {
      let admitted = false;
      try {
        admitted = admit(span) === true;
      } catch {
        // Unreadable spans are not exported.
      }
      if (admitted) {
        next.onEnd(span);
      }
    },
    forceFlush: () => next.forceFlush(),
    shutdown: () => next.shutdown(),
  };
}

function spanExport(
  url: string,
  admit: TelemetryOptions['admitSpan'],
): SpanProcessor {
  const batch = new BatchSpanProcessor(
    new OTLPTraceExporter({ url, timeoutMillis: BATCH.exportTimeoutMillis }),
    BATCH,
  );
  return admit ? dropUnadmitted(admit, batch) : batch;
}

/**
 * Starts the one OpenTelemetry Node SDK for this process. Call before the first
 * import of Pino or a framework (it registers the ESM import hook that instrumentation needs). Disabled or endpoint-less configuration starts
 * nothing; an enabled but invalid configuration throws without echoing values.
 * Backend outage loses telemetry and never affects the application.
 */
export function startTelemetry(options: TelemetryOptions): Telemetry {
  if (options.enabled !== true) {
    return NOOP;
  }
  if (!options.endpoint) {
    throw new Error('Telemetry is enabled without an endpoint.');
  }
  let endpoint: URL;
  try {
    endpoint = new URL(options.endpoint);
  } catch {
    throw new Error('Telemetry endpoint is not a valid URL.');
  }
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') {
    throw new Error('Telemetry endpoint must be http or https.');
  }
  const ratio = options.sampleRatio ?? 1;
  if (!(ratio >= 0 && ratio <= 1)) {
    throw new Error('Telemetry sample ratio must be within 0..1.');
  }

  try {
    return startSdk(options, endpoint.origin, ratio);
  } catch {
    // Telemetry is optional: the application starts with export off.
    process.stderr.write('telemetry failed to start; export is off\n');
    return NOOP;
  }
}

function startSdk(
  options: TelemetryOptions,
  url: string,
  ratio: number,
): Telemetry {
  // ESM imports of CommonJS packages (Pino) bypass `require` patching; the import hook makes
  // instrumentation effective for modules loaded after this point.
  if (options.esmHook !== false) {
    register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  }

  const traces = options.traces === true;
  const postgres = options.postgres === true ? postgresMetrics() : undefined;
  const sdk = new NodeSDK({
    // Explicit identity only: no host, process or environment-derived resource attributes.
    autoDetectResources: false,
    resource: resourceFromAttributes({
      'service.name': options.serviceName,
      'service.instance.id': randomUUID(),
      ...(options.deployment
        ? { 'deployment.environment.name': options.deployment }
        : {}),
    }),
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
    spanProcessors: traces ? [spanExport(url, options.admitSpan)] : [],
    ...(traces ? { sampler: new TraceIdRatioBasedSampler(ratio) } : {}),
    instrumentations: [
      new PinoInstrumentation(),
      new RuntimeNodeInstrumentation({ monitoringPrecision: 5000 }),
      ...(postgres ? [postgres.instrumentation] : []),
    ],
    ...(postgres ? { views: postgres.views } : {}),
  });
  sdk.start();
  postgres?.withoutSpans();

  let stopped: Promise<void> | undefined;
  return {
    shutdown() {
      stopped ??= boundedShutdown(() => sdk.shutdown()).then(() => undefined);
      return stopped;
    },
  };
}
