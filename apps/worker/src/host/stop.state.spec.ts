import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { settled } from '../../test/fixtures/turns.js';
import { StopState } from './stop.state.js';

test('WRK-19: a shutdown is asked for once', () => {
  const stop = new StopState(1_000);
  assert.equal(stop.requested, false);
  assert.equal(stop.request(), true);
  assert.equal(stop.requested, true);
  assert.equal(stop.request(), false);
  stop.finish();
});

test('WRK-21 WRK-24: a stop expires at its bound, counted from the first request', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const stop = new StopState(1_000);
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
  const stop = new StopState(1_000);
  stop.request();
  stop.finish();
  vi.advanceTimersByTime(10_000);
  assert.equal(stop.timedOut, false);
  assert.equal(await settled(stop.expired), false);
});

test('WRK-40: a finished stop reports the time since its first request, or none without one', () => {
  let now = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  assert.equal(new StopState(1_000).finish(), undefined);
  const stop = new StopState(1_000);
  stop.request();
  now += 30;
  stop.request();
  now += 20;
  assert.equal(stop.finish(), 50);
});
