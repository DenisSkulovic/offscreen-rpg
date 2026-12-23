// API-69: a durable execution started while a request is traced carries that trace, so the
// Worker's unit of it continues the same trace (WRK-42). The header and its encoding are those
// of Temporal's OpenTelemetry interceptors, which the Worker reads.
import { context, propagation, trace } from '@opentelemetry/api';
import {
  defaultPayloadConverter,
  type Next,
  type WorkflowClientInterceptor,
  type WorkflowStartInput,
  type WorkflowStartOutput,
} from '@temporalio/client';

const TRACE_HEADER = '_tracer-data';

/**
 * Adds the active trace context to each workflow start, only while the API records that trace:
 * in development (API-51). A start outside a recorded span carries nothing, and no span is
 * made for the start itself.
 */
export class ExecutionTraceClient implements WorkflowClientInterceptor {
  startWithDetails(
    input: WorkflowStartInput,
    next: Next<WorkflowClientInterceptor, 'startWithDetails'>,
  ): Promise<WorkflowStartOutput> {
    const active = context.active();
    if (trace.getSpan(active)?.isRecording() !== true) {
      return next(input);
    }
    const carrier: Record<string, string> = {};
    propagation.inject(active, carrier);
    if (carrier.traceparent === undefined) {
      return next(input);
    }
    return next({
      ...input,
      headers: {
        ...input.headers,
        [TRACE_HEADER]: defaultPayloadConverter.toPayload({
          traceparent: carrier.traceparent,
        }),
      },
    });
  }
}
