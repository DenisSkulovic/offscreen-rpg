import { createContextKey } from '@opentelemetry/api';
import type { IdGenerator } from '@opentelemetry/sdk-trace-base';

/** In the context of one span's start: the numbers it takes. */
export const TRACE_ID = createContextKey('@offscreen/observability trace id');
export const SPAN_ID = createContextKey('@offscreen/observability span id');

export class PlannedSpanIds implements IdGenerator {
  generateTraceId(): string {
    throw new Error('not built');
  }

  generateSpanId(): string {
    throw new Error('not built');
  }
}
