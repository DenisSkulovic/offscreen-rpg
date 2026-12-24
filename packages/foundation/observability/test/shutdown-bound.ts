// The shutdown bound without sitting it out: the sockets are real, the time that passes is not.
import assert from 'node:assert/strict';
import { onTestFinished, vi } from 'vitest';

const BOUND_MS = 5_000;

/** Shuts down, waits until the collector `has` the export, and lets the bound pass. */
export async function passTheBound(
  shutdown: () => Promise<void>,
  has: Promise<unknown>,
): Promise<void> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  let resolved = false;
  const stopping = shutdown().then(() => {
    resolved = true;
  });
  await has;
  assert.equal(resolved, false, 'the collector holds the shutdown up');
  await vi.advanceTimersByTimeAsync(BOUND_MS);
  assert.equal(resolved, true, 'the shutdown ended at its bound');
  await stopping;
}
