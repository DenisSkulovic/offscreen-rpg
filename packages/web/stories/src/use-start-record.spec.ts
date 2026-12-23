import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { id, OWNER_TAG, RECORD_KEY, startRecord } from '../test/fixtures/api';
import { clearStartRecord, recordToSend } from './start-record';
import { useStartRecord, useStoredStart } from './use-start-record';

describe('useStartRecord', () => {
  it('STW-19 follows this session’s record as it is written and cleared', () => {
    const hook = renderHook(() => useStartRecord(OWNER_TAG));
    expect(hook.result.current).toBeNull();
    let key = '';
    act(() => {
      const request = { mode: 'live' as const, maximum: '1', prompt: 'Fish' };
      key = recordToSend(OWNER_TAG, request)?.clientKey ?? '';
    });
    expect(hook.result.current?.clientKey).toBe(key);
    act(() => {
      clearStartRecord(OWNER_TAG, key);
    });
    expect(hook.result.current).toBeNull();
    hook.unmount();
  });

  it('STW-19 does not show the record of another session incarnation', () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9))),
    );
    const hook = renderHook(() => useStartRecord('another-owner'));
    expect(hook.result.current).toBeNull();
  });

  it('STW-18 hands an unreadable record to nobody, and says it is unreadable', () => {
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    const hook = renderHook(() => ({
      stored: useStoredStart(OWNER_TAG),
      record: useStartRecord(OWNER_TAG),
    }));
    expect(hook.result.current).toEqual({
      stored: 'unreadable',
      record: null,
    });
  });
});
