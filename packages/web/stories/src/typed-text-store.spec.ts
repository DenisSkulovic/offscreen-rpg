import { describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_TAG,
  OTHER_ACCOUNT_TAG,
  RECORD_KEY,
  TYPED_KEY,
} from '../test/fixtures/api';
import {
  describeKeptText,
  forgetTypedText,
  keepTypedText,
} from './typed-text-store';

const entry = { writer: ACCOUNT_TAG, premise: 'Only A wrote this.' };
const kept = () => window.sessionStorage.getItem(TYPED_KEY);

describe('the tab’s kept text', () => {
  it('STW-99 writes a moment after the last change, not at each one', () => {
    vi.useFakeTimers();
    const set = vi.spyOn(window.sessionStorage, 'setItem');

    keepTypedText({ ...entry, premise: 'Fis' });
    keepTypedText({ ...entry, premise: 'Fish' });
    expect(set).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);

    expect(set).toHaveBeenCalledTimes(1);
    expect(kept()).toContain('Fish');
    set.mockRestore();
    vi.useRealTimers();
  });

  it('STW-102 a sign-out on purpose removes it, a write still pending and the records of starts', () => {
    window.sessionStorage.setItem(TYPED_KEY, JSON.stringify(entry));
    window.sessionStorage.setItem(RECORD_KEY, '{}');
    window.sessionStorage.setItem('offscreen.other', 'stays');
    keepTypedText(entry);

    forgetTypedText();
    window.dispatchEvent(new Event('pagehide'));

    expect(kept()).toBeNull();
    expect(window.sessionStorage.getItem(RECORD_KEY)).toBeNull();
    expect(window.sessionStorage.getItem('offscreen.other')).toBe('stays');
  });

  it('STW-105 says that the text is kept, only to its account and only when it is, and never the text', () => {
    expect(describeKeptText(ACCOUNT_TAG)).toBeNull();
    keepTypedText(entry);

    const said = describeKeptText(ACCOUNT_TAG);

    expect(said).toBe('What you wrote is kept in this tab for your account.');
    expect(kept()).toContain(entry.premise);
    expect(describeKeptText(OTHER_ACCOUNT_TAG)).toBeNull();
  });
});
