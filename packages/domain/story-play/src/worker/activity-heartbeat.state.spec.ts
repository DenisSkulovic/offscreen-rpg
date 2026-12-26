// Specification: the sign of life of one Activity run lasts as long as its work, also when the work
// fails (SP-110, SP-260).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { MockActivityEnvironment } from '@temporalio/testing';
import { ActivityHeartbeat } from './activity-heartbeat.state.js';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

it('SP-260 failed work is beaten for until it fails, and its error is passed on', async () => {
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 6_000 });
  let beats = 0;
  env.on('heartbeat', () => {
    beats += 1;
  });
  const failing = () => {
    vi.advanceTimersByTime(3_000);
    return Promise.reject(new Error('the work failed'));
  };

  await assert.rejects(
    env.run(() => new ActivityHeartbeat(env.context).keepDuring(failing)),
    /the work failed/,
  );

  assert.equal(beats, 3);
  assert.equal(vi.getTimerCount(), 0);
});
