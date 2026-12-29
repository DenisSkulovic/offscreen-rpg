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
});
