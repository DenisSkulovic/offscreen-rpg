// Specification: the recovery Activity gives its sign of life often enough for the limit its
// Workflow sets, so a pass that runs is not taken as lost (SP-110).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createRecoveryActivities } from './recovery.activities.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

it.each([
  { heartbeatTimeoutMs: 30_000, expected: 6 },
  { heartbeatTimeoutMs: 2_400, expected: 75 },
])(
  'SP-110 under a limit of $heartbeatTimeoutMs ms a pass gives $expected signs of life in 30 s',
  async ({ heartbeatTimeoutMs, expected }) => {
    const env = new MockActivityEnvironment({ heartbeatTimeoutMs });
    let beats = 0;
    env.on('heartbeat', () => {
      beats += 1;
    });
    const activities = createRecoveryActivities({
      recover: () => {
        vi.advanceTimersByTime(30_000);
        return Promise.resolve();
      },
    });

    await env.run(() => activities.recoveryPass());

    assert.equal(beats, expected);
    assert.equal(vi.getTimerCount(), 0, 'the heartbeat ends with the pass');
  },
);

// Temporal reports 0 for an Activity whose Workflow set no limit.
it('SP-110 without a limit a pass gives no sign of life', async () => {
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 0 });
  // Counted and not run: a beat every 0 ms would never let the clock move on.
  let timers: number | undefined;
  const activities = createRecoveryActivities({
    recover: () => {
      timers = vi.getTimerCount();
      return Promise.resolve();
    },
  });

  await env.run(() => activities.recoveryPass());

  assert.equal(timers, 0);
});
