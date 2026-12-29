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

  it.each([
    ['work_limit', 'reached its work limit. Retry the opening to go on.'],
    ['deadline', 'ran out of time. Retry the opening to go on.'],
    ['invalid_proposal', 'the story cannot use. Retry the opening.'],
    ['model_failure', 'The writing model failed. Retry the opening.'],
    ['cancelled', 'The writing was cancelled. Retry the opening.'],
    ['paused', 'Retry the opening after the pause is lifted.'],
  ] as const)(
    'STW-85 says that the opening failed with %s',
    (reason, words) => {
      const retry = { attemptId: 'a', maximum: '1' };
      const text = toAnnouncement(
        {
          state: 'failed',
          storyId: 's',
          step: { state: 'failed', reason, retry },
        },
        false,
      );
      expect(text).toMatch(/^The opening of your story failed\. /);
      expect(text).toContain(words);
    },
  );

  it('STW-98 STW-85 follows the setup of a start: its activity, its failure and that a ready one waits', () => {
    expect(toAnnouncement({ ...writing, state: 'being_set_up' }, false)).toBe(
      'Your story is being set up. The Storyteller is drafting.',
    );
    expect(
      toAnnouncement(
        {
          state: 'setup_failed',
          storyId: 's',
          step: {
            state: 'failed',
            reason: 'deadline',
            retry: { attemptId: 'a', maximum: '1' },
          },
        },
        false,
      ),
    ).toBe(
      'The setup of your story failed. The Storyteller ran out of time. Retry the setup to go on.',
    );
    expect(toAnnouncement({ state: 'set_up', storyId: 's' }, false)).toBe(
      'Your story is set up. It waits for you to ask for the first passage.',
    );
  });

  it('STW-20 STW-30 before any answer says only that it is checking', () => {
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
