// Native Temporal host for one compiled workload. Not a shared transport interface.
import {
  NativeConnection,
  Runtime,
  Worker,
  type WorkerOptions,
} from '@temporalio/worker';
import type { WorkerConfig } from '../config/env.schema.js';
import { listenHealth } from '../health.js';
import {
  frontendServing,
  sdkTelemetry,
  sourceMetrics,
} from './temporal-telemetry.js';
import type { ReportUnit } from '../units.js';
import { activityUnits } from './temporal-units.js';

export interface TemporalWorkload {
  activities: NonNullable<WorkerOptions['activities']>;
  dataConverter: NonNullable<WorkerOptions['dataConverter']>;
  workflowsPath: string;
  start: () => Promise<void>;
  checkReady: () => Promise<void> | void;
  close: () => Promise<void>;
}

/** What reaches outside the process: the SDK and the health listener. Tests pass stand-ins. */
const hostParts = {
  runtime: Runtime,
  nativeConnection: NativeConnection,
  worker: Worker,
  listenHealth,
};

const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

/** The source's native options: its queue, build, caps and shutdown bounds. */
function createWorker(
  parts: typeof hostParts,
  connection: NativeConnection,
  config: WorkerConfig,
  { role, report }: { role: TemporalWorkload; report: ReportUnit },
) {
  return parts.worker.create({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    taskQueue: config.TEMPORAL_TASK_QUEUE,
    activities: role.activities,
    dataConverter: role.dataConverter,
    interceptors: {
      activity: [
        activityUnits(config.WORKER_ROLE, config.TEMPORAL_TASK_QUEUE, report),
      ],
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
  if (!(await frontendServing(connection, timeoutMs))) {
    return false;
  }
  await role.checkReady();
  return true;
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
  const expired = new Promise<never>((resolve, reject) => {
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
  parts: typeof hostParts = hostParts,
  report: ReportUnit = () => undefined,
): Promise<void> {
  parts.runtime.install({ shutdownSignals: [], ...sdkTelemetry(config) });
  const connection = await parts.nativeConnection.connect({
    address: config.TEMPORAL_ADDRESS,
  });
  const worker = await createWorker(parts, connection, config, {
    role,
    report,
  });
  const stop = stopControl(
    worker,
    config.WORKER_SHUTDOWN_GRACE_MS + config.WORKER_SHUTDOWN_CANCEL_MS,
    sourceMetrics(worker, connection, config),
  );
  let started = false;
  let ran = false;
  let health: Awaited<ReturnType<typeof listenHealth>> | undefined;
  try {
    health = await parts.listenHealth(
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
