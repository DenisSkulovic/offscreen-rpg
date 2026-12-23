import { describe, expect, it, vi } from 'vitest';
import { breakStorage } from '../test/fixtures/storage';
import { OWNER, RECORD, STORY } from '../test/fixtures/story';
import {
  clearPointer,
  type CommandPointer,
  forgetOtherSessions,
  parseStored,
  pointerKey,
  readRaw,
  savePointer,
  subscribe,
} from './command-record';

const record: CommandPointer = {
  storyId: STORY,
  command: { kind: 'choose', passage: 1, option: 0, maximum: '12000' },
};

function watch() {
  const heard = vi.fn();
  return { heard, stop: subscribe(heard) };
}

describe('command record', () => {
  it('SPW-9 SPW-11 keeps a record under the session that wrote it, and tells every screen of the tab', () => {
    const { heard, stop } = watch();
    expect(pointerKey(OWNER, STORY)).toBe(RECORD);
    expect(savePointer(RECORD, record)).toBe(true);
    expect(parseStored(readRaw(RECORD))).toEqual(record);
    clearPointer(RECORD);
    expect(readRaw(RECORD)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    savePointer(RECORD, record);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('SPW-9 says so when the record cannot be written', () => {
    const { heard, stop } = watch();
    breakStorage('setItem');
    expect(savePointer(RECORD, record)).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it('SPW-12 keeps a record that cannot be removed', () => {
    savePointer(RECORD, record);
    breakStorage('removeItem');
    clearPointer(RECORD);
    expect(parseStored(readRaw(RECORD))).toEqual(record);
  });

  it('SPW-10 storage that cannot be read is not absence', () => {
    breakStorage('getItem');
    expect(readRaw(RECORD)).toBeUndefined();
    expect(parseStored(readRaw(RECORD))).toBe('unreadable');
    expect(parseStored(null)).toBe('absent');
  });

  it.each([
    ['text that is not JSON', '{not json'],
    [
      'a record holding more than the command (SPW-11)',
      JSON.stringify({ ...record, token: 'secret' }),
    ],
  ])('SPW-10 reads %s as unreadable', (_name, raw) => {
    expect(parseStored(raw)).toBe('unreadable');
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
});
