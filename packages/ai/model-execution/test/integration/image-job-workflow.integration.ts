// Specification: the job's Workflow and its start on a Temporal test server, with stand-in
// Activities (MEX-198, MEX-199, MEX-200, MEX-202, MEX-203). No database and no supplier is reached.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import type { Client } from '@temporalio/client';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { IMAGE_JOB_LIFETIME_MS } from '../../src/index.js';
import type { ImageJobActivities } from '../../src/worker/image-job.activities.js';
import { ImageJobWorkflowClient } from '../../src/worker/index.js';

const QUEUE = 'image-jobs';
/** The name a consumer registers the Workflow under. */
const TYPE = 'consumerImageWorkflow';

/** The steps each job's Activities were asked for, in order. */
const asked: string[] = [];
let release = (): void => undefined;
const held = new Promise<void>((resolve) => {
  release = resolve;
});

const step = (name: string, jobId: string) => {
  asked.push(`${jobId} ${name}`);
};

const activities: ImageJobActivities = {
  imageJobAuthorize: async ({ jobId }) => {
    step('authorize', jobId);
    if (jobId === 'held') {
      await held;
    }
    return { next: jobId === 'late' || jobId === 'done' ? 'submit' : 'end' };
  },
  imageJobSubmit: ({ jobId }) => {
    step('submit', jobId);
    return Promise.resolve({ next: 'poll', pollMs: 20 });
  },
  imageJobStatus: ({ jobId }) => {
    step('status', jobId);
    if (jobId === 'late') {
      return Promise.resolve({ next: 'cancel' });
    }
    return Promise.resolve(
      asked.filter((s) => s === `${jobId} status`).length === 1
        ? { next: 'poll', pollMs: 30 }
        : { next: 'finish', end: { kind: 'completed' } },
    );
  },
  imageJobCancel: ({ jobId }) => {
    step('cancel', jobId);
    return Promise.resolve({ next: 'finish', end: { kind: 'timeout' } });
  },
  imageJobFinish: ({ jobId, end }) => {
    step(`finish ${end.kind}`, jobId);
    return Promise.resolve();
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
async function ran(jobId: string) {
  const workflowId = `image/${jobId}`;
  await jobs.start({ workflowId, jobId });
  const handle = client.workflow.getHandle(workflowId);
  await handle.result();
  const events = (await handle.fetchHistory()).events ?? [];
  return {
    description: await handle.describe(),
    steps: asked
      .filter((s) => s.startsWith(`${jobId} `))
      .map((s) => s.slice(jobId.length + 1)),
    timers: events.flatMap(({ timerStartedEventAttributes: timer }) =>
      timer ? [millis(timer.startToFireTimeout)] : [],
    ),
    limits: events.flatMap(
      ({ activityTaskScheduledEventAttributes: activity }) =>
        activity
          ? [
              [
                activity.activityType?.name,
                millis(activity.startToCloseTimeout),
                activity.retryPolicy?.maximumAttempts,
                millis(activity.retryPolicy?.initialInterval),
              ],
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

describe('MEX-198 the Workflow of an image job', () => {
  it('MEX-198 MEX-199 MEX-200 authorizes, submits once, waits out each poll delay on a timer and finishes, within each Activity’s limits', async () => {
    const run = await ran('done');
    assert.deepEqual(run.steps, [
      'authorize',
      'submit',
      'status',
      'status',
      'finish completed',
    ]);
    assert.deepEqual(run.timers, [20, 30]);
    assert.deepEqual(run.limits, [
      ['imageJobAuthorize', 120_000, 5, 2000],
      ['imageJobSubmit', 120_000, 1, 1000],
      ['imageJobStatus', 60_000, 3, 1000],
      ['imageJobStatus', 60_000, 3, 1000],
      ['imageJobFinish', 300_000, 3, 2000],
    ]);
  });

  it('MEX-198 MEX-199 cancels when told and finishes as the cancellation says', async () => {
    const run = await ran('late');
    assert.deepEqual(run.steps, [
      'authorize',
      'submit',
      'status',
      'cancel',
      'finish timeout',
    ]);
    assert.deepEqual(run.limits[3], ['imageJobCancel', 60_000, 1, 1000]);
  });

  it('MEX-202 MEX-203 a job is started under the consumer’s id and name, left alone while it runs, and may start again once ended', async () => {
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
