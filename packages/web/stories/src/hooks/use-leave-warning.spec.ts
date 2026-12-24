import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { asksBeforeLeaving } from '../../test/fixtures/render';
import { useLeaveWarning } from './use-leave-warning';

describe('useLeaveWarning', () => {
  it('STW-52 asks for confirmation only while there is something unsaved', () => {
    const hook = renderHook(
      ({ unsaved }) => {
        useLeaveWarning(unsaved);
      },
      { initialProps: { unsaved: false } },
    );
    expect(asksBeforeLeaving()).toBe(false);
    hook.rerender({ unsaved: true });
    expect(asksBeforeLeaving()).toBe(true);
    hook.rerender({ unsaved: false });
    expect(asksBeforeLeaving()).toBe(false);
    hook.rerender({ unsaved: true });
    hook.unmount();
    expect(asksBeforeLeaving()).toBe(false);
  });
});
