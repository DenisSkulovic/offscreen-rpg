import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ScopeContext, usePageScope } from './use-page-scope';

function pageOf(ownerTag: string) {
  const fence = vi.fn();
  const scope = { ownerTag: 'a', fence };
  const { result, rerender } = renderHook(() => usePageScope(ownerTag), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(ScopeContext, { value: scope }, children),
  });
  rerender();
  return { belongs: result.current, fence };
}

describe('usePageScope', () => {
  it('AW-16 a page of the same session belongs, and the scope goes on', () => {
    const { belongs, fence } = pageOf('a');
    expect(belongs).toBe(true);
    expect(fence).not.toHaveBeenCalled();
  });

  it('AW-16 a page of another session does not belong, and ends the scope once', () => {
    const { belongs, fence } = pageOf('b');
    expect(belongs).toBe(false);
    expect(fence.mock.calls).toEqual([['changed']]);
  });

  it('AW-16 a page outside a scope is a defect', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => usePageScope('a'))).toThrow(
      'PageIdentity requires OwnerScope',
    );
  });
});
