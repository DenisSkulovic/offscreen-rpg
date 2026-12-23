import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoundedShutdown } from './bounded-shutdown.state.js';

// Shutdown against an endpoint that never answers is in test/integration/shutdown.integration.mjs.
test('OBS-14 a stop that never finishes resolves false at the bound; one that fails resolves false; one that finishes resolves true', async (t) => {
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
  t.mock.timers.enable({ apis: ['setTimeout'] });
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
  t.mock.timers.tick(4_999);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(settled, []);
  t.mock.timers.tick(1);
  await record;
  assert.deepEqual(settled, [false]);
});

test('OBS-14 OBS-28 a stop that throws at once resolves false and does not reject', async () => {
  const stopping = new BoundedShutdown(() => {
    throw new Error('stop failed');
  }).finished();
  assert.equal(await stopping, false);
});

test('OBS-14 the bound never keeps the process alive and is cleared once the stop settles', async (t) => {
  const unref = t.mock.fn();
  const timer = { unref };
  t.mock.method(globalThis, 'setTimeout', () => timer);
  const clear = t.mock.method(globalThis, 'clearTimeout', () => void 0);
  await new BoundedShutdown(() => Promise.resolve()).finished();
  await Promise.resolve();
  assert.equal(unref.mock.callCount(), 1);
  assert.deepEqual(
    clear.mock.calls.map((call) => call.arguments[0]),
    [timer],
  );
});
