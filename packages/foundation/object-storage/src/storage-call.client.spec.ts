import { expect, test, vi } from 'vitest';

import { failure, thrownBy } from '../test/fixtures/failure.js';
import { measurements } from '../test/fixtures/measurements.js';
import { storageError } from '../test/fixtures/storage-error.js';
import { ObjectStorageError } from './object-storage.errors.js';
import { StorageCalls } from './storage-call.client.js';

/** Calls on a clock that stands still, and what they record. */
function setup() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const collect = measurements();
  return { calls: new StorageCalls(), collect };
}

/** A request that ends only when its signal aborts. */
async function untilAborted(signal: AbortSignal): Promise<never> {
  return await new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(new Error('the request ended'));
    });
  });
}

test('OBJ-45 OBJ-46 OBJ-47 a call that returned records its seconds, by operation and outcome alone', async () => {
  const { calls, collect } = setup();

  const answer = await calls.run('get', undefined, async () => {
    vi.advanceTimersByTime(250);
    return await Promise.resolve('bytes');
  });

  expect(answer).toBe('bytes');
  await expect(collect()).resolves.toStrictEqual([
    {
      name: 'offscreen.object_storage.operation.duration',
      unit: 's',
      attributes: {
        'offscreen.object_storage.operation': 'get',
        'offscreen.object_storage.outcome': 'completed',
      },
      count: 1,
      sum: 0.25,
      boundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
    },
  ]);
});

test.each([
  { thrown: new ObjectStorageError('missing'), outcome: 'missing' },
  { thrown: new ObjectStorageError('too-large'), outcome: 'too-large' },
  { thrown: failure('InternalError', 500), outcome: 'unavailable' },
])(
  'OBJ-18 OBJ-47 a call that fails as $outcome counts as $outcome',
  async ({ thrown, outcome }) => {
    const { calls, collect } = setup();

    const error = await thrownBy(
      calls.run('get', undefined, () => Promise.reject(thrown)),
    );

    expect(error).toMatchObject(storageError(outcome));
    await expect(collect()).resolves.toMatchObject([
      { attributes: { 'offscreen.object_storage.outcome': outcome }, count: 1 },
    ]);
  },
);

test('OBJ-22 OBJ-47 a call its caller aborts is unavailable to the caller and counts as cancelled', async () => {
  const { calls, collect } = setup();
  const controller = new AbortController();
  const call = thrownBy(calls.run('get', controller.signal, untilAborted));

  controller.abort();

  await expect(call).resolves.toMatchObject(storageError('unavailable'));
  await expect(collect()).resolves.toMatchObject([
    { attributes: { 'offscreen.object_storage.outcome': 'cancelled' } },
  ]);
});

test('OBJ-23 OBJ-47 a call its deadline ends is unavailable and counts as unavailable after 30 s', async () => {
  const { calls, collect } = setup();
  const call = thrownBy(calls.run('put', undefined, untilAborted));

  vi.advanceTimersByTime(30_000);

  await expect(call).resolves.toMatchObject(storageError('unavailable'));
  await expect(collect()).resolves.toMatchObject([
    {
      attributes: { 'offscreen.object_storage.outcome': 'unavailable' },
      sum: 30,
    },
  ]);
});

test('OBJ-21 OBJ-45 a call aborted beforehand sends and records nothing', async () => {
  const { calls, collect } = setup();
  const request = vi.fn<() => Promise<void>>();

  const error = await thrownBy(
    calls.run('delete', AbortSignal.abort(), request),
  );

  expect(error).toMatchObject(storageError('unavailable'));
  expect(request).not.toHaveBeenCalled();
  await expect(collect()).resolves.toStrictEqual([]);
});

test('OBJ-23 the deadline of a finished call never aborts it', async () => {
  const { calls } = setup();
  const signals: AbortSignal[] = [];
  await calls.run('get', undefined, async (signal) => {
    signals.push(signal);
    await Promise.resolve();
  });

  vi.advanceTimersByTime(60_000);

  expect(signals.map((signal) => signal.aborted)).toStrictEqual([false]);
});
