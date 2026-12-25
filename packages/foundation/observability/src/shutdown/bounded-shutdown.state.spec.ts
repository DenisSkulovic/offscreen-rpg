import { expect, test, vi } from 'vitest';

import { BoundedShutdown } from './bounded-shutdown.state.js';

// Shutdown against an endpoint that never answers is in test/integration/shutdown.integration.ts.

/** One stop, under a faked bound. */
function setup(stop: () => Promise<unknown>) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return { shutdown: new BoundedShutdown(stop) };
}

test.each([
  { outcome: 'finishes', stop: () => Promise.resolve(), finished: true },
  {
    outcome: 'fails',
    stop: () => Promise.reject(new Error('stop failed')),
    finished: false,
  },
])(
  'OBS-14 a stop that $outcome resolves $finished',
  async ({ stop, finished }) => {
    const { shutdown } = setup(stop);

    const answer = shutdown.finished();

    await expect(answer).resolves.toBe(finished);
  },
);

test('OBS-14 a stop that never finishes resolves false at the bound and not before', async () => {
  const { shutdown } = setup(() => new Promise(() => void 0));
  const settled: boolean[] = [];
  const recorded = shutdown.finished().then((value) => settled.push(value));
  vi.advanceTimersByTime(4999);
  await Promise.resolve();
  await Promise.resolve();
  expect(settled).toStrictEqual([]);

  vi.advanceTimersByTime(1);

  await recorded;
  expect(settled).toStrictEqual([false]);
});

test('OBS-14 OBS-28 a stop that throws at once resolves false and does not reject', async () => {
  const { shutdown } = setup(() => {
    throw new Error('stop failed');
  });

  const answer = shutdown.finished();

  await expect(answer).resolves.toBe(false);
});

test('OBS-14 the bound never keeps the process alive and is cleared once the stop settles', async () => {
  const { shutdown } = setup(() => Promise.resolve());
  const timer = setTimeout(() => void 0, 0);
  clearTimeout(timer);
  const unref = vi.spyOn(timer, 'unref');
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(() => timer);
  const clear = vi
    .spyOn(globalThis, 'clearTimeout')
    .mockImplementation(() => void 0);

  await shutdown.finished();
  await Promise.resolve();

  expect(unref.mock.calls).toStrictEqual([[]]);
  expect(clear.mock.calls).toStrictEqual([[timer]]);
});
