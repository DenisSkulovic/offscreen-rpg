import type { StoryView } from '@offscreen/story-play/schemas';
import { describe, expect, it } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { commandState } from '../test/fixtures/command';
import { passage, view } from '../test/fixtures/story';
import type { CommandBody } from './queries';
import {
  announcement,
  illustrationFailureText,
  noticeText,
  stepText,
} from './story-text';

const writing = view(passage(1, 'x'), {
  continuation: { state: 'writing', activity: 'drafting' },
});
const still = view(passage(1, 'x'));
const step = { state: 'writing', activity: 'drafting' } as const;
const pressed: CommandBody = {
  kind: 'choose',
  passage: 1,
  option: 0,
  maximum: '1',
};
const retry: CommandBody = { kind: 'retry', attemptId: 'a', maximum: '1' };
const chosenFrom = (option: number) =>
  view({ ...passage(1, 'x'), chosen: option }, { continuation: step });

describe('story text', () => {
  it('SPW-12 an unknown outcome says only that it is not known yet', () => {
    expect(noticeText('stillUnknown')).toBe(
      'It is not yet known whether your request was received.',
    );
  });

  it('SPW-25 says only the activity the server reports', () => {
    expect(stepText({ state: 'writing', activity: 'researching' })).toBe(
      'The Storyteller is researching.',
    );
  });

  it('SPW-17 a failed step says that what it used counts against the allowance, without an amount', () => {
    const text = stepText({
      state: 'failed',
      reason: 'work_limit',
      retry: {
        attemptId: '00000000-0000-4000-8000-000000000001',
        maximum: '1',
      },
    });
    expect(text).toMatch(/story is unchanged/);
    expect(text).toMatch(/Anything it used counts against your allowance\./);
    expect(text).not.toMatch(/[$0-9]/);
  });

  it('SPW-7 SPW-14 a changed maximum is explained without an amount', () => {
    const text = noticeText('maximumChanged');
    expect(text).toBe(
      'Something changed, so nothing was started. Choose again.',
    );
    expect(noticeText('maximumChanged', 'Ask again')).toBe(
      'Something changed, so nothing was started. Ask again.',
    );
  });

  it('SPW-17 SPW-49 words a paused step and refusal', () => {
    expect(
      stepText({
        state: 'failed',
        reason: 'paused',
        retry: { attemptId: 'a', maximum: '1' },
      }),
    ).toBe(
      'Writing did not finish, and the story is unchanged. Writing was paused. Anything it used counts against your allowance.',
    );
    expect(noticeText('writingPaused', 'Try again')).toBe(
      'Writing is paused for now. Nothing was started.',
    );
  });

  it.each([
    [
      new ApiError(409, 'maximum_changed'),
      /^Something changed, so nothing was started\. Ask again\.$/,
    ],
    [
      new ApiError(402, 'allowance_used_up'),
      /^Your allowance cannot pay for this\. Nothing was started\.$/,
    ],
    [
      new ApiError(503, 'writing_paused'),
      /^Writing is paused for now\. Nothing was started\.$/,
    ],
    [
      new TypeError('malformed'),
      /^The request could not be sent\. Nothing was started\.$/,
    ],
    [
      new ApiError(0, 'transport'),
      /^It is not yet known whether your request was received\./,
    ],
    [new ApiError(0, 'timeout'), /^It is not yet known/],
    [new ApiError(500, 'internal'), /^It is not yet known/],
    [new ApiError(503, 'outcome_unknown'), /^It is not yet known/],
  ])(
    'SPW-7 SPW-20 SPW-75 a failed illustration request (%s) says whether anything started',
    (error, words) => {
      expect(illustrationFailureText(error)).toMatch(words);
    },
  );

  it.each([
    ['a request being sent', still, 'sending', false, /^Sending your/],
    [
      'an unconfirmed request',
      still,
      'unconfirmed',
      false,
      /not confirmed yet/,
    ],
    ['a request being sent again', still, 'resending', false, /^Sending your/],
    ['a request being checked', still, 'checking', false, /not confirmed yet/],
    ['a step being written', writing, 'idle', true, /^The next passage is/],
    ['a settled step', still, 'idle', true, /^A new passage is ready\.$/],
    ['nothing happening', still, 'idle', false, /^$/],
  ] as const)(
    'SPW-15 SPW-34 announces %s in its own words',
    (_name, current, status, settled, words) => {
      const story = { kind: 'story', view: current } as const;
      expect(
        announcement(story, { status, pressed: null, notice: null }, settled),
      ).toMatch(words);
    },
  );

  it.each<[string, StoryView, CommandBody | null, boolean]>([
    ['the option pressed here', chosenFrom(0), pressed, true],
    ['another option, chosen elsewhere', chosenFrom(1), pressed, false],
    ['an opening', view(null, { continuation: step }), null, false],
    ['a retry', chosenFrom(0), retry, false],
    ['a page opened while it is written', chosenFrom(0), null, false],
  ])(
    'SPW-15 speaks of a choice only where one was made here: %s',
    (_name, shown, last, isChoice) => {
      const text = announcement(
        { kind: 'story', view: shown },
        { status: 'idle', pressed: last, notice: null },
        false,
      );
      expect(text).toBe(
        isChoice
          ? 'Your choice was received. The next passage is being written.'
          : 'The next passage is being written.',
      );
    },
  );

  it('SPW-34 SPW-80 does not call a passage ready while the step after it has failed', () => {
    const failed = view(passage(2, 'y'), {
      continuation: {
        state: 'failed',
        reason: 'deadline',
        retry: { attemptId: 'a', maximum: '1' },
      },
    });

    const text = announcement(
      { kind: 'story', view: failed },
      commandState(),
      true,
    );

    expect(text).toBe('');
  });

  it('SPW-34 does not announce a passage again after a choice from it is refused', () => {
    const text = announcement(
      { kind: 'story', view: still },
      commandState({ pressed, notice: 'maximumChanged' }),
      true,
    );

    expect(text).toBe('');
  });

  it('SPW-34 announces the newer passage that a refused choice brought', () => {
    const text = announcement(
      { kind: 'story', view: view(passage(2, 'y')) },
      commandState({ pressed, notice: 'movedOn' }),
      true,
    );

    expect(text).toBe('A new passage is ready.');
  });

  it('SPW-34 announces a refused story, and nothing before the first read', () => {
    expect(announcement({ kind: 'refused' }, commandState(), false)).toMatch(
      /not available/,
    );
    expect(announcement(undefined, commandState(), false)).toBe('');
  });
});
