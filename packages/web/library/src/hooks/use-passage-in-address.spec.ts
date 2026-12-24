import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ARCHIVE, STORY } from '../../test/fixtures/archive';
import { visit } from '../../test/fixtures/render';
import { usePassageInAddress } from './use-passage-in-address';

describe('the passage found, in the address', () => {
  it('LW-2 replaces the address once the passage is known, without a history entry', () => {
    visit('');
    const entries = window.history.length;
    const { rerender } = renderHook(
      ({ passage }: { passage?: number }) => {
        usePassageInAddress(STORY, passage);
      },
      { initialProps: {} },
    );
    expect(window.location.search).toBe('');
    rerender({ passage: 0 });
    expect(window.location.pathname).toBe(ARCHIVE);
    expect(window.location.search).toBe('?passage=0');
    expect(window.history.length).toBe(entries);
  });
});
