// The shutdown bound without sitting it out: the sockets are real, the time that passes is not.
import { expect, onTestFinished, vi } from 'vitest';

const BOUND_MS = 5000;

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
  expect(resolved, 'the collector holds the shutdown up').toBe(false);
  await vi.advanceTimersByTimeAsync(BOUND_MS);
  expect(resolved, 'the shutdown ended at its bound').toBe(true);
  await stopping;
}
