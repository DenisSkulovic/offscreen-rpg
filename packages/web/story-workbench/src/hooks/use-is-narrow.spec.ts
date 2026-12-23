import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setWidth } from '../../test/fixtures/viewport';
import { useIsNarrow } from './use-is-narrow';

afterEach(() => {
  setWidth(1024);
});

describe('useIsNarrow', () => {
  it('SWB-18 is narrow from the first render on a narrow screen', () => {
    setWidth(500);
    expect(renderHook(() => useIsNarrow()).result.current).toBe(true);
  });

  it('SWB-18 is narrow below 1024 px and follows the window', () => {
    // Starts wide: happy-dom reports a change only from a state of "does not match".
    const { result } = renderHook(() => useIsNarrow());
    expect(result.current).toBe(false);
    act(() => {
      setWidth(1023);
    });
    expect(result.current).toBe(true);
    act(() => {
      setWidth(1024);
    });
    expect(result.current).toBe(false);
  });
});
