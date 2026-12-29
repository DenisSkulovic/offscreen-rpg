import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_TAG,
  OTHER_ACCOUNT_TAG,
  TYPED_KEY,
} from '../test/fixtures/api';
import { forgetUsedText, readTypedText } from './typed-text';

const entry = {
  writer: ACCOUNT_TAG,
  premise: 'Sent',
  drafts: {},
  references: [],
};
const keep = () => {
  window.sessionStorage.setItem(TYPED_KEY, JSON.stringify(entry));
};

describe('what was typed', () => {
  it('STW-100 STW-101 is read by its own account only', () => {
    keep();
    expect(readTypedText(ACCOUNT_TAG)?.premise).toBe('Sent');
    expect(readTypedText(OTHER_ACCOUNT_TAG)).toBeNull();
  });

  it('STW-102 is removed with the start of its Story Prompt, and a prompt changed since is kept', () => {
    keep();
    forgetUsedText('Another prompt');
    expect(readTypedText(ACCOUNT_TAG)?.premise).toBe('Sent');
    forgetUsedText('Sent');
    expect(window.sessionStorage.getItem(TYPED_KEY)).toBeNull();
  });

  /** As an earlier release wrote it: a profile without a field asked for now, and no list. */
  const older = {
    writer: ACCOUNT_TAG,
    premise: 'An hour of typing.',
    chosen: { profile: { name: 'Novelist' }, prompt: 'My voice.' },
    drafts: { x: { prompt: 'Other.' } },
  };
  const keepOlder = () => {
    window.sessionStorage.setItem(TYPED_KEY, JSON.stringify(older));
  };

  it('STW-103 shows the Story Prompt of an entry whose other parts cannot be read', () => {
    keepOlder();
    expect(readTypedText(ACCOUNT_TAG)).toEqual({
      premise: older.premise,
      chosen: undefined,
      drafts: {},
      references: [],
    });
  });

  it('STW-102 STW-103 keeps such an entry when another Story Prompt was accepted', () => {
    keepOlder();
    forgetUsedText('Another prompt');
    expect(window.sessionStorage.getItem(TYPED_KEY)).not.toBeNull();
  });
});
