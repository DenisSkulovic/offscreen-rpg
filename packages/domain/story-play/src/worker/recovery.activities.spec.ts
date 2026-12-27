// Specification: the recovery Activity leaves the sign of life of a pass to its Worker (SP-260).
import assert from 'node:assert/strict';
import { it, onTestFinished, vi } from 'vitest';
import { MockActivityEnvironment } from '@temporalio/testing';
import { createRecoveryActivities } from './recovery.activities.js';

it('SP-260 a pass leaves the sign of life to its Worker', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const env = new MockActivityEnvironment({ heartbeatTimeoutMs: 30_000 });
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

  assert.equal(beats, 0);
});
