import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OWNER, passage, RECORD, STORY, view } from '../../test/fixtures/story';
import { useCommandRecord } from './use-command-record';

const recorded = {
  storyId: STORY,
  command: { kind: 'choose', passage: 1, option: 0, maximum: '1' },
};

describe('useCommandRecord', () => {
  it('SPW-10 keeps an unreadable record and says so', () => {
    window.sessionStorage.setItem(RECORD, 'not a record');
    const { result } = renderHook(() =>
      useCommandRecord(OWNER, STORY, {
        kind: 'story',
        view: view(passage(2, 'Later.')),
      }),
    );
    expect(result.current).toBe('unreadable');
    expect(window.sessionStorage.getItem(RECORD)).toBe('not a record');
  });

  it('SPW-12 clears a record only once the view shows it resolved', async () => {
    window.sessionStorage.setItem(RECORD, JSON.stringify(recorded));
    const { result, rerender } = renderHook(
      (number: number) =>
        useCommandRecord(OWNER, STORY, {
          kind: 'story',
          view: view(passage(number, 'x')),
        }),
      { initialProps: 1 },
    );
    expect(result.current).toEqual(recorded);
    rerender(2);
    await waitFor(() => {
      expect(result.current).toBe('absent');
    });
    expect(window.sessionStorage.getItem(RECORD)).toBeNull();
  });

  it('SPW-11 forgets the records of other sessions', () => {
    window.sessionStorage.setItem('offscreen.command.old.story', 'x');
    renderHook(() => useCommandRecord(OWNER, STORY, undefined));
    expect(
      window.sessionStorage.getItem('offscreen.command.old.story'),
    ).toBeNull();
  });
});
