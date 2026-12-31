import { randomUUID } from 'node:crypto';
import { register } from 'node:module';
import { trace } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import type { InstrumentationBase } from '@opentelemetry/instrumentation';
import { AmqplibInstrumentation } from '@opentelemetry/instrumentation-amqplib';
import { PinoInstrumentation } from '@opentelemetry/instrumentation-pino';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchLogRecordProcessor } from '@opentelemetry/sdk-logs';
import {
  AggregationType,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import type { ViewOptions } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-base';
import { BoundedShutdown } from '../shutdown/bounded-shutdown.state.js';
import { PlannedSpanIds } from '../spans/planned-span-ids.client.js';
import { PostgresMetricsClient } from './postgres-metrics.client.js';
import { SpanExportClient } from './span-export.client.js';
import { BATCH } from './telemetry.types.js';
import type { Telemetry, TelemetryOptions } from './telemetry.types.js';

const METRIC_INTERVAL_MS = 15_000;

/** The `fetch` instrumentation's own metric names its peer; only its spans are wanted. */
const NO_FETCH_METRICS: ViewOptions = {
  meterName: '@opentelemetry/instrumentation-undici',
  aggregation: { type: AggregationType.DROP },
};

/**
 * The one native Node SDK of this process: its exporters, instrumentations and import hook.
 * `url` and `ratio` are already validated.
 */
export class NodeSdkClient implements Telemetry {
  private sdk: NodeSDK | undefined;
  private stopped: Promise<void> | undefined;

  constructor(
    private readonly options: TelemetryOptions,
    private readonly url: string,
    private readonly ratio: number,
  ) {}

  /** An own property, so a host may pass it on by itself. */
  readonly shutdown = (): Promise<void> => {
    this.stopped ??= new BoundedShutdown(
      () => this.sdk?.shutdown() ?? Promise.resolve(),
    )
      .finished()
      .then(() => undefined);
    return this.stopped;
  };

  /** A start that fails leaves export off and the host running. */
  start(): Telemetry {
    try {
      this.launch();
    } catch {
      // Telemetry is optional.
      process.stderr.write('telemetry failed to start; export is off\n');
    }
    return this;
  }

  private launch(): void {
    const tracing = this.traceParts();
    const postgres = new PostgresMetricsClient();
    const instrumentations = [
      new PinoInstrumentation(),
      new RuntimeNodeInstrumentation({ monitoringPrecision: 5000 }),
      postgres.instrumentation,
      ...tracing.instrumentations,
    ];
    if (this.options.esmHook !== false) {
      this.registerImportHook(instrumentations);
    }

    const sdk = new NodeSDK({
      // Explicit identity only: no host, process or environment-derived resource attributes.
      autoDetectResources: false,
      resource: this.identity(),
      logRecordProcessors: [
        new BatchLogRecordProcessor({
          exporter: new OTLPLogExporter({
            url: this.url,
            timeoutMillis: BATCH.exportTimeoutMillis,
          }),
          ...BATCH,
        }),
      ],
      metricReaders: [
        new PeriodicExportingMetricReader({
          exporter: new OTLPMetricExporter({
            url: this.url,
            timeoutMillis: BATCH.exportTimeoutMillis,
          }),
          exportIntervalMillis: METRIC_INTERVAL_MS,
          exportTimeoutMillis: BATCH.exportTimeoutMillis,
        }),
      ],
      spanProcessors: tracing.spanProcessors,
      ...(tracing.sampler ? { sampler: tracing.sampler } : {}),
      // Random numbers, except for a planned span that is being written.
      idGenerator: new PlannedSpanIds(),
      instrumentations,
      views: [...postgres.views, ...tracing.views],
    });
    sdk.start();
    // Bound to the registered provider explicitly: a bundler (Next's, for Web) can give an
    // instrumentation its own copy of the API, whose tracer then never records.
    for (const instrumentation of tracing.instrumentations) {
      instrumentation.setTracerProvider(trace.getTracerProvider());
    }
    postgres.withoutSpans();
    this.sdk = sdk;
  }

  /**
   * ESM imports of CommonJS packages (Pino) bypass `require` patching; the import hook makes
   * instrumentation effective for modules loaded after this point. It wraps only the modules that
   * the instrumentations name. It then cannot patch a file inside a package that is loaded as an
   * ES module; `pg`'s client files are CommonJS, which `require` patching reaches.
   */
  private registerImportHook(
    instrumentations: readonly InstrumentationBase[],
  ): void {
    const include = instrumentations.flatMap((instrumentation) =>
      instrumentation.getModuleDefinitions().map(({ name }) => name),
    );
    register('@opentelemetry/instrumentation/hook.mjs', import.meta.url, {
      data: { include },
    });
  }

  /** The service, a new instance id and the deployment: every signal's only resource attributes. */
  private identity() {
    const { serviceName, deployment } = this.options;
    return resourceFromAttributes({
      'service.name': serviceName,
      'service.instance.id': randomUUID(),
      ...(deployment !== undefined && deployment !== ''
        ? { 'deployment.environment.name': deployment }
        : {}),
    });
  }

  /**
   * Span export, sampling, the `fetch` client spans and the trace context that messages carry;
   * nothing without `traces`.
   */
  private traceParts() {
    if (this.options.traces !== true) {
      return { spanProcessors: [], instrumentations: [], views: [] };
    }
    const fetch = this.options.fetch === true;
    return {
      spanProcessors: [new SpanExportClient(this.url, this.options)],
      sampler: new TraceIdRatioBasedSampler(this.ratio),
      instrumentations: [
        // Messages carry the trace in their headers; a host admits spans by their scope.
        new AmqplibInstrumentation(),
        ...(fetch ? [new UndiciInstrumentation()] : []),
      ],
      views: fetch ? [NO_FETCH_METRICS] : [],
    };
  }
}
