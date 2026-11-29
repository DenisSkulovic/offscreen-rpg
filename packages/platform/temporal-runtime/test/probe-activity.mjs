import { ApplicationFailure, Context } from '@temporalio/activity';

export const PROBE_RESULT = 'execution-probe-ok';
export const PROBE_MODES = Object.freeze(['normal', 'retry-once', 'hold-after-activity']);

function nativeInfo() {
  return Context.current().info;
}

/**
 * Probe Activity. `record` receives actual physical observations (start, failed, completed)
 * with the native attempt and exact execution identity. No external effect.
 * `getInfo` is a test seam; the default reads the native Activity Context.
 */
export function createProbeActivities(record, getInfo = nativeInfo) {
  return {
    async probeActivity(mode) {
      if (!PROBE_MODES.includes(mode)) {
        throw ApplicationFailure.create({
          message: 'unrecognized-probe-mode',
          type: 'unrecognized-probe-mode',
          nonRetryable: true,
        });
      }
      const info = getInfo();
      const base = {
        kind: 'probe',
        workflowId: info.workflowExecution.workflowId,
        runId: info.workflowExecution.runId,
        activityId: info.activityId,
        attempt: info.attempt,
        mode,
      };
      record({ ...base, phase: 'start' });
      if (mode === 'retry-once' && info.attempt === 1) {
        record({ ...base, phase: 'failed' });
        throw ApplicationFailure.retryable('probe-retry-once', 'probe-retry-once');
      }
      record({ ...base, phase: 'completed' });
      return PROBE_RESULT;
    },
  };
}
