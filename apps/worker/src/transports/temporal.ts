// Native Temporal host for one compiled workload. Not a shared transport interface.
import { metrics, type ObservableResult } from '@opentelemetry/api';
import {
  NativeConnection,
  Runtime,
  Worker,
  type WorkerOptions,
} from '@temporalio/worker';
// CommonJS: its namespaces are not visible as named imports.
import proto from '@temporalio/proto';
import type { WorkerConfig } from '../config/env.schema.js';
import { listenHealth } from '../health.js';
import { DURATION_BUCKETS, sourceLabels, WORKER_SCOPE } from '../units.js';
import { activityUnits } from './temporal-units.js';

export interface TemporalWorkload {
  activities: NonNullable<WorkerOptions['activities']>;
  dataConverter: NonNullable<WorkerOptions['dataConverter']>;
  workflowsPath: string;
  start: () => Promise<void>;
  checkReady: () => Promise<void> | void;
  close: () => Promise<void>;
}

/** The SDK entry points the host uses; tests pass a stand-in. */
const temporalSdk = { Runtime, NativeConnection, Worker };

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/** The source's native options: its queue, build, caps and shutdown bounds. */
function createWorker(
  sdk: typeof temporalSdk,
  connection: NativeConnection,
  config: WorkerConfig,
  role: TemporalWorkload,
) {
  return sdk.Worker.create({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    taskQueue: config.TEMPORAL_TASK_QUEUE,
    activities: role.activities,
    dataConverter: role.dataConverter,
    interceptors: {
      activity: [activityUnits(config.WORKER_ROLE, config.TEMPORAL_TASK_QUEUE)],
    },
    ...(config.WORKFLOW_BUNDLE_PATH === undefined
      ? { workflowsPath: role.workflowsPath }
      : { workflowBundle: { codePath: config.WORKFLOW_BUNDLE_PATH } }),
    workerDeploymentOptions: {
      useWorkerVersioning: true,
      version: {
        deploymentName: config.WORKER_DEPLOYMENT_NAME,
        buildId: config.WORKER_BUILD_ID,
      },
      defaultVersioningBehavior: 'PINNED',
    },
    maxConcurrentActivityTaskExecutions: config.WORKER_ACTIVITY_SLOTS,
    maxConcurrentWorkflowTaskExecutions: config.WORKER_WORKFLOW_SLOTS,
    shutdownGraceTime: config.WORKER_SHUTDOWN_GRACE_MS,
    // Past this, run() rejects with GracefulShutdownPeriodExpiredError.
    shutdownForceTime:
      config.WORKER_SHUTDOWN_GRACE_MS + config.WORKER_SHUTDOWN_CANCEL_MS,
  });
}

/**
 * Whether the required dependencies answer: the Temporal frontend serves the workflow service,
 * asked within the readiness bound, and the role's own check passes.
 */
async function dependenciesReady(
  connection: NativeConnection,
  timeoutMs: number,
  role: TemporalWorkload,
) {
  const { status } = await connection.withDeadline(Date.now() + timeoutMs, () =>
    connection.healthService.check({
      service: 'temporal.api.workflowservice.v1.WorkflowService',
    }),
  );
  if (
    status !== proto.grpc.health.v1.HealthCheckResponse.ServingStatus.SERVING
  ) {
    return false;
  }
  await role.checkReady();
  return true;
}

/**
 * Reports the source's cap and state for the life of the process, so the last export shows how it
 * ended, and returns the recorder of its drain duration (WRK-39, WRK-40).
 */
function sourceMetrics(worker: Worker, config: WorkerConfig) {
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
  return (ms: number) => {
    drain.record(ms / 1000, labels);
  };
}

/**
 * The host's handling of SIGTERM and SIGINT. A signal asks the Worker to drain and starts a
 * deadline; `expired` rejects if the stop outlives it.
 */
function stopControl(
  worker: Worker,
  boundMs: number,
  drained: (ms: number) => void,
) {
  let deadline: NodeJS.Timeout | undefined;
  let requestedAt: number | undefined;
  let expire: ((error: Error) => void) | undefined;
  const expired = new Promise<never>((_, reject) => {
    expire = reject;
  });
  // The host races this promise; the handler only keeps an unawaited expiry from being reported.
  expired.catch(() => undefined);
  const control = {
    requested: false,
    timedOut: false,
    expired,
    dispose() {
      clearTimeout(deadline);
      if (requestedAt !== undefined) {
        drained(performance.now() - requestedAt);
      }
      for (const signal of SHUTDOWN_SIGNALS) {
        process.off(signal, stop);
      }
    },
  };
  function stop() {
    if (control.requested) {
      return;
    }
    control.requested = true;
    requestedAt = performance.now();
    deadline = setTimeout(() => {
      control.timedOut = true;
      expire?.(new Error('The Worker did not stop in time'));
    }, boundMs);
    if (worker.getState() === 'RUNNING') {
      worker.shutdown();
    }
  }
  for (const signal of SHUTDOWN_SIGNALS) {
    process.on(signal, stop);
  }
  return control;
}

/** Closes the role's resources, then the connection a Worker that ran has let go of. */
async function release(
  role: TemporalWorkload,
  connection: NativeConnection,
  ran: boolean,
) {
  await role.close();
  // A Worker that never ran keeps its hold on the connection, which then refuses to close.
  if (ran) {
    await connection.close();
  }
}

/**
 * Runs the role on its task queue until a shutdown. The host owns the shutdown signals, so it
 * knows whether a stop was asked for.
 */
export async function runTemporalWorker(
  config: WorkerConfig,
  role: TemporalWorkload,
  sdk: typeof temporalSdk = temporalSdk,
): Promise<void> {
  sdk.Runtime.install({ shutdownSignals: [] });
  const connection = await sdk.NativeConnection.connect({
    address: config.TEMPORAL_ADDRESS,
  });
  const worker = await createWorker(sdk, connection, config, role);
  const stop = stopControl(
    worker,
    config.WORKER_SHUTDOWN_GRACE_MS + config.WORKER_SHUTDOWN_CANCEL_MS,
    sourceMetrics(worker, config),
  );
  let started = false;
  let ran = false;
  let health: Awaited<ReturnType<typeof listenHealth>> | undefined;
  try {
    health = await listenHealth(
      {
        live: () => worker.getState() !== 'FAILED',
        started: () => started,
        ready: async () =>
          started &&
          !stop.requested &&
          worker.getState() === 'RUNNING' &&
          dependenciesReady(connection, config.HEALTH_READY_TIMEOUT_MS, role),
      },
      config.HEALTH_HOST,
      config.HEALTH_PORT,
      config.HEALTH_READY_TIMEOUT_MS,
    );
    await Promise.race([role.start(), stop.expired]);
    started = true;
    const running = worker.run();
    ran = true;
    if (stop.requested) {
      worker.shutdown();
    }
    await Promise.race([running, stop.expired]);
    if (!stop.requested) {
      throw new Error('The Temporal Worker stopped without a shutdown');
    }
  } finally {
    health?.close();
    try {
      // After an expired stop, units may still hold these resources; the process exits instead.
      if (!stop.timedOut) {
        await release(role, connection, ran);
      }
    } finally {
      // Kept until here, so a second signal during cleanup does not end the process early.
      stop.dispose();
    }
  }
}
