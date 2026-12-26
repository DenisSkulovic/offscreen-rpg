import { createHash } from 'node:crypto';
import {
  ROOT_CONTEXT,
  SpanStatusCode,
  TraceFlags,
  context,
  trace,
} from '@opentelemetry/api';
import type { Context } from '@opentelemetry/api';
import { RandomIdGenerator } from '@opentelemetry/sdk-trace-base';
import { SPAN_ID, TRACE_ID } from './planned-span-ids.client.js';

/** A span that is not written yet, as plain data: what another process needs to name it. */
export interface PlannedSpan {
  readonly traceId: string;
  /** Absent when the span begins its trace. */
  readonly parentSpanId?: string;
  readonly spanId: string;
  readonly startedAtMs: number;
}

/** What is known of a planned span once it has ended. */
export interface PlannedSpanEnd {
  /** The instrumentation scope it is written under, as the hosts admit spans by it. */
  readonly scope: string;
  readonly name: string;
  readonly attributes?: Record<string, string | number | boolean>;
  readonly failed: boolean;
}

/** Spans that are written later than they began, by whichever process knows their end. */
export class PlannedSpanClient {
  private readonly random = new RandomIdGenerator();

  /** A child of the active span, or the start of a new trace. */
  plan(key: string): PlannedSpan {
    const parent = trace.getActiveSpan()?.spanContext();
    return {
      ...(parent && trace.isSpanContextValid(parent)
        ? { traceId: parent.traceId, parentSpanId: parent.spanId }
        : { traceId: this.random.generateTraceId() }),
      spanId: createHash('sha256').update(key).digest('hex').slice(0, 16),
      startedAtMs: Date.now(),
    };
  }

  under<T>(planned: PlannedSpan, work: () => T): T {
    const { traceId, spanId } = planned;
    return context.with(this.childOf(context.active(), traceId, spanId), work);
  }

  write(planned: PlannedSpan, end: PlannedSpanEnd): void {
    const { traceId, spanId, parentSpanId, startedAtMs } = planned;
    const parent =
      parentSpanId === undefined
        ? ROOT_CONTEXT
        : this.childOf(ROOT_CONTEXT, traceId, parentSpanId);
    const numbered = parent
      .setValue(TRACE_ID, traceId)
      .setValue(SPAN_ID, spanId);
    const span = context.with(numbered, () =>
      trace.getTracer(end.scope).startSpan(end.name, {
        startTime: startedAtMs,
        ...(end.attributes && { attributes: end.attributes }),
      }),
    );
    if (end.failed) {
      span.setStatus({ code: SpanStatusCode.ERROR });
    }
    span.end();
  }

  private childOf(base: Context, traceId: string, spanId: string): Context {
    return trace.setSpanContext(base, {
      traceId,
      spanId,
      traceFlags: TraceFlags.SAMPLED,
      isRemote: true,
    });
  }
}
