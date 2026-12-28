import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ScopeContext, usePageScope } from './use-page-scope';

function inScopeOfA(pageTag: string) {
  const fence = vi.fn();
  const { result } = renderHook(() => usePageScope(pageTag), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        ScopeContext,
        { value: { ownerTag: 'a', fence, signedOut: vi.fn() } },
        children,
      ),
  });
  return { belongs: result.current, fence };
}

describe('usePageScope', () => {
  it('AW-16 a page of the same session belongs to the scope and leaves it alone', () => {
    const { belongs, fence } = inScopeOfA('a');
    expect(belongs).toBe(true);
    expect(fence).not.toHaveBeenCalled();
  });

  it('AW-16 a page of another session does not belong, and ends the scope', () => {
    const { belongs, fence } = inScopeOfA('b');
    expect(belongs).toBe(false);
    expect(fence).toHaveBeenCalledWith('changed');
  });

  it('AW-37 a page outside a scope is a defect', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => usePageScope('a'))).toThrow(
      'PageIdentity requires OwnerScope',
    );
  });
});
