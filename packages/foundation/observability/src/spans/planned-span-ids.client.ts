import { context, createContextKey } from '@opentelemetry/api';
import { RandomIdGenerator } from '@opentelemetry/sdk-trace-base';
import type { IdGenerator } from '@opentelemetry/sdk-trace-base';

/** In the context of one span's start: the numbers it takes, set only by `PlannedSpanClient`. */
export const TRACE_ID = createContextKey('@offscreen/observability trace id');
export const SPAN_ID = createContextKey('@offscreen/observability span id');

/** The SDK's id generator: random numbers, except for a planned span that is being written. */
export class PlannedSpanIds implements IdGenerator {
  private readonly random = new RandomIdGenerator();

  generateTraceId(): string {
    const planned = context.active().getValue(TRACE_ID);
    return typeof planned === 'string'
      ? planned
      : this.random.generateTraceId();
  }

  generateSpanId(): string {
    const planned = context.active().getValue(SPAN_ID);
    return typeof planned === 'string' ? planned : this.random.generateSpanId();
  }
}
