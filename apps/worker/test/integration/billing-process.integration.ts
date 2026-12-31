// The built process with the role `billing`, alone and beside `story-play`, and what a signal, a
// kill and an outage of the broker do to it. Only events of an ignored type are delivered, so no
// call to Stripe is made. Needs RABBITMQ_TEST_URL, RABBITMQ_TEST_ADMIN_URL, DB_TEST_ADMIN_URL and
// TEMPORAL_CLI.
import assert from 'node:assert/strict';
import { Client, Connection } from '@temporalio/client';
import { onTestFinished, test } from 'vitest';
import { billingEnv, env } from '../fixtures/env.js';
import { recordsOf } from '../fixtures/logger.js';
import { DEAD_QUEUE, openQueues, WORK_QUEUE } from '../fixtures/queue.js';
import { relay } from '../fixtures/relay.js';
import {
  becomes,
  startTemporal,
  startWorker,
} from '../fixtures/running-worker.js';
import { openEvents } from '../fixtures/stripe-events.js';

const IGNORED = 'charge.succeeded';

async function setup() {
  const queues = await openQueues();
  const events = await openEvents();
  const settings = {
    ...billingEnv,
    DATABASE_URL: events.database.urls.runtime,
    RABBITMQ_URL: queues.workerUrl,
  };
  /** Holds every claim of an event back until released, so that a unit stays in hand. */
  const holdClaims = async () => {
    await events.database.admin.query(
      'BEGIN; LOCK TABLE billing_event IN EXCLUSIVE MODE',
    );
    return async () => {
      await events.database.admin.query('COMMIT');
    };
  };
  return { queues, events, settings, holdClaims };
}

type Worker = Awaited<ReturnType<typeof startWorker>>;

/** The unit records of `role` that the Worker has written with this message. */
const units = (worker: Worker, message: string, role = 'billing') =>
  recordsOf(worker.printed().stdout.split('\n').filter(Boolean)).filter(
    (record) => record.msg === message && record.role === role,
  );

const writes = (
  worker: Worker,
  message: string,
  times: number,
  role?: string,
) =>
  becomes(
    () => Promise.resolve(units(worker, message, role).length >= times),
    true,
    20,
  );

test('WRK-19 WRK-107: a Worker told to stop with a message in hand finishes it, acknowledges it and exits zero', async () => {
  const { queues, events, settings, holdClaims } = await setup();
  const worker = await startWorker(settings);
  await worker.serves(20);
  const release = await holdClaims();
  await queues.publish(await events.store('evt_stop', IGNORED));
  await writes(worker, 'activity started', 1);

  worker.signal('SIGTERM');
  await release();

  assert.equal(await worker.exited, 0);
  assert.equal(units(worker, 'activity completed').length, 1);
  assert.equal((await events.read('evt_stop'))?.outcome, 'ignored');
  assert.equal(await queues.take(WORK_QUEUE), false);
}, 60_000);

test('WRK-7: a message in hand of a Worker that is killed is delivered to the next, which settles it', async () => {
  const { queues, events, settings, holdClaims } = await setup();
  const killed = await startWorker(settings);
  await killed.serves(20);
  const release = await holdClaims();
  await queues.publish(await events.store('evt_lost', IGNORED));
  await writes(killed, 'activity started', 1);
  killed.kill();
  await killed.exited;
  await release();

  const next = await startWorker(settings);
  await writes(next, 'activity completed', 1);

  assert.equal(units(next, 'activity started')[0]?.attempt, 2);
  next.signal('SIGTERM');
  assert.equal(await next.exited, 0);
  assert.equal(await queues.take(WORK_QUEUE), false);
  assert.equal(await queues.take(DEAD_QUEUE), false);
}, 60_000);

test('WRK-1 WRK-100 WRK-106 WRK-108: one process runs both roles, and a lost broker stops only the billing one', async () => {
  const { queues, events, settings } = await setup();
  const temporal = await startTemporal();
  const broker = await relay(new URL(queues.workerUrl));
  const worker = await startWorker({
    ...settings,
    WORKER_ROLES: 'all',
    TEMPORAL_ADDRESS: temporal.address,
    RABBITMQ_URL: broker.url,
  });
  await worker.serves(30);
  const connection = await Connection.connect({ address: temporal.address });
  onTestFinished(() => connection.close());
  // New Workflows go to the Worker's build: the operator's step after a rollout.
  await becomes(
    () =>
      connection.workflowService
        .setWorkerDeploymentCurrentVersion({
          namespace: env.TEMPORAL_NAMESPACE,
          deploymentName: env.WORKER_DEPLOYMENT_NAME,
          buildId: env.WORKER_BUILD_ID,
        })
        .then(() => true),
    true,
    10,
  );
  await queues.publish(await events.store('evt_first', IGNORED));
  await writes(worker, 'activity completed', 1);

  broker.cut();
  await becomes(worker.ready, 503, 10);
  // The other role goes on: its Workflow runs, and its Activity is a unit of the process.
  const client = new Client({ connection });
  await client.workflow.start('storyRecoveryWorkflow', {
    workflowId: 'while-the-broker-is-lost',
    taskQueue: env.TEMPORAL_TASK_QUEUE,
  });
  await writes(worker, 'activity completed', 1, 'story-play');
  assert.equal(worker.isRunning(), true);

  await broker.restore();
  await worker.serves(20);
  await queues.publish(await events.store('evt_after', IGNORED));
  await writes(worker, 'activity completed', 2);
  worker.signal('SIGTERM');
  assert.equal(await worker.exited, 0);
}, 90_000);
