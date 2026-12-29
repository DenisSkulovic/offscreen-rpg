import { describe, expect, it, vi } from 'vitest';
import {
  id,
  RECORD_KEY,
  startRecord,
  storedRecord,
  OTHER_ACCOUNT_TAG,
  ACCOUNT_TAG,
} from '../test/fixtures/api';
import {
  clearStartRecord,
  parseStoredStart,
  readRawStart,
  recordToSend,
  storedStart,
  subscribeToStartRecord,
} from './start-record';

const request = { mode: 'live' as const, maximum: '1', prompt: 'Fish' };

describe('the tab’s record of a start', () => {
  it('STW-17 STW-19 writes the key and the selection under this session before it is sent', () => {
    const changed = vi.fn();
    const unsubscribe = subscribeToStartRecord(changed);
    const record = recordToSend(ACCOUNT_TAG, request);
    unsubscribe();
    expect(record).toEqual({ ...request, clientKey: record?.clientKey });
    expect(record?.clientKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(String(storedRecord()))).toEqual(record);
    expect(storedStart(ACCOUNT_TAG)).toEqual(record);
    expect(storedStart(OTHER_ACCOUNT_TAG)).toBe('absent');
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('STW-16 a record sent again is sent as it is and written no second time', () => {
    const record = startRecord(id(9));
    expect(recordToSend(ACCOUNT_TAG, record)).toBe(record);
    expect(storedRecord()).toBeNull();
  });

  it('STW-17 answers nothing to send when the record cannot be written', () => {
    const spy = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    expect(recordToSend(ACCOUNT_TAG, request)).toBeNull();
    spy.mockRestore();
  });

  it('STW-18 calls a record it cannot read unreadable, not absent', () => {
    expect(parseStoredStart(null)).toBe('absent');
    for (const raw of ['{"nonsense":true}', 'not json', undefined]) {
      expect(parseStoredStart(raw)).toBe('unreadable');
    }
    const spy = vi
      .spyOn(window.sessionStorage, 'getItem')
      .mockImplementation(() => {
        throw new Error('denied');
      });
    expect(readRawStart(ACCOUNT_TAG)).toBeUndefined();
    expect(storedStart(ACCOUNT_TAG)).toBe('unreadable');
    spy.mockRestore();
  });

  it('STW-19 removes only the record of the start that resolved', () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9))),
    );
    clearStartRecord(ACCOUNT_TAG, id(8));
    expect(storedRecord()).not.toBeNull();
    clearStartRecord(ACCOUNT_TAG, id(9));
    expect(storedRecord()).toBeNull();
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    clearStartRecord(ACCOUNT_TAG, id(9));
    expect(storedRecord()).toBe('{"nonsense":true}');
  });
});
