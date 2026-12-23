// Specification: what Story Play asks of Temporal (SP-50, SP-111, SP-215) and its recovery schedule (SP-110).
import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import {
  Client,
  Connection,
  ScheduleAlreadyRunning,
  WorkflowExecutionAlreadyStartedError,
  WorkflowNotFoundError,
} from '@temporalio/client';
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
  state: z.string().optional(),
  spec: z.unknown(),
  policies: z.unknown(),
});

/** The service over a Temporal client that never connects; what it is asked is recorded. */
function clientOver(
  given: { start?: Error; describe?: Error | string; create?: Error } = {},
) {
  const calls: unknown[][] = [];
  const answer = (error: Error | undefined) =>
    error === undefined ? Promise.resolve() : Promise.reject(error);
  const temporal = new Client({ connection: Connection.lazy() });
  mock.method(temporal.workflow, 'start', (type: string, options: unknown) => {
    calls.push(['start', type, options]);
    return answer(given.start);
  });
  mock.method(temporal.workflow, 'getHandle', (id: string, run?: string) => {
    calls.push(['lookup', id, run]);
    return {
      describe: () =>
        given.describe instanceof Error
          ? Promise.reject(given.describe)
          : Promise.resolve({ status: { name: given.describe } }),
    };
  });
  mock.method(temporal.schedule, 'create', (options: unknown) => {
    calls.push(['create', options]);
    return answer(given.create);
  });
  mock.method(temporal.schedule, 'getHandle', (id: string) => ({
    update: (change: (previous: object) => object) => {
      calls.push(['update', id, change({ state: 'kept' })]);
      return Promise.resolve();
    },
  }));
  return { calls, client: new StoryWorkflowClient(temporal, 'queue') };
}

const started = () =>
  new WorkflowExecutionAlreadyStartedError('started', 'id', 'type');
const missing = () => new WorkflowNotFoundError('gone', 'id', undefined);

it('SP-50 an attempt is one Workflow under its own id, and may start again only once closed', async () => {
  const { calls, client } = clientOver();
  await client.startAttempt('a1');
  const [[, type, options] = []] = calls;
  assert.equal(type, 'storyAttemptWorkflow');
  const { workflowRunTimeout, ...rest } = startOptions.parse(options);
  // One day, after which recovery takes an unknown run as ended (SP-111).
  assert.equal(workflowRunTimeout, 86_400_000);
  assert.deepEqual(rest, {
    workflowId: 'story-attempt-a1',
    taskQueue: 'queue',
    args: [{ attemptId: 'a1' }],
    workflowIdReusePolicy: 'ALLOW_DUPLICATE',
  });
});

it('SP-215 an illustration is one Workflow under its own id, given its job', async () => {
  const { calls, client } = clientOver();
  await client.startIllustration({ illustrationId: 'i1', jobId: 'j1' });
  const [[, type, options] = []] = calls;
  assert.equal(type, 'storyIllustrationWorkflow');
  const { workflowId, args } = startOptions.parse(options);
  assert.deepEqual([workflowId, args], ['illustration/i1', [{ jobId: 'j1' }]]);
});

it('SP-50 SP-215 a repeated start is harmless, and any other failure is raised', async () => {
  await clientOver({ start: started() }).client.startAttempt('a1');
  await clientOver({ start: started() }).client.startIllustration({
    illustrationId: 'i1',
    jobId: 'j1',
  });
  const down = clientOver({ start: new Error('down') }).client;
  await assert.rejects(down.startAttempt('a1'), /down/);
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
  assert.equal(state, 'kept');
  assert.deepEqual(spec, { intervals: [{ every: 5 }] });
  assert.deepEqual(policies, { overlap: 'SKIP' });
  const down = clientOver({ create: new Error('down') }).client;
  await assert.rejects(down.keepRecoverySchedule(), /down/);
});
