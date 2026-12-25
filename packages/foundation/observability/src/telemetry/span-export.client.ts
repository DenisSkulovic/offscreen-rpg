import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import type {
  ReadableSpan,
  SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { withOnly } from './span.mapper.js';
import { BATCH } from './telemetry.types.js';
import type { TelemetryOptions } from './telemetry.types.js';

/**
 * Queues each ended span `admitSpan` accepts (a span it throws on is dropped), reduced to the
 * `spanAttributes` keys when they are given.
 */
export class SpanExportClient implements SpanProcessor {
  private readonly batch: BatchSpanProcessor;
  private readonly admitSpan: TelemetryOptions['admitSpan'];
  private readonly keys: ReadonlySet<string> | undefined;

  constructor(url: string, options: TelemetryOptions) {
    this.batch = new BatchSpanProcessor(
      new OTLPTraceExporter({ url, timeoutMillis: BATCH.exportTimeoutMillis }),
      BATCH,
    );
    this.admitSpan = options.admitSpan;
    this.keys = options.spanAttributes && new Set(options.spanAttributes);
  }

  onStart(
    ...[span, parentContext]: Parameters<SpanProcessor['onStart']>
  ): void {
    this.batch.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    if (this.isAdmitted(span)) {
      this.batch.onEnd(this.keys ? withOnly(this.keys, span) : span);
    }
  }

  async forceFlush(): Promise<void> {
    await this.batch.forceFlush();
  }

  async shutdown(): Promise<void> {
    await this.batch.shutdown();
  }

  private isAdmitted(span: ReadableSpan): boolean {
    const { admitSpan } = this;
    try {
      return admitSpan ? admitSpan(span) : true;
    } catch {
      // Unreadable spans are not exported.
      return false;
    }
  }
}
