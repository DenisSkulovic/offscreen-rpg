// What a Temporal source reports about itself, apart from its units: its cap, state and
// connection, how long its drain took, and Activities the SDK could not start (WRK-13, WRK-39,
// WRK-40).
import {
  metrics,
  type Attributes,
  type ObservableResult,
} from '@opentelemetry/api';
// CommonJS: its namespaces are not visible as named imports.
import proto from '@temporalio/proto';
import {
  DefaultLogger,
  type Logger,
  type LogLevel,
  type LogMetadata,
  type NativeConnection,
  type Worker,
} from '@temporalio/worker';
import type { WorkerConfig } from '../config/env.schema.js';
import { DURATION_BUCKETS, sourceLabels, WORKER_SCOPE } from '../units.js';

/** Whether the Temporal frontend serves the workflow service, asked within `timeoutMs`. */
export async function frontendServing(
  connection: NativeConnection,
  timeoutMs: number,
) {
  const { status } = await connection.withDeadline(Date.now() + timeoutMs, () =>
    connection.healthService.check({
      service: 'temporal.api.workflowservice.v1.WorkflowService',
    }),
  );
  return (
    status === proto.grpc.health.v1.HealthCheckResponse.ServingStatus.SERVING
  );
}

/**
 * Reports the source's connection at each metric export: 1 while the Temporal frontend serves,
 * 0 when it does not answer in time or answers otherwise (WRK-40).
 */
function observeConnection(
  connection: NativeConnection,
  timeoutMs: number,
  labels: Attributes,
) {
  metrics
    .getMeter(WORKER_SCOPE)
    .createObservableGauge('offscreen.worker.source.connected', {
      unit: '1',
      description: '1 while the Temporal frontend serves the workflow service.',
    })
    .addCallback(async (result) => {
      const serving = await frontendServing(connection, timeoutMs).catch(
        () => false,
      );
      result.observe(serving ? 1 : 0, labels);
    });
}

/**
 * Reports the source's cap and state for the life of the process, so the last export shows how it
 * ended, and returns the recorder of its drain duration (WRK-39, WRK-40).
 */
export function sourceMetrics(
  worker: Worker,
  connection: NativeConnection,
  config: WorkerConfig,
) {
  const labels = sourceLabels(
    config.WORKER_ROLE,
    'temporal',
    config.TEMPORAL_TASK_QUEUE,
  );
  const meter = metrics.getMeter(WORKER_SCOPE);
  const limit = meter.createObservableGauge('offscreen.worker.unit.limit', {
    unit: '{unit}',
    description: 'Units the source may run at once.',
  });
  const state = meter.createObservableGauge('offscreen.worker.source.state', {
    unit: '1',
    description: '1 for the state the source is in.',
  });
  const drain = meter.createHistogram('offscreen.worker.drain.duration', {
    unit: 's',
    description:
      'From a shutdown signal until the source and its resources stopped.',
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
  const observeLimit = (result: ObservableResult) => {
    result.observe(config.WORKER_ACTIVITY_SLOTS, labels);
  };
  const observeState = (result: ObservableResult) => {
    result.observe(1, {
      ...labels,
      'offscreen.worker.source.state': worker.getState(),
    });
  };
  limit.addCallback(observeLimit);
  state.addCallback(observeState);
  observeConnection(connection, config.HEALTH_READY_TIMEOUT_MS, labels);
  return (ms: number) => {
    drain.record(ms / 1000, labels);
  };
}

// What the SDK logs when it cannot run a unit outside any handler: an Activity whose input did
// not decode or whose handler is not registered, or a Workflow task whose activation failed, as
// when its codec cannot decode it. No interceptor sees these, so this is where they are counted.
const UNRUN = [
  {
    message: 'Error while processing ActivityTask.start',
    kind: 'activityType',
  },
  { message: 'Failed to process Workflow Activation', kind: 'workflowType' },
] as const;

/**
 * The SDK's own logger, unchanged, except that a unit the SDK could not run is counted by source,
 * role and unit kind (WRK-13). The SDK fails an Activity as retryable, so its retry policy bounds
 * it; it retries a Workflow task until the Workflow's run timeout.
 */
export function sdkLogger(config: WorkerConfig): Logger {
  const unstarted = metrics
    .getMeter(WORKER_SCOPE)
    .createCounter('offscreen.worker.unit.unstarted', {
      unit: '{unit}',
      description: 'Units the source could not run outside any handler.',
    });
  const labels = sourceLabels(
    config.WORKER_ROLE,
    'temporal',
    config.TEMPORAL_TASK_QUEUE,
  );
  return new (class extends DefaultLogger {
    override log(level: LogLevel, message: string, meta?: LogMetadata) {
      const unrun = UNRUN.find((entry) => message.startsWith(entry.message));
      if (level === 'ERROR' && unrun !== undefined) {
        const kind: unknown = meta?.[unrun.kind];
        unstarted.add(1, {
          ...labels,
          'offscreen.worker.unit.kind':
            typeof kind === 'string' ? kind : 'unknown',
        });
      }
      super.log(level, message, meta);
    }
  })('INFO');
}
