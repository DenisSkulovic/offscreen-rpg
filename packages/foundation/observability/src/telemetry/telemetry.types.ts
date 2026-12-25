import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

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
  /**
   * With traces on, the only span attribute keys exported. Events and status descriptions are
   * never exported then: they carry exception messages and stacks.
   */
  readonly spanAttributes?: readonly string[] | undefined;
  /** With traces on, a client span for each `fetch`, which carries its trace context. */
  readonly fetch?: boolean | undefined;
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
  readonly shutdown: () => Promise<void>;
}

/** Queue, batch and export timeout of every signal. */
export const BATCH = {
  maxQueueSize: 512,
  maxExportBatchSize: 128,
  exportTimeoutMillis: 3000,
} as const;
