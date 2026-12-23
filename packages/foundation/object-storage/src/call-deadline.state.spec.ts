import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { CallDeadline } from './call-deadline.state.js';

const fakeTimers = (t: TestContext) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
};

test('OBJ-23 the signal aborts when 30 s have passed, with and without a caller signal', (t) => {
  fakeTimers(t);
  const alone = new CallDeadline(undefined);
  const joined = new CallDeadline(new AbortController().signal);
  t.mock.timers.tick(29_999);
  assert.equal(alone.signal.aborted, false);
  assert.equal(joined.signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(alone.signal.aborted, true);
  assert.equal(joined.signal.aborted, true);
});

test('OBJ-23 a cleared deadline never aborts', (t) => {
  fakeTimers(t);
  const deadline = new CallDeadline(undefined);
  deadline.clear();
  t.mock.timers.tick(60_000);
  assert.equal(deadline.signal.aborted, false);
});

test('OBJ-22 the caller signal aborts the call at once, with its reason', (t) => {
  fakeTimers(t);
  const controller = new AbortController();
  const deadline = new CallDeadline(controller.signal);
  assert.equal(deadline.signal.aborted, false);
  const reason = new Error('caller');
  controller.abort(reason);
  assert.equal(deadline.signal.aborted, true);
  assert.equal(deadline.signal.reason, reason);
  deadline.clear();
});
