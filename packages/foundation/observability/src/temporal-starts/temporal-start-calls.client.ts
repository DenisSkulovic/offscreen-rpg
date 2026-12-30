import { metrics } from '@opentelemetry/api';
import { startOutcome } from './temporal-start.rules.js';
import type { StartOutcome } from './temporal-start.rules.js';

/** In seconds: from a start nearby to one that is tried again and again. */
const DURATION_BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30,
];

/**
 * An interceptor of a Temporal Client: each Workflow start is measured, by the type that was
 * started and how it ended (OBS-68 to OBS-71). Create it after telemetry has started.
 */
export class TemporalStartCalls {
  private readonly durations = metrics
    .getMeter('offscreen.temporal')
    .createHistogram('offscreen.temporal.workflow.start.duration', {
      unit: 's',
      advice: { explicitBucketBoundaries: DURATION_BOUNDARIES },
    });

  async startWithDetails<
    Start extends { readonly workflowType: string },
    Started,
  >(start: Start, next: (start: Start) => Promise<Started>): Promise<Started> {
    const startedAt = performance.now();
    let outcome: StartOutcome = 'completed';
    try {
      return await next(start);
    } catch (error) {
      outcome = startOutcome(error);
      throw error;
    } finally {
      this.durations.record((performance.now() - startedAt) / 1000, {
        'offscreen.temporal.workflow_type': start.workflowType,
        'offscreen.temporal.outcome': outcome,
      });
    }
  }
}
