import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useLeaveWarning } from './use-leave-warning';

const asksBeforeLeaving = () => {
  const leave = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leave);
  return leave.defaultPrevented;
};

describe('useLeaveWarning', () => {
  it('ADW-23 asks for confirmation only while a change is in doubt', () => {
    const hook = renderHook(
      ({ locked }) => {
        useLeaveWarning(locked);
      },
      { initialProps: { locked: false } },
    );
    expect(asksBeforeLeaving()).toBe(false);
    hook.rerender({ locked: true });
    expect(asksBeforeLeaving()).toBe(true);
    hook.rerender({ locked: false });
    expect(asksBeforeLeaving()).toBe(false);
    hook.rerender({ locked: true });
    hook.unmount();
    expect(asksBeforeLeaving()).toBe(false);
  });
});
