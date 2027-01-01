import { ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import type { Context, Span, Tracer } from '@opentelemetry/api';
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

interface AdmittedSpan {
  readonly record: MetadataRecord;
  readonly attributes: Record<string, string | number>;
}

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
    let spans: AdmittedSpan[] = [];
    try {
      spans = this.admit([record, ...(record.children ?? [])]);
    } catch {
      // A malformed record is dropped like an undeclared one.
    }
    try {
      const [parent, ...children] = spans;
      if (!parent) {
        this.reportFirstRejection();
        return;
      }
      this.emitTree(parent, children);
    } catch {
      // Recording never affects the caller.
    }
  }

  /** Every record as a span to emit, or none when one of them is not declared (OBS-26). */
  private admit(records: readonly MetadataRecord[]): AdmittedSpan[] {
    const spans = records.flatMap((record) => {
      const attributes = admittedAttributes(this.vocabulary, record);
      return attributes ? [{ record, attributes }] : [];
    });
    return spans.length === records.length ? spans : [];
  }

  /** The parent's span is the root of a trace of its own, the others are its children. */
  private emitTree(
    parent: AdmittedSpan,
    children: readonly AdmittedSpan[],
  ): void {
    const under = trace.setSpan(ROOT_CONTEXT, this.emit(parent, ROOT_CONTEXT));
    for (const child of children) {
      this.emit(child, under);
    }
  }

  private reportFirstRejection(): void {
    if (!this.reportedRejection) {
      this.reportedRejection = true;
      this.report('agent_tracing_span_rejected');
    }
  }

  private emit({ record, attributes }: AdmittedSpan, context: Context): Span {
    const span = this.tracer.startSpan(
      record.name,
      { startTime: record.startedAtMs, attributes },
      context,
    );
    if (record.failed) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    span.end(record.endedAtMs);
    return span;
  }
}
