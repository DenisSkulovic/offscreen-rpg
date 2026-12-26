// Specification: the attempt Activity runs the attempt under its Workflow execution (SP-50), its
// heartbeats bring the Workflow's cancellation to the turn (SP-64), and they come often enough for
// the limit after which a step counts as lost (SP-260).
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

it('SP-50 SP-64 an attempt runs under its execution, heartbeats, and is told of a cancellation', async () => {
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 });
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

it.each([
  { heartbeatTimeoutMs: 30_000, expected: 6 },
  { heartbeatTimeoutMs: 2_400, expected: 75 },
])(
  'SP-260 under a limit of $heartbeatTimeoutMs ms an attempt gives $expected signs of life in 30 s',
  async ({ heartbeatTimeoutMs, expected }) => {
    const env = new MockActivityEnvironment({ heartbeatTimeoutMs });
    let beats = 0;
    env.on('heartbeat', () => {
      beats += 1;
    });
    const activities = createAttemptActivities({
      write: () => {
        vi.advanceTimersByTime(30_000);
        return Promise.resolve({ state: 'failed' } as const);
      },
    });

    await env.run(() => activities.attemptRun({ attemptId: 'a1' }));

    assert.equal(beats, expected);
  },
);

// Temporal reports 0 for an Activity whose Workflow set no limit.
it('SP-260 without a limit an attempt gives no sign of life', async () => {
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 0 });
  // Counted and not run: a beat every 0 ms would never let the clock move on.
  let timers: number | undefined;
  const activities = createAttemptActivities({
    write: () => {
      timers = vi.getTimerCount();
      return Promise.resolve({ state: 'failed' } as const);
    },
  });

  await env.run(() => activities.attemptRun({ attemptId: 'a1' }));

  assert.equal(timers, 0);
});
