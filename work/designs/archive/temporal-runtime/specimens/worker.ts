import { NativeConnection, Worker } from '@temporalio/worker';
import type { WorkerOptions, WorkerStatus } from '@temporalio/worker';

export type TemporalWorkerOptions = Omit<WorkerOptions, 'connection' | 'namespace'> & {
  address: string;
  namespace: string;
  connection?: never;
};

export interface RunningTemporalWorker {
  readonly termination: Promise<void>;
  getStatus(): WorkerStatus;
  close(): Promise<void>;
}

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Temporal ${name} must be a nonempty string`);
  }
  return value.trim();
}

// Release a safely closable connection without masking the original failure.
async function closeAfterFailure(connection: NativeConnection, primary: unknown): Promise<never> {
  try {
    await connection.close();
  } catch (cleanupError) {
    if (!Object.is(primary, cleanupError)) {
      throw new AggregateError([primary, cleanupError], 'Temporal Worker and connection cleanup failed');
    }
  }
  throw primary;
}

/** Own one native Worker. The process owner supplies signals and outer deadlines. */
export async function startTemporalWorker(
  options: TemporalWorkerOptions,
  startupSignal?: AbortSignal,
): Promise<RunningTemporalWorker> {
  // Validate the explicit routing and workload before acquiring resources.
  if (typeof options !== 'object' || options === null || 'connection' in options) {
    throw new Error('Temporal Worker requires options without a caller-owned connection');
  }
  const { address: rawAddress, ...nativeOptions } = options;
  const address = requireText(rawAddress, 'address');
  nativeOptions.namespace = requireText(nativeOptions.namespace, 'namespace');
  nativeOptions.taskQueue = requireText(nativeOptions.taskQueue, 'taskQueue');

  // Plain Worker only until the actual Agents SDK plugin is verified.
  if (
    nativeOptions.plugins !== undefined &&
    (!Array.isArray(nativeOptions.plugins) || nativeOptions.plugins.length > 0)
  ) {
    throw new Error('Temporal Worker plugins are not supported in this evolution');
  }
  const hasPath = nativeOptions.workflowsPath !== undefined;
  const hasBundle = nativeOptions.workflowBundle !== undefined;
  if (hasPath) requireText(nativeOptions.workflowsPath, 'workflowsPath');
  if (
    hasBundle &&
    (typeof nativeOptions.workflowBundle !== 'object' || nativeOptions.workflowBundle === null)
  ) {
    throw new Error('Temporal workflowBundle must be an object');
  }
  const activities = nativeOptions.activities;
  const hasActivities =
    typeof activities === 'object' &&
    activities !== null &&
    Object.values(activities).some((activity) => typeof activity === 'function');
  if ((hasPath && hasBundle) || (!hasPath && !hasBundle && !hasActivities)) {
    throw new Error('Temporal Worker requires one workflow source or registered activities');
  }

  // An acquired connection can be closed before a Worker exists.
  startupSignal?.throwIfAborted();
  const connection = await NativeConnection.connect({ address });
  let worker: Worker;
  try {
    startupSignal?.throwIfAborted();
    worker = await Worker.create({ ...nativeOptions, connection });
  } catch (error) {
    return closeAfterFailure(connection, error);
  }

  // An initialized Worker has no public dispose method. Run it once, even
  // after a late startup abort, and use the native shutdown path below.
  // A run failure does not establish that the connection is safe to close.
  const run = worker.run();
  let runSettled = false;
  let shutdownRequested = false;
  const termination = run.then(
    () => {
      runSettled = true;
      if (worker.getState() !== 'STOPPED') {
        throw new Error('Temporal Worker quiescence was not established');
      }
      if (!shutdownRequested) throw new Error('Temporal Worker stopped unexpectedly');
    },
    (error: unknown) => {
      runSettled = true;
      throw error;
    },
  );
  // Keep the rejection observable without an unhandled-rejection window.
  void termination.catch(() => {});
  if (worker.getState() !== 'RUNNING') {
    throw new Error('Plain Temporal Worker did not enter RUNNING');
  }

  let closePromise: Promise<void> | undefined;
  async function closeOwned(): Promise<void> {
    // Native shutdown is legal only in RUNNING, and must precede drain.
    if (!runSettled && worker.getState() === 'RUNNING') {
      worker.shutdown();
      shutdownRequested = true;
    }

    // Only physical success plus STOPPED establishes safe release. Do not
    // close on rejected run or shutdown failure, even if SDK state changed.
    await run;
    if (worker.getState() !== 'STOPPED') {
      throw new Error('Temporal Worker quiescence was not established');
    }
    try {
      await termination;
    } catch (error) {
      return closeAfterFailure(connection, error);
    }
    await connection.close();
  }

  function close(): Promise<void> {
    if (closePromise === undefined) {
      closePromise = closeOwned();
      void closePromise.catch(() => {});
    }
    return closePromise;
  }

  if (startupSignal?.aborted) void close();
  return { termination, getStatus: () => worker.getStatus(), close };
}
