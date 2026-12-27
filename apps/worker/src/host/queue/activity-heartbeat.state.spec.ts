// Specification: the heartbeats of one Activity attempt last as long as its work, also when the work
// fails (WRK-87), and there are none where no limit is set (WRK-88).
import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { activityContext } from '../../../test/fixtures/activity.js';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';

/** The heartbeats of an attempt under this limit, counted on timers that the case moves by hand. */
function counted(heartbeatTimeoutMs: number) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const heartbeat = vi.fn<() => void>();
  const attempt = new ActivityHeartbeat(
    activityContext({ heartbeatTimeoutMs, heartbeat }),
  );
  return { heartbeat, attempt };
}

test.each([
  { limitMs: 30_000, expected: 6 },
  { limitMs: 2_400, expected: 75 },
])(
  'WRK-87: under a limit of $limitMs ms there are $expected heartbeats in 30 s, and none after the work',
  async ({ limitMs, expected }) => {
    const { heartbeat, attempt } = counted(limitMs);
    const answer = await attempt.keepDuring(() => {
      vi.advanceTimersByTime(30_000);
      return Promise.resolve('done');
    });
    assert.equal(answer, 'done');
    assert.equal(heartbeat.mock.calls.length, expected);
    assert.equal(vi.getTimerCount(), 0);
  },
);

test('WRK-87: failed work gets heartbeats until it fails, and its error is passed on', async () => {
  const { heartbeat, attempt } = counted(6_000);
  const thrown = new Error('the work failed');
  await assert.rejects(
    attempt.keepDuring(() => {
      vi.advanceTimersByTime(3_000);
      return Promise.reject(thrown);
    }),
    (error) => error === thrown,
  );
  assert.equal(heartbeat.mock.calls.length, 3);
  assert.equal(vi.getTimerCount(), 0);
});

test('WRK-88: without a heartbeat limit there is no heartbeat', async () => {
  const { heartbeat, attempt } = counted(0);
  // Counted and not run: a heartbeat every 0 ms would never let the clock move on.
  let timers: number | undefined;
  await attempt.keepDuring(() => {
    timers = vi.getTimerCount();
    return Promise.resolve();
  });
  assert.equal(timers, 0);
  assert.equal(heartbeat.mock.calls.length, 0);
});
