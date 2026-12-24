import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAttemptPick } from './use-attempt-pick';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

describe('useAttemptPick', () => {
  it('SWB-5 keeps the pick in the address, and drops it to follow the latest', () => {
    const { result, rerender } = renderHook(() => useAttemptPick());
    expect(result.current.attempt).toBeUndefined();
    result.current.pickAttempt('a-1');
    rerender();
    expect(result.current.attempt).toBe('a-1');
    result.current.pickAttempt(undefined);
    expect(window.location.search).toBe('');
  });
});
