// Specification: the attempt Activity runs the attempt under its Workflow execution (SP-50), and its
// heartbeats bring the Workflow's cancellation to the turn (SP-64).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createAttemptActivities } from './attempt.activities.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

it('SP-50 SP-64 an attempt runs under its execution, heartbeats every five seconds, and is told of a cancellation', async () => {
  const env = new MockActivityEnvironment();
  let beats = 0;
  env.on('heartbeat', () => {
    beats += 1;
  });
  const end = { state: 'failed' } as const;
  const activities = createAttemptActivities({
    write: ({ attemptId, executionRef, signal }) => {
      const { workflowExecution } = env.context.info;
      assert.equal(attemptId, 'a1');
      assert.equal(
        executionRef,
        `${String(workflowExecution?.workflowId)}/${String(workflowExecution?.runId)}`,
      );
      vi.advanceTimersByTime(10_000);
      assert.equal(signal.aborted, false);
      env.cancel();
      assert.equal(signal.aborted, true);
      return Promise.resolve(end);
    },
  });

  const run = (input: { attemptId: string }) => activities.attemptRun(input);
  assert.equal(await env.run(run, { attemptId: 'a1' }), end);
  assert.equal(beats, 2);
  assert.equal(vi.getTimerCount(), 0, 'the heartbeat ends with the run');
});

it.todo(
  'SP-258 SP-259 each step has a longest time and a number of tries, within what the Worker allows',
);
