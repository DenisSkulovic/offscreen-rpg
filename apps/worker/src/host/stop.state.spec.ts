import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { settled } from '../../test/fixtures/turns.js';
import { StopState } from './stop.state.js';

function bounded(ms: number): StopState {
  const stop = new StopState();
  stop.limit(ms);
  return stop;
}

test('WRK-19: a shutdown is asked for once', () => {
  const stop = bounded(1_000);
  assert.equal(stop.requested, false);
  assert.equal(stop.request(), true);
  assert.equal(stop.requested, true);
  assert.equal(stop.request(), false);
  stop.finish();
});

test('WRK-21: a stop expires at its bound, counted from the first request', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const stop = bounded(1_000);
  stop.request();
  vi.advanceTimersByTime(600);
  stop.request();
  vi.advanceTimersByTime(399);
  assert.equal(stop.timedOut, false);
  assert.equal(await settled(stop.expired), false);
  vi.advanceTimersByTime(1);
  assert.equal(stop.timedOut, true);
  await assert.rejects(stop.expired, {
    message: 'The Worker did not stop in time',
  });
});

test('WRK-21: a finished stop no longer expires', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const stop = bounded(1_000);
  stop.request();
  stop.finish();
  vi.advanceTimersByTime(10_000);
  assert.equal(stop.timedOut, false);
  assert.equal(await settled(stop.expired), false);
});

test('WRK-40: a finished stop reports the time since its first request, or none without one', () => {
  let now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  assert.equal(bounded(1_000).finish(), undefined);
  const stop = bounded(1_000);
  stop.request();
  now += 30;
  stop.request();
  now += 20;
  assert.equal(stop.finish(), 50);
});

test('WRK-19 WRK-76: who waits for the stop is told once, at the request or at once after it', () => {
  const told: string[] = [];
  const early = new StopState();
  early.whenRequested(() => told.push('early'));
  assert.equal(told.length, 0);
  early.request();
  early.request();
  early.finish();
  const late = new StopState();
  late.request();
  late.whenRequested(() => told.push('late'));
  assert.deepEqual(told, ['early', 'late']);
});

test('WRK-76: a stop asked for before it has a bound does not expire', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const stop = new StopState();
  stop.request();
  vi.advanceTimersByTime(10_000_000);
  assert.equal(stop.timedOut, false);
  stop.finish();
});
