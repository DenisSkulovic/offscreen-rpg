import { describe, expect, it } from 'vitest';
import { offersCheck, toAnnouncement } from './launch-status';

const writing = {
  state: 'being_started',
  storyId: 's',
  step: { state: 'writing', activity: 'drafting' },
} as const;

describe('what the status screen says', () => {
  it('STW-22 STW-30 announces the reported state, with the activity while it is written', () => {
    expect(toAnnouncement(writing, false)).toBe(
      'Your story is being written. The Storyteller is drafting.',
    );
    expect(toAnnouncement({ state: 'playable', storyId: 's' }, false)).toBe(
      'Your story is ready.',
    );
  });

  it('STW-25 STW-30 before any answer says only that it is checking', () => {
    expect(toAnnouncement(undefined, true)).toBe(
      'Checking whether your story started.',
    );
    expect(toAnnouncement(undefined, false)).toBe('');
  });

  it('STW-25 STW-30 offers a check until an answer settles the start, also while the first read is under way', () => {
    expect(offersCheck(undefined, true)).toBe(true);
    expect(offersCheck(undefined, false)).toBe(true);
    expect(offersCheck(writing, true)).toBe(true);
    expect(offersCheck({ state: 'not_found' }, false)).toBe(true);
    expect(offersCheck(writing, false)).toBe(false);
  });
});
