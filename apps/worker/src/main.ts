// Generic bounded Worker host: one role per process; the role's package owns the work.
import { NativeConnection, Worker } from '@temporalio/worker';
import { ConfigurationError, readWorkerConfig } from './config/env.schema.js';
import { listenHealth } from './health.js';
import { createStoryPlayRole } from './roles/story-play.js';

/** Raw errors can carry connection strings or content; only their name is printed. */
const log = (message: string, error?: unknown): void =>
  console.error(error instanceof Error ? `${message}: ${error.name}` : message);

async function main(): Promise<void> {
  const config = readWorkerConfig(process.env);
  // `WORKER_ROLE` has one value; a second role makes this the switch.
  const role = await createStoryPlayRole(config, log);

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
        if (!started || worker.getState() !== 'RUNNING') return false;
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

main().catch((error: unknown) => {
  if (error instanceof ConfigurationError) log(error.message);
  else log('Worker stopped', error);
  process.exit(1);
});
