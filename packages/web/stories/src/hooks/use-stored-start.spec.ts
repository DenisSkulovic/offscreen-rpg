import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  id,
  RECORD_KEY,
  startRecord,
  OTHER_ACCOUNT_TAG,
  ACCOUNT_TAG,
} from '../../test/fixtures/api';
import { clearStartRecord, recordToSend } from '../start-record';
import { useStoredStart } from './use-stored-start';

describe('useStoredStart', () => {
  it('STW-19 follows this session’s record as it is written and cleared', () => {
    const hook = renderHook(() => useStoredStart(ACCOUNT_TAG));
    expect(hook.result.current).toBe('absent');
    let key = '';
    act(() => {
      const request = { mode: 'live' as const, maximum: '1', prompt: 'Fish' };
      key = recordToSend(ACCOUNT_TAG, request)?.clientKey ?? '';
    });
    expect(hook.result.current).toMatchObject({ clientKey: key });
    act(() => {
      clearStartRecord(ACCOUNT_TAG, key);
    });
    expect(hook.result.current).toBe('absent');
    hook.unmount();
  });

  it('STW-19 does not show the record of another session incarnation', () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9))),
    );
    const hook = renderHook(() => useStoredStart(OTHER_ACCOUNT_TAG));
    expect(hook.result.current).toBe('absent');
  });

  it('STW-18 says that a record it cannot read is unreadable', () => {
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    const hook = renderHook(() => useStoredStart(ACCOUNT_TAG));
    expect(hook.result.current).toBe('unreadable');
  });
});
