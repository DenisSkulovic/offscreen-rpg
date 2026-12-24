import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { passage, RECORD, STORY, view } from '../../test/fixtures/story';
import { useCommandRecord } from './use-command-record';

const recorded = {
  storyId: STORY,
  command: { kind: 'choose', passage: 1, option: 0, maximum: '1' },
};

describe('useCommandRecord', () => {
  it('SPW-10 keeps an unreadable record and says so', () => {
    window.sessionStorage.setItem(RECORD, 'not a record');
    const { result } = renderHook(() => useCommandRecord(RECORD, undefined));
    expect(result.current).toEqual({
      record: null,
      unreadable: true,
      kept: true,
    });
  });

  it('SPW-12 clears a record the view shows resolved', async () => {
    window.sessionStorage.setItem(RECORD, JSON.stringify(recorded));
    const { result } = renderHook(() =>
      useCommandRecord(RECORD, view(passage(2, 'Later.'))),
    );
    await waitFor(() => {
      expect(result.current.kept).toBe(false);
    });
    expect(window.sessionStorage.getItem(RECORD)).toBeNull();
  });
});
