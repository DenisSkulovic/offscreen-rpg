import { SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import {
  OPERATION_SCOPE,
  type OperationName,
} from './operation-trace.types.js';

/**
 * One child span around each operation worth seeing inside a request trace. It says how long the
 * operation took and whether it returned or threw, and nothing else.
 */
export class OperationTraceClient {
  /**
   * Calls `operation` once, inside a child span of the current request when there is one.
   * `returned` means the call returned, not that it succeeded at its job: a refusal that is
   * returned as a value is `returned` too.
   */
  traceOperation<T>(
    name: OperationName,
    operation: () => Promise<T>,
  ): Promise<T> {
    if (!this.isInsideRecordingSpan()) {
      return operation();
    }
    let running: Promise<T> | undefined;
    try {
      trace
        .getTracer(OPERATION_SCOPE)
        .startActiveSpan(name, { kind: SpanKind.INTERNAL }, (span) => {
          running = this.endWhenSettled(span, operation);
        });
    } catch {
      // Tracing failed; `running` says whether the operation was already called.
    }
    return running ?? operation();
  }

  /** False with tracing off, outside a request, and once the request's span has ended. */
  private isInsideRecordingSpan(): boolean {
    try {
      return trace.getActiveSpan()?.isRecording() === true;
    } catch {
      return false;
    }
  }

  private async endWhenSettled<T>(
    span: Span,
    operation: () => Promise<T>,
  ): Promise<T> {
    try {
      const result = await operation();
      this.end(span, 'returned');
      return result;
    } catch (error) {
      this.end(span, 'threw');
      throw error;
    }
  }

  private end(span: Span, outcome: 'returned' | 'threw'): void {
    try {
      span.setAttribute('offscreen.operation.outcome', outcome);
      // No description and no exception: either could carry operation or error content.
      if (outcome === 'threw') {
        span.setStatus({ code: SpanStatusCode.ERROR });
      }
      span.end();
    } catch {
      // A telemetry fault never changes what the operation returned or threw.
    }
  }
}
