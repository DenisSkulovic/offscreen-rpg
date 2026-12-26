// The built Worker, stopped while a unit is in flight, on a real Temporal server and database.
import assert from 'node:assert/strict';
import { Client, Connection } from '@temporalio/client';
import { beforeEach, onTestFinished, test } from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { env } from '../fixtures/env.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';

const queue = env.TEMPORAL_TASK_QUEUE;

/**
 * More than the requests a Worker can hold open for Workflow tasks: at most 10. Each takes one unit
 * of those started after the signal, so the last is taken only by a request made after it.
 */
const LATE_UNITS = 12;

/** New Workflows go to the Worker's build: the operator's step after a rollout. */
async function makeCurrent({ workflowService }: Connection): Promise<boolean> {
  await workflowService.setWorkerDeploymentCurrentVersion({
    namespace: env.TEMPORAL_NAMESPACE,
    deploymentName: env.WORKER_DEPLOYMENT_NAME,
    buildId: env.WORKER_BUILD_ID,
  });
  return true;
}

let database: TestDatabase;
let worker: Awaited<ReturnType<typeof startWorker>>;
let client: Client;

/** A ready Worker whose build is the current one, and a client of its Temporal server. */
beforeEach(async () => {
  database = await createTestDatabase();
  onTestFinished(() => database.close());
  const { address } = await startTemporal();
  worker = await startWorker({
    TEMPORAL_ADDRESS: address,
    DATABASE_URL: database.urls.runtime,
  });
  await becomes(worker.ready, 200, 20);
  const connection = await Connection.connect({ address });
  onTestFinished(() => connection.close());
  await becomes(() => makeCurrent(connection), true, 10);
  client = new Client({ connection });
});

test('WRK-19 WRK-23 a stopped Worker finishes the unit in flight, asks for no other, and exits zero', async () => {
  const start = (workflowId: string) =>
    client.workflow.start('storyRecoveryWorkflow', {
      workflowId,
      taskQueue: queue,
    });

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
  const late = [];
  for (let unit = 1; unit <= LATE_UNITS; unit += 1) {
    late.push(await start(`late-${String(unit)}`));
  }
  assert.ok(worker.isRunning());
  await database.admin.query('COMMIT');

  assert.equal(await worker.exited, 0);
  const { events } = await held.fetchHistory();
  const ends = events?.filter(
    (event) => event.activityTaskCompletedEventAttributes,
  );
  assert.equal(ends?.length, 1);
  const last = late.at(-1);
  assert.ok(last);
  const { events: untouched } = await last.fetchHistory();
  assert.ok(
    !untouched?.some((event) => event.workflowTaskStartedEventAttributes),
  );
});
