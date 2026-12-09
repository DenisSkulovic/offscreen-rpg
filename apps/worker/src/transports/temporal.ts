// Native Temporal host for one compiled workload. Not a shared transport interface.
import {
  NativeConnection,
  Worker,
  type WorkerOptions,
} from '@temporalio/worker';
import type { WorkerConfig } from '../config/env.schema.js';
import { listenHealth } from '../health.js';

export type TemporalWorkload = {
  activities: NonNullable<WorkerOptions['activities']>;
  dataConverter: NonNullable<WorkerOptions['dataConverter']>;
  workflowsPath: string;
  start: () => Promise<void>;
  checkReady: () => Promise<void> | void;
  close: () => Promise<void>;
};

export async function runTemporalWorker(
  config: WorkerConfig,
  role: TemporalWorkload,
): Promise<void> {
  const connection = await NativeConnection.connect({
    address: config.TEMPORAL_ADDRESS,
  });
  const worker = await Worker.create({
    connection,
    namespace: config.TEMPORAL_NAMESPACE,
    taskQueue: config.TEMPORAL_TASK_QUEUE,
    activities: role.activities,
    dataConverter: role.dataConverter,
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
  });

  let started = false;
  const health = await listenHealth(
    {
      live: () => worker.getState() !== 'FAILED',
      started: () => started,
      async ready() {
        if (!started || worker.getState() !== 'RUNNING') {
          return false;
        }
        await role.checkReady();
        return true;
      },
    },
    config.HEALTH_HOST,
    config.HEALTH_PORT,
  );
  try {
    await role.start();
    started = true;
    // The SDK runtime stops polling and drains on SIGTERM and SIGINT.
    await worker.run();
  } finally {
    health.close();
    await role.close();
    await connection.close();
  }
}
