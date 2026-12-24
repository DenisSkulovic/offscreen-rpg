import { act } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScopedHook } from '../test/fixtures/render';
import { useModeOffer } from './use-mode-offer';

describe('useModeOffer', () => {
  it('STW-48 is live until the developer chooses the scripted run', () => {
    const { result } = renderScopedHook(() => useModeOffer('tag'));
    expect(result.current.mode).toBe('live');
    act(() => {
      result.current.setScripted(true);
    });
    expect(result.current.mode).toBe('scripted');
  });
});
