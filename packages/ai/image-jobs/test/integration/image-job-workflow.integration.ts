// Specification: the job's Workflow and its start on a Temporal test server, with stand-in
// Activities (IMJ-68, IMJ-91, IMJ-101, IMJ-69, IMJ-71, IMJ-72). No database and no supplier is reached.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Client } from '@temporalio/client';
import { ApplicationFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { IMAGE_JOB_LIFETIME_MS } from '../../src/index.js';
import type { ImageJobActivities } from '../../src/worker/image-job.activities.js';
import { ImageJobWorkflowClient } from '../../src/worker/index.js';

const QUEUE = 'image-jobs';
/** The name a consumer registers the Workflow under. */
const TYPE = 'consumerImageWorkflow';

/** The steps each job's Activities were asked for, in order, one entry for each try. */
const asked: string[] = [];
let release = (): void => undefined;
const held = new Promise<void>((resolve) => {
  release = resolve;
});

/** Records a try and answers how often this step of this job has been tried. */
const step = (name: string, jobId: string): number => {
  asked.push(`${jobId} ${name}`);
  return asked.filter((s) => s === `${jobId} ${name}`).length;
};

/** As a step that asks a supplier answers while there is nothing yet. */
const notReady = () =>
  ApplicationFailure.create({
    message: 'not ready',
    category: 'BENIGN',
    nextRetryDelay: 20,
  });

const activities: ImageJobActivities = {
  imageJobOrder: async ({ jobId }) => {
    step('order', jobId);
    if (jobId === 'held') {
      await held;
    }
    return { kind: jobId === 'late' || jobId === 'done' ? 'sent' : 'ended' };
  },
  imageJobWait: ({ jobId }) => {
    const tries = step('wait', jobId);
    if (jobId === 'late') {
      return Promise.resolve({ kind: 'timeout' });
    }
    return tries < 3
      ? Promise.reject(notReady())
      : Promise.resolve({ kind: 'completed' });
  },
  imageJobFinish: ({ jobId, end }) => {
    const tries = step(`finish ${end.kind}`, jobId);
    return jobId === 'done' && tries < 2
      ? Promise.reject(notReady())
      : Promise.resolve();
  },
};

let env: TestWorkflowEnvironment;
let worker: Worker;
let running: Promise<void>;
let client: Client;
let jobs: ImageJobWorkflowClient;

beforeAll(async () => {
  const cli = process.env.TEMPORAL_CLI;
  assert.ok(cli, 'TEMPORAL_CLI names the pinned Temporal CLI');
  env = await TestWorkflowEnvironment.createLocal({
    server: {
      executable: { type: 'existing-path', path: cli },
      ip: '127.0.0.1',
      ui: false,
    },
  });
  // A consumer's file of Workflows: the package's Workflow under the consumer's name.
  const workflowBundle = await bundleWorkflowCode({
    workflowsPath: join(import.meta.dirname, '../fixtures/image-workflows.ts'),
  });
  worker = await Worker.create({
    connection: env.nativeConnection,
    namespace: env.namespace ?? 'default',
    taskQueue: QUEUE,
    workflowBundle,
    activities,
  });
  running = worker.run();
  client = env.client;
  jobs = new ImageJobWorkflowClient(client, QUEUE, TYPE);
}, 60_000);

afterAll(async () => {
  worker.shutdown();
  await running;
  await env.teardown();
});

/** Runs a job's Workflow to its end and answers what its history scheduled. */
async function ran(jobId: string, fairnessKey?: string) {
  const workflowId = `image/${jobId}`;
  await jobs.start({ workflowId, jobId, fairnessKey });
  const handle = client.workflow.getHandle(workflowId);
  await handle.result();
  const events = (await handle.fetchHistory()).events ?? [];
  const [started] = events.flatMap(
    ({ workflowExecutionStartedEventAttributes: start }) =>
      start ? [start.priority] : [],
  );
  return {
    priority: [started?.fairnessKey, started?.priorityKey],
    steps: asked
      .filter((s) => s.startsWith(`${jobId} `))
      .map((s) => s.slice(jobId.length + 1)),
    timers: events.filter((e) => e.timerStartedEventAttributes).length,
    scheduled: events.flatMap(
      ({ activityTaskScheduledEventAttributes: activity }) =>
        activity
          ? [
              {
                name: activity.activityType?.name,
                tryMs: millis(activity.startToCloseTimeout),
                allMs: millis(activity.scheduleToCloseTimeout),
                heartbeatMs: millis(activity.heartbeatTimeout),
                attempts: activity.retryPolicy?.maximumAttempts ?? 0,
                pauseMs: millis(activity.retryPolicy?.initialInterval),
                growth: activity.retryPolicy?.backoffCoefficient,
                maxPauseMs: millis(activity.retryPolicy?.maximumInterval),
                never: activity.retryPolicy?.nonRetryableErrorTypes,
                rank: activity.priority?.priorityKey ?? 0,
              },
            ]
          : [],
    ),
  };
}

function millis(
  duration: { seconds?: unknown; nanos?: number | null } | null | undefined,
): number {
  return Number(duration?.seconds ?? 0) * 1000 + (duration?.nanos ?? 0) / 1e6;
}

const NEVER = ['PayloadDecodeError', 'PayloadTooLargeError'];
const MINUTE = 60_000;

describe('IMJ-68 the Workflow of an image job', () => {
  it('IMJ-68 IMJ-69 IMJ-91 IMJ-101 orders, waits and finishes in three Activities without a timer, each trying again while it is not ready', async () => {
    const run = await ran('done');
    assert.deepEqual(run.steps, [
      'order',
      'wait',
      'wait',
      'wait',
      'finish completed',
      'finish completed',
    ]);
    assert.equal(run.timers, 0);
    // None of its own for the order, which takes the start's (IMJ-68).
    assert.deepEqual(
      run.scheduled.map(({ rank }) => rank),
      [0, 2, 2],
    );
    assert.deepEqual(
      run.scheduled.map(({ name }) => name),
      ['imageJobOrder', 'imageJobWait', 'imageJobFinish'],
    );
    const [order, wait, finish] = run.scheduled;
    assert.ok(order && wait && finish);
    assert.deepEqual(
      [order.tryMs, order.attempts, order.pauseMs, order.growth],
      [3 * MINUTE, 5, 5000, 2],
    );
    assert.deepEqual(
      [wait.tryMs, wait.allMs, wait.attempts, wait.pauseMs, wait.growth],
      [MINUTE, 15 * MINUTE, 0, 5000, 1],
    );
    assert.deepEqual(
      [finish.tryMs, finish.allMs, finish.attempts, finish.maxPauseMs],
      [5 * MINUTE, 15 * MINUTE, 0, MINUTE],
    );
    assert.deepEqual([finish.pauseMs, finish.growth], [5000, 2]);
    for (const { heartbeatMs, never } of run.scheduled) {
      assert.deepEqual([heartbeatMs, never], [30_000, NEVER]);
    }
  });

  it('IMJ-68 IMJ-71 a job starts as new work under the key it is given, and is waited for and finished ahead of new work', async () => {
    const run = await ran('ranked', 'account-1');
    assert.equal(run.steps.length, 1);
    assert.deepEqual(run.priority, ['account-1', 3]);
  });

  it('IMJ-68 finishes as the wait answered, and a job its order ended has no further step', async () => {
    assert.deepEqual((await ran('late')).steps, [
      'order',
      'wait',
      'finish timeout',
    ]);
    assert.deepEqual((await ran('over')).steps, ['order']);
  });

  it('IMJ-71 IMJ-72 a job is started under the consumer’s id and name, left alone while it runs, and may start again once ended', async () => {
    const first = { workflowId: 'image/held', jobId: 'held' };
    await jobs.start(first);
    const handle = client.workflow.getHandle(first.workflowId);
    const { runId, type, taskQueue } = await handle.describe();
    await jobs.start(first);
    assert.equal((await handle.describe()).runId, runId);
    assert.deepEqual([type, taskQueue], [TYPE, QUEUE]);
    const { executionConfig } = (await handle.describe()).raw;
    assert.equal(
      millis(executionConfig?.workflowRunTimeout),
      IMAGE_JOB_LIFETIME_MS,
    );
    release();
    await handle.result();
    await jobs.start(first);
    assert.notEqual((await handle.describe()).runId, runId);
    await handle.result();
  });
});
