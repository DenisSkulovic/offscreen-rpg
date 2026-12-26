import { PlannedSpanClient } from './planned-span.client.js';

export type { PlannedSpan, PlannedSpanClient } from './planned-span.client.js';

export function createPlannedSpans(): PlannedSpanClient {
  return new PlannedSpanClient();
}
