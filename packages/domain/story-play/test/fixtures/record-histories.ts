// Records `test/fixtures/histories/` again (SP-337): the real Workflows run on a Temporal test
// server with stand-in Activities, so no database, model or image provider is reached and the
// recordings hold no text of a story. The package's README says when and how to run it.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import type { ImageJobActivities } from '@offscreen/model-execution/worker';
import { Context } from '@temporalio/activity';
import { ApplicationFailure, Client } from '@temporalio/client';
import { historyToJSON } from '@temporalio/common/lib/proto-utils.js';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { bundleWorkflowCode, Worker } from '@temporalio/worker';
import type { AttemptActivities } from '../../src/worker/attempt.activities.js';
import type { RecoveryActivities } from '../../src/worker/recovery.activities.js';

const HISTORIES = join(import.meta.dirname, 'histories');
const TASK_QUEUE = 'recording';
/** Written where Temporal would write the recording process and its host. */
const IDENTITY = 'recorded';
const DEADLINE_MS = 20_000;

type Prepared = Awaited<ReturnType<AttemptActivities['attemptPrepare']>>;

/** A turn of a write and a submission, under limits neither of them reaches. */
function prepared(attemptId: string): Prepared {
  const tool = (name: string) => ({
    name,
    version: '1.0.0',
    kind: 'write' as const,
    digest: '0'.repeat(64),
    bytes: 1,
  });
  return {
    kind: 'turn',
    turn: {
      definition: {
        instructions: 'stand-in',
        tools: [tool('write_file'), tool('submit_passage')],
        terminal: { tool: 'submit_passage' },
        limits: { maxSteps: 8, maxToolCalls: 40 },
      },
      turn: {
        turnId: attemptId,
        userInput: 'stand-in',
        limits: {
          deadlineAt: Date.now() + 3_600_000,
          maxSteps: 8,
          maxToolAttempts: 40,
          maxCallsPerStep: 8,
          maxToolInputBytes: 1_000,
          maxToolResultBytes: 1_000,
          maxCumulativeToolResultBytes: 10_000,
          maxCumulativeInputTokens: 100_000,
          maxCumulativeOutputTokens: 20_000,
          finalOutputTokens: 1_000,
          finalTimeReserveMs: 30_000,
          submissionAttempts: 1,
          textReminders: 0,
        },
      },
    },
    scope: {
      own: { collectionId: 'stand-in', edition: 1 },
      references: [],
      skillVersionIds: [],
      nextPolicy: { steps: 8, toolCalls: 40, tokens: 20_000 },
      mode: 'scripted',
    },
    span: {
      traceId: '1'.repeat(32),
      spanId: '1'.repeat(16),
      parentSpanId: '1'.repeat(16),
      startedAtMs: 0,
    },
  };
}

/** A model answer that calls one tool. */
function calling(toolName: string, toolCallId: string) {
  const call = { toolCallId, toolName, input: {} };
  return {
    observation: {
      kind: 'proposals' as const,
      calls: [call],
      responseMessages: [
        {
          role: 'assistant' as const,
          content: [{ type: 'tool-call' as const, ...call }],
        },
      ],
      usage: { inputTokens: 1, outputTokens: 1 },
    },
    withdrawn: false,
  };
}

/** A point an Activity waits at until the recording lets it go on. */
function gate() {
  let reach = (): void => undefined;
  let release = (): void => undefined;
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    reached,
    release: () => {
      release();
    },
    wait: async () => {
      reach();
      await released;
    },
  };
}

const cutOff = gate();
const stopped = gate();
/** The poll that each illustration answers after its submission. */
const polls: Record<
  string,
  Awaited<ReturnType<ImageJobActivities['imageJobStatus']>>
> = {
  'illustration-job': { next: 'finish', end: { kind: 'completed' } },
  'illustration-cancel-job': { next: 'cancel' },
};

const activities: AttemptActivities & RecoveryActivities & ImageJobActivities =
  {
    attemptPrepare: ({ attemptId }) => Promise.resolve(prepared(attemptId)),
    async attemptModelStep({ attemptId, request }) {
      const first = request.stepId.endsWith(':s1');
      // The path of a try that fails and is tried again.
      if (
        attemptId === 'attempt' &&
        first &&
        Context.current().info.attempt === 1
      ) {
        throw new Error('stand-in failure');
      }
      if (attemptId === 'attempt-stopped') {
        await stopped.wait();
      }
      return first
        ? calling('write_file', 'c1')
        : calling('submit_passage', 'c2');
    },
    async attemptToolCall({ attemptId }) {
      if (attemptId === 'attempt-failed') {
        throw ApplicationFailure.nonRetryable('stand-in failure');
      }
      if (attemptId === 'attempt-open') {
        await cutOff.wait();
      }
      return {
        outcome: { kind: 'ok', output: 'stand-in' },
        filesRead: [],
        withdrawn: false,
      };
    },
    attemptFinish: () => Promise.resolve({ state: 'published', passage: 1 }),
    recoveryPass: () => Promise.resolve(),
    imageJobAuthorize: () => Promise.resolve({ next: 'submit' }),
    imageJobSubmit: () => Promise.resolve({ next: 'poll', pollMs: 10 }),
    imageJobStatus: ({ jobId }) =>
      Promise.resolve(polls[jobId] ?? { next: 'end' }),
    imageJobCancel: () =>
      Promise.resolve({ next: 'finish', end: { kind: 'timeout' } }),
    imageJobFinish: () => Promise.resolve(),
  };

/** A failure's stack holds paths of the recording machine, and replay reads none of it. */
const withoutStacks = (key: string, value: unknown) =>
  key === 'stackTrace' ? undefined : value;

async function record(env: TestWorkflowEnvironment) {
  const client = new Client({
    connection: env.connection,
    namespace: env.namespace ?? 'default',
    identity: IDENTITY,
  });
  const save = async (name: string) => {
    const history = await client.workflow.getHandle(name).fetchHistory();
    const json: unknown = JSON.parse(historyToJSON(history));
    await writeFile(
      join(HISTORIES, `${name}.json`),
      `${JSON.stringify(json, withoutStacks, 2)}\n`,
    );
  };
  const start = (type: string, name: string, args: unknown[]) =>
    client.workflow.start(type, {
      workflowId: name,
      taskQueue: TASK_QUEUE,
      args,
      workflowExecutionTimeout: DEADLINE_MS,
    });
  const attempt = (name: string) =>
    start('storyAttemptWorkflow', name, [{ attemptId: name }]);
  /** However it ends: a recording of a failed or cancelled execution is wanted too. */
  const ended = async (run: ReturnType<typeof start>) => {
    const handle = await run;
    await Promise.allSettled([handle.result()]);
  };
  const whole = async (name: string, run: ReturnType<typeof start>) => {
    await ended(run);
    await save(name);
  };

  await whole('attempt', attempt('attempt'));
  await whole('attempt-failed', attempt('attempt-failed'));
  await whole('recovery', start('storyRecoveryWorkflow', 'recovery', []));
  for (const name of ['illustration', 'illustration-cancel']) {
    await whole(
      name,
      start('storyIllustrationWorkflow', name, [{ jobId: `${name}-job` }]),
    );
  }

  // As a Worker that ends would leave it: a call asked for and not yet answered.
  const open = await attempt('attempt-open');
  await cutOff.reached;
  await save('attempt-open');
  cutOff.release();
  await ended(Promise.resolve(open));

  // Cancelled from outside while a model call runs: it ends once that call has (SP-261).
  const cancelled = await attempt('attempt-stopped');
  await stopped.reached;
  await cancelled.cancel();
  // The call is answered only once the Workflow has heard of the cancellation.
  const heard = async () =>
    (await cancelled.fetchHistory()).events?.some(
      (event) => event.activityTaskCancelRequestedEventAttributes,
    );
  while (!(await heard())) {
    await pause(50);
  }
  stopped.release();
  await whole('attempt-stopped', Promise.resolve(cancelled));
}

const cli = process.env.TEMPORAL_CLI;
assert.ok(cli, 'TEMPORAL_CLI names the pinned Temporal CLI');
// A test server of its own: no other Temporal server is ever reached.
const env = await TestWorkflowEnvironment.createLocal({
  server: {
    executable: { type: 'existing-path', path: cli },
    ip: '127.0.0.1',
    ui: false,
  },
});
try {
  const worker = await Worker.create({
    connection: env.nativeConnection,
    namespace: env.namespace ?? 'default',
    identity: IDENTITY,
    taskQueue: TASK_QUEUE,
    workflowBundle: await bundleWorkflowCode({
      workflowsPath: join(
        import.meta.dirname,
        '../../src/worker/story-play.workflow.ts',
      ),
    }),
    activities,
  });
  await worker.runUntil(record(env));
} finally {
  await env.teardown();
}
