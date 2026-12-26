import { describe, expect, it, vi } from 'vitest';
import { breakStorage } from '../test/fixtures/storage';
import { OWNER, RECORD, STORY } from '../test/fixtures/story';
import {
  clearCommandRecord,
  type CommandRecord,
  forgetOtherSessions,
  parseCommandRecord,
  commandRecordKey,
  commandStatus,
  readRawCommandRecord,
  saveCommandRecord,
  subscribeCommandRecord,
} from './command-record';

const record: CommandRecord = {
  storyId: STORY,
  command: { kind: 'choose', passage: 1, option: 0, maximum: '12000' },
};

function watch() {
  const heard = vi.fn();
  return { heard, stop: subscribeCommandRecord(heard) };
}

describe('command record', () => {
  it('SPW-9 SPW-11 keeps a record under the session that wrote it, and tells every screen of the tab', () => {
    const { heard, stop } = watch();
    expect(commandRecordKey(OWNER, STORY)).toBe(RECORD);
    expect(saveCommandRecord(RECORD, record)).toBe(true);
    expect(parseCommandRecord(readRawCommandRecord(RECORD))).toEqual(record);
    clearCommandRecord(RECORD);
    expect(readRawCommandRecord(RECORD)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    saveCommandRecord(RECORD, record);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('SPW-9 says so when the record cannot be written', () => {
    const { heard, stop } = watch();
    breakStorage('setItem');
    expect(saveCommandRecord(RECORD, record)).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it('SPW-58 keeps a record that cannot be removed', () => {
    saveCommandRecord(RECORD, record);
    breakStorage('removeItem');
    clearCommandRecord(RECORD);
    expect(parseCommandRecord(readRawCommandRecord(RECORD))).toEqual(record);
  });

  it('SPW-10 storage that cannot be read is not absence', () => {
    breakStorage('getItem');
    expect(readRawCommandRecord(RECORD)).toBeUndefined();
    expect(parseCommandRecord(readRawCommandRecord(RECORD))).toBe('unreadable');
    expect(parseCommandRecord(null)).toBe('absent');
  });

  it.each([
    ['text that is not JSON', '{not json'],
    [
      'a record holding more than the command (SPW-11)',
      JSON.stringify({ ...record, token: 'secret' }),
    ],
  ])('SPW-10 reads %s as unreadable', (_name, raw) => {
    expect(parseCommandRecord(raw)).toBe('unreadable');
  });

  it('SPW-11 forgets the records of other sessions, and nothing else', () => {
    window.sessionStorage.setItem('offscreen.command.old.story', 'x');
    window.sessionStorage.setItem(RECORD, 'mine');
    window.sessionStorage.setItem('unrelated', 'kept');
    forgetOtherSessions(OWNER);
    expect(
      window.sessionStorage.getItem('offscreen.command.old.story'),
    ).toBeNull();
    expect(window.sessionStorage.getItem(RECORD)).toBe('mine');
    expect(window.sessionStorage.getItem('unrelated')).toBe('kept');
  });

  it('SPW-10 leaves storage it cannot walk as it is', () => {
    window.sessionStorage.setItem('offscreen.command.old.story', 'x');
    breakStorage('removeItem');
    expect(() => {
      forgetOtherSessions(OWNER);
    }).not.toThrow();
  });

  it.each([
    ['nothing recorded', 'absent', {}, 'idle'],
    ['a command being sent', record, { isSending: true }, 'sending'],
    [
      'one accepted, the story not yet read',
      'absent',
      { isSending: true },
      'sending',
    ],
    [
      'a record being sent again',
      record,
      { isSending: true, isResending: true },
      'resending',
    ],
    ['a record without an outcome', record, {}, 'unconfirmed'],
    ['a record being checked', record, { isChecking: true }, 'checking'],
    ['a record that cannot be read', 'unreadable', {}, 'unreadable'],
  ] as const)(
    'SPW-6 SPW-10 with %s only the first leaves the paid controls free',
    (_name, stored, running, status) => {
      expect(
        commandStatus({
          stored,
          isSending: false,
          isChecking: false,
          ...running,
        }),
      ).toBe(status);
    },
  );
});
