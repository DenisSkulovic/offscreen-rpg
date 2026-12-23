import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('WRK-21 WRK-24: a stop expires at its bound, counted from the first request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stop = new StopState(1_000);
  stop.request();
  t.mock.timers.tick(600);
  stop.request();
  t.mock.timers.tick(399);
  assert.equal(stop.timedOut, false);
  assert.equal(await settled(stop.expired), false);
  t.mock.timers.tick(1);
  assert.equal(stop.timedOut, true);
  await assert.rejects(stop.expired, {
    message: 'The Worker did not stop in time',
  });
});

test('WRK-21: a finished stop no longer expires', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stop = new StopState(1_000);
  stop.request();
  stop.finish();
  t.mock.timers.tick(10_000);
  assert.equal(stop.timedOut, false);
  assert.equal(await settled(stop.expired), false);
});

test('WRK-40: a finished stop reports the time since its first request, or none without one', (t) => {
  let now = 100;
  t.mock.method(performance, 'now', () => now);
  assert.equal(new StopState(1_000).finish(), undefined);
  const stop = new StopState(1_000);
  stop.request();
  now += 30;
  stop.request();
  now += 20;
  assert.equal(stop.finish(), 50);
});
