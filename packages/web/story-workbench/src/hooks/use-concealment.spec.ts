import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useConcealment } from './use-concealment';

describe('useConcealment', () => {
  it('SWB-2 conceals one identity only', () => {
    const { result, rerender } = renderHook(
      ({ identity }) => useConcealment(identity),
      { initialProps: { identity: 'one' } },
    );
    act(() => {
      result.current.conceal();
    });
    expect(result.current.concealed).toBe(true);
    rerender({ identity: 'two' });
    expect(result.current.concealed).toBe(false);
  });
});
