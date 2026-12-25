import { expect, test, vi } from 'vitest';

import { CallDeadline } from './call-deadline.state.js';

function setup({ caller }: { readonly caller?: AbortSignal } = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return { deadline: new CallDeadline(caller) };
}

test.each([
  { given: 'without a caller signal', caller: undefined },
  { given: 'with a caller signal', caller: new AbortController().signal },
])(
  'OBJ-23 the signal $given aborts when 30 s have passed and not before',
  ({ caller }) => {
    const { deadline } = setup(caller && { caller });
    vi.advanceTimersByTime(29_999);
    expect(deadline.signal.aborted).toBe(false);

    vi.advanceTimersByTime(1);

    expect(deadline.signal.aborted).toBe(true);
  },
);

test('OBJ-23 a cleared deadline never aborts', () => {
  const { deadline } = setup();

  deadline.clear();
  vi.advanceTimersByTime(60_000);

  expect(deadline.signal.aborted).toBe(false);
});

test('OBJ-22 the caller signal aborts the call at once, with its reason', () => {
  const controller = new AbortController();
  const { deadline } = setup({ caller: controller.signal });
  expect(deadline.signal.aborted).toBe(false);
  const reason = new Error('caller');

  controller.abort(reason);

  expect(deadline.signal.aborted).toBe(true);
  expect(deadline.signal.reason).toBe(reason);
  deadline.clear();
});
