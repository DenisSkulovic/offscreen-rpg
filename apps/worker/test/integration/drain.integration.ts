// The built Worker, stopped while a unit is in flight, on a real Temporal server and database.
import assert from 'node:assert/strict';
import { Client, Connection } from '@temporalio/client';
import { onTestFinished, test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import { env } from '../fixtures/env.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';

const queue = env.TEMPORAL_TASK_QUEUE;

/** New Workflows go to the Worker's build: the operator's step after a rollout. */
async function makeCurrent({ workflowService }: Connection): Promise<boolean> {
  await workflowService.setWorkerDeploymentCurrentVersion({
    namespace: env.TEMPORAL_NAMESPACE,
    deploymentName: env.WORKER_DEPLOYMENT_NAME,
    buildId: env.WORKER_BUILD_ID,
  });
  return true;
}

// Starting two processes takes most of its time.
test(
  'WRK-19 WRK-23 a stopped Worker finishes the unit in flight, takes no other, and exits zero',
  { timeout: 30_000 },
  async () => {
    const database = await createTestDatabase();
    onTestFinished(() => database.close());
    const { address } = await startTemporal();
    const worker = await startWorker({
      TEMPORAL_ADDRESS: address,
      DATABASE_URL: database.urls.runtime,
    });
    await becomes(worker.ready, 200, 20);
    const connection = await Connection.connect({ address });
    onTestFinished(() => connection.close());
    await becomes(() => makeCurrent(connection), true, 10);
    const { workflow } = new Client({ connection });
    const start = (workflowId: string) =>
      workflow.start('storyRecoveryWorkflow', { workflowId, taskQueue: queue });

    // The unit is held at a known point: its first read of the attempts waits for this lock.
    await database.admin.query('BEGIN; LOCK TABLE story_attempt');
    const held = await start('held');
    const hasStarted = async () =>
      (await held.describe()).raw.pendingActivities?.some((activity) =>
        Boolean(activity.lastStartedTime),
      ) === true;
    await becomes(hasStarted, true, 5);
    await database.waitUntilBlocked();

    worker.signal('SIGTERM');
    await becomes(worker.ready, 503, 1);
    const late = await start('late');
    assert.ok(worker.isRunning());
    await database.admin.query('COMMIT');

    assert.equal(await worker.exited, 0);
    const { events } = await held.fetchHistory();
    const ends = events?.filter(
      (event) => event.activityTaskCompletedEventAttributes,
    );
    assert.equal(ends?.length, 1);
    const { events: untouched } = await late.fetchHistory();
    assert.ok(
      !untouched?.some((event) => event.workflowTaskStartedEventAttributes),
    );
  },
);
