// Specification: what Story Play asks of Temporal (SP-50, SP-111, SP-338) and its recovery schedule (SP-110).
import assert from 'node:assert/strict';
import { it, vi } from 'vitest';
import {
  Client,
  Connection,
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
  WorkflowNotFoundError,
  type ScheduleDescription,
  type WorkflowExecutionDescription,
} from '@temporalio/client';
import { TypedSearchAttributes } from '@temporalio/common';
import { temporal } from '@temporalio/proto';
import { z } from 'zod';
import { StoryWorkflowClient } from './story-workflow.client.js';

const startOptions = z.object({
  workflowId: z.string(),
  taskQueue: z.string(),
  args: z.array(z.unknown()),
  workflowIdReusePolicy: z.string(),
  workflowRunTimeout: z.number().positive(),
});
const scheduleOptions = z.object({
  state: z.object({ note: z.string() }).optional(),
  spec: z.unknown(),
  action: z.object({
    workflowRunTimeout: z.number(),
    priority: z.unknown(),
  }),
  policies: z.unknown(),
});

const { WorkflowExecutionStatus } = temporal.api.enums.v1;
const STATUS = {
  RUNNING: WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_RUNNING,
  COMPLETED: WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_COMPLETED,
  TIMED_OUT: WorkflowExecutionStatus.WORKFLOW_EXECUTION_STATUS_TIMED_OUT,
} as const;
type Status = keyof typeof STATUS;
const ATTRIBUTES = {
  searchAttributes: {},
  typedSearchAttributes: new TypedSearchAttributes(),
};

/** What Temporal tells of an execution in this state. */
const described = (name: Status): WorkflowExecutionDescription => ({
  ...ATTRIBUTES,
  type: 'storyAttemptWorkflow',
  workflowId: 'w',
  runId: 'r',
  taskQueue: 'queue',
  status: { code: STATUS[name], name },
  historyLength: 1,
  startTime: new Date(0),
  raw: {},
  staticDetails: () => Promise.resolve(undefined),
  staticSummary: () => Promise.resolve(undefined),
});

/** The recovery schedule as an earlier release left it, with an operator's note. */
const EXISTING: ScheduleDescription = {
  ...ATTRIBUTES,
  scheduleId: 'story-play-recovery',
  spec: { intervals: [{ every: 1, offset: 0 }] },
  action: {
    type: 'startWorkflow',
    workflowType: 'storyRecoveryWorkflow',
    workflowId: 'story-play-recovery',
    taskQueue: 'queue',
    args: [],
  },
  policies: { overlap: 'SKIP', catchupWindow: 1, pauseOnFailure: false },
  state: { paused: false, note: 'kept' },
  info: {
    recentActions: [],
    nextActionTimes: [],
    numActionsTaken: 0,
    numActionsMissedCatchupWindow: 0,
    numActionsSkippedOverlap: 0,
    createdAt: new Date(0),
    lastUpdatedAt: undefined,
    runningActions: [],
  },
  raw: {},
};

/** The service over a Temporal client that never connects; what it is asked is recorded. */
function clientOver(
  given: { start?: Error; describe?: Error | Status; create?: Error } = {},
) {
  const calls: unknown[][] = [];
  const answer = (error: Error | undefined) =>
    error === undefined ? Promise.resolve() : Promise.reject(error);
  const client = new Client({ connection: Connection.lazy() });
  const { workflow, schedule } = client;
  const handleOf = workflow.getHandle.bind(workflow);
  const scheduleOf = schedule.getHandle.bind(schedule);
  vi.spyOn(workflow, 'start').mockImplementation((type, options) => {
    calls.push(['start', type, options]);
    return answer(given.start).then(() => ({
      ...handleOf(options.workflowId),
      firstExecutionRunId: 'run-1',
      eagerlyStarted: false,
    }));
  });
  vi.spyOn(workflow, 'getHandle').mockImplementation((id, run) => {
    calls.push(['lookup', id, run]);
    return {
      ...handleOf(id, run),
      describe: () =>
        given.describe instanceof Error
          ? Promise.reject(given.describe)
          : Promise.resolve(described(given.describe ?? 'RUNNING')),
    };
  });
  vi.spyOn(schedule, 'create').mockImplementation((options) => {
    calls.push(['create', options]);
    return answer(given.create).then(() => scheduleOf(options.scheduleId));
  });
  vi.spyOn(schedule, 'getHandle').mockImplementation((id) => ({
    ...scheduleOf(id),
    update: (change) => {
      calls.push(['update', id, change(EXISTING)]);
      return Promise.resolve();
    },
  }));
  const imageJobs = {
    start: (job: Readonly<{ workflowId: string; jobId: string }>) => {
      calls.push(['image job', job]);
      return Promise.resolve();
    },
  };
  return {
    calls,
    client: new StoryWorkflowClient(client, 'queue', imageJobs),
  };
}

const started = () =>
  new WorkflowExecutionAlreadyStartedError('started', 'id', 'type');
const missing = () => new WorkflowNotFoundError('gone', 'id', undefined);

it('SP-50 an attempt is one Workflow under its own id, and may start again only once closed', async () => {
  const { calls, client } = clientOver();
  await client.startAttempt('a1', 'actor-1');
  const [[, type, options] = []] = calls;
  assert.equal(type, 'storyAttemptWorkflow');
  const { workflowRunTimeout: _, ...rest } = startOptions.parse(options);
  assert.deepEqual(rest, {
    workflowId: 'story-attempt-a1',
    taskQueue: 'queue',
    args: [{ attemptId: 'a1' }],
    workflowIdReusePolicy: 'ALLOW_DUPLICATE',
  });
});

it('SP-466 SP-467 an attempt starts as new work, under the share of who asked', async () => {
  const { calls, client } = clientOver();
  await client.startAttempt('a1', 'actor-1');
  const [[, , options] = []] = calls;
  assert.deepEqual(z.object({ priority: z.unknown() }).parse(options), {
    priority: { priorityKey: 3, fairnessKey: 'actor-1' },
  });
});

it('SP-338 an illustration’s job is started by the image jobs it was given, under the illustration’s id', async () => {
  const { calls, client } = clientOver();
  await client.startIllustration({
    illustrationId: 'i1',
    jobId: 'j1',
    actorId: 'actor-1',
  });
  assert.deepEqual(calls, [
    [
      'image job',
      {
        workflowId: 'illustration/i1',
        jobId: 'j1',
        fairnessKey: 'actor-1',
      },
    ],
  ]);
});

it('SP-50 a repeated start is harmless, and any other failure is raised', async () => {
  await clientOver({ start: started() }).client.startAttempt('a1', 'actor-1');
  const down = clientOver({ start: new Error('down') }).client;
  await assert.rejects(down.startAttempt('a1', 'actor-1'), /down/);
});

it('SP-111 a running execution runs and any other known one has ended', async () => {
  for (const [name, expected] of [
    ['RUNNING', 'running'],
    ['COMPLETED', 'ended'],
    ['TIMED_OUT', 'ended'],
  ] as const) {
    const { calls, client } = clientOver({ describe: name });
    assert.equal(
      await client.lookupExecution({ attemptId: 'a1', executionRef: 'w/r' }),
      expected,
    );
    assert.deepEqual(calls, [['lookup', 'w', 'r']]);
  }
});

it('SP-111 an execution the engine does not know is unknown, and an attempt never bound has none', async () => {
  const { calls, client } = clientOver({ describe: missing() });
  const ask = (executionRef: string | null) =>
    client.lookupExecution({ attemptId: 'a1', executionRef });
  assert.equal(await ask('w'), 'unknown');
  assert.equal(await ask(null), 'ended');
  assert.deepEqual(calls, [
    ['lookup', 'w', undefined],
    ['lookup', 'story-attempt-a1', undefined],
  ]);
});

it('SP-111 a failed lookup throws', async () => {
  const { client } = clientOver({ describe: new Error('down') });
  await assert.rejects(
    client.lookupExecution({ attemptId: 'a1', executionRef: null }),
    /down/,
  );
});

it('SP-110 the recovery schedule is created, or an existing one brought to the wanted interval', async () => {
  const fresh = clientOver();
  await fresh.client.keepRecoverySchedule({ intervalMs: 5 });
  assert.equal(fresh.calls.length, 1);
  const exists = clientOver({
    create: new ScheduleAlreadyRunning('exists', 'story-play-recovery'),
  });
  await exists.client.keepRecoverySchedule({ intervalMs: 5 });
  const [, id, wanted] = exists.calls[1] ?? [];
  assert.equal(id, 'story-play-recovery');
  const { state, spec, policies } = scheduleOptions.parse(wanted);
  assert.equal(state?.note, 'kept');
  assert.deepEqual(spec, { intervals: [{ every: 5 }] });
  assert.deepEqual(policies, { overlap: 'SKIP' });
  const down = clientOver({ create: new Error('down') }).client;
  await assert.rejects(down.keepRecoverySchedule(), /down/);
});

it('SP-114 a scheduled pass is ended after five minutes', async () => {
  const { calls, client } = clientOver();
  await client.keepRecoverySchedule();
  const [[, options] = []] = calls;
  const { action } = scheduleOptions.parse(options);
  assert.equal(action.workflowRunTimeout, 300_000);
});

it('SP-466 the recovery pass is scheduled ahead of all other work', async () => {
  const { calls, client } = clientOver();
  await client.keepRecoverySchedule();
  const [[, options] = []] = calls;
  const { action } = scheduleOptions.parse(options);
  assert.deepEqual(action.priority, { priorityKey: 1 });
});

it('SP-262 an attempt is started with the time its execution may take', async () => {
  const { calls, client } = clientOver();
  await client.startAttempt('a1', 'actor-1');
  const [[, , options] = []] = calls;
  // 15.5 minutes, after which recovery also takes an unknown run as ended (SP-111).
  assert.equal(startOptions.parse(options).workflowRunTimeout, 930_000);
});
