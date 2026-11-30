import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  OwnerFenceContext,
  WebOwnerInactive,
  assertClientCapture,
  useWebOwner,
} from './web-owner';
import { makeBoundOwner, playerTag } from '@/src/test/web-owner-fixture';

function setup() {
  const owner = makeBoundOwner();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <OwnerFenceContext.Provider value={owner.fence}>{children}</OwnerFenceContext.Provider>
  );
  const hook = renderHook(() => useWebOwner(), { wrapper });
  return { owner, hook };
}

describe('useWebOwner render capture', () => {
  it('returns the stable published capture across re-renders without allocating', () => {
    const { owner, hook } = setup();
    const first = hook.result.current.renderCapture;
    hook.rerender();
    hook.rerender();
    expect(hook.result.current.renderCapture).toBe(first);
    expect(hook.result.current.activeCapture).toBe(first);
    expect(owner.fence.isCurrent(first)).toBe(true);
  });

  it('a suspended or interrupted render does not throw and holds only an invalid capture', () => {
    const { owner, hook } = setup();
    const stale = hook.result.current.renderCapture;
    act(() => owner.fence.suspend());
    expect(hook.result.current.state).toBe('suspended');
    expect(hook.result.current.activeCapture).toBeNull();
    expect(hook.result.current.renderCapture).toBe(stale);
    // Query dispatch refusal and stale completion rejection use the exact capture.
    expect(() => assertClientCapture(owner.queryClient, stale)).toThrow(WebOwnerInactive);
    expect(owner.fence.isCurrent(stale)).toBe(false);
  });

  it('same-tag reactivation publishes a new capture; the old one cannot complete', () => {
    const { owner, hook } = setup();
    const old = hook.result.current.renderCapture;
    act(() => owner.fence.suspend());
    act(() => {
      expect(owner.fence.resumeSame(playerTag('a'))).toBe(true);
    });
    const fresh = hook.result.current.renderCapture;
    expect(fresh).not.toBe(old);
    expect(() => assertClientCapture(owner.queryClient, fresh)).not.toThrow();
    expect(() => assertClientCapture(owner.queryClient, old)).toThrow(WebOwnerInactive);
  });

  it('retirement keeps no active capture', () => {
    const { owner, hook } = setup();
    const old = hook.result.current.renderCapture;
    act(() => owner.fence.retire());
    expect(hook.result.current.state).toBe('retired');
    expect(hook.result.current.activeCapture).toBeNull();
    expect(hook.result.current.renderCapture).toBe(old);
    expect(owner.fence.isCurrent(old)).toBe(false);
  });
});
