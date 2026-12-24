import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { CallDeadline } from './call-deadline.state.js';

const fakeTimers = () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
};

test('OBJ-23 the signal aborts when 30 s have passed, with and without a caller signal', () => {
  fakeTimers();
  const alone = new CallDeadline(undefined);
  const joined = new CallDeadline(new AbortController().signal);
  vi.advanceTimersByTime(29_999);
  assert.equal(alone.signal.aborted, false);
  assert.equal(joined.signal.aborted, false);
  vi.advanceTimersByTime(1);
  assert.equal(alone.signal.aborted, true);
  assert.equal(joined.signal.aborted, true);
});

test('OBJ-23 a cleared deadline never aborts', () => {
  fakeTimers();
  const deadline = new CallDeadline(undefined);
  deadline.clear();
  vi.advanceTimersByTime(60_000);
  assert.equal(deadline.signal.aborted, false);
});

test('OBJ-22 the caller signal aborts the call at once, with its reason', () => {
  fakeTimers();
  const controller = new AbortController();
  const deadline = new CallDeadline(controller.signal);
  assert.equal(deadline.signal.aborted, false);
  const reason = new Error('caller');
  controller.abort(reason);
  assert.equal(deadline.signal.aborted, true);
  assert.equal(deadline.signal.reason, reason);
  deadline.clear();
});
