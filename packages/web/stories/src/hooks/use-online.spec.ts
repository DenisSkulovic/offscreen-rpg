import { onlineManager } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useOnline } from './use-online';

describe('useOnline', () => {
  it('STW-89 follows the connection as it is lost and comes back', () => {
    const { result } = renderHook(() => useOnline());
    expect(result.current).toBe(true);
    try {
      act(() => {
        onlineManager.setOnline(false);
      });
      expect(result.current).toBe(false);
    } finally {
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    expect(result.current).toBe(true);
  });
});
