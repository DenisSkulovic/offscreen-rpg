import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { BoundedShutdown } from './bounded-shutdown.state.js';

// Shutdown against an endpoint that never answers is in test/integration/shutdown.integration.ts.
test('OBS-14 a stop that never finishes resolves false at the bound; one that fails resolves false; one that finishes resolves true', async () => {
  assert.equal(
    await new BoundedShutdown(() => Promise.resolve()).finished(),
    true,
  );
  assert.equal(
    await new BoundedShutdown(() =>
      Promise.reject(new Error('stop failed')),
    ).finished(),
    false,
  );
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const settled: boolean[] = [];
  const stopping = new BoundedShutdown(
    () => new Promise(() => void 0),
  ).finished();
  const record = stopping.then(
    (value) => settled.push(value),
    (error: unknown) => {
      throw error;
    },
  );
  vi.advanceTimersByTime(4_999);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(settled, []);
  vi.advanceTimersByTime(1);
  await record;
  assert.deepEqual(settled, [false]);
});

test('OBS-14 OBS-28 a stop that throws at once resolves false and does not reject', async () => {
  const stopping = new BoundedShutdown(() => {
    throw new Error('stop failed');
  }).finished();
  assert.equal(await stopping, false);
});

test('OBS-14 the bound never keeps the process alive and is cleared once the stop settles', async () => {
  const timer = setTimeout(() => void 0, 0);
  clearTimeout(timer);
  const unref = vi.spyOn(timer, 'unref');
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(() => timer);
  const clear = vi
    .spyOn(globalThis, 'clearTimeout')
    .mockImplementation(() => void 0);
  await new BoundedShutdown(() => Promise.resolve()).finished();
  await Promise.resolve();
  assert.equal(unref.mock.calls.length, 1);
  assert.deepEqual(
    clear.mock.calls.map((call) => call[0]),
    [timer],
  );
});
