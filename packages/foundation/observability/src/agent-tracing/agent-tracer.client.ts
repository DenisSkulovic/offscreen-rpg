import { SpanStatusCode } from '@opentelemetry/api';
import type { Tracer } from '@opentelemetry/api';
import type { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import { BoundedShutdown } from '../shutdown/bounded-shutdown.state.js';
import type {
  AgentTracing,
  AgentTracingDiagnostic,
  MetadataRecord,
  TraceVocabulary,
} from './agent-tracing.types.js';
import type { ObservedExporter } from './observed-exporter.client.js';
import { admittedAttributes } from './vocabulary.rules.js';

/** A running tracer: admitted records become spans, the first refusal is reported. */
export class AgentTracer implements AgentTracing {
  // The API Tracer, not the SDK's CJS copy: SpanStatusCode then matches setStatus.
  private readonly tracer: Tracer;
  private reportedRejection = false;
  private stopped: Promise<void> | undefined;

  constructor(
    private readonly provider: BasicTracerProvider,
    private readonly exporter: ObservedExporter,
    private readonly vocabulary: TraceVocabulary,
    private readonly report: (code: AgentTracingDiagnostic) => void,
  ) {
    this.tracer = provider.getTracer('offscreen-agent-metadata');
  }

  /** An arrow, so that every call answers the same promise (OBS-28). */
  readonly shutdown = (): Promise<void> => {
    this.stopped ??= new BoundedShutdown(() => this.provider.shutdown())
      .finished()
      .then((finished) => {
        if (!finished || this.exporter.failed()) {
          this.report('agent_tracing_shutdown_failed');
        }
      });
    return this.stopped;
  };

  record(record: MetadataRecord): void {
    if (this.stopped) {
      return;
    }
    let attributes: Record<string, string | number> | undefined;
    try {
      attributes = admittedAttributes(this.vocabulary, record);
    } catch {
      // A malformed record is dropped like an undeclared one.
    }
    try {
      if (!attributes) {
        this.reportFirstRejection();
        return;
      }
      this.emit(record, attributes);
    } catch {
      // Recording never affects the caller.
    }
  }

  private reportFirstRejection(): void {
    if (!this.reportedRejection) {
      this.reportedRejection = true;
      this.report('agent_tracing_span_rejected');
    }
  }

  private emit(
    record: MetadataRecord,
    attributes: Record<string, string | number>,
  ): void {
    const span = this.tracer.startSpan(record.name, {
      root: true,
      startTime: record.startedAtMs,
      attributes,
    });
    if (record.failed) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    span.end(record.endedAtMs);
  }
}
