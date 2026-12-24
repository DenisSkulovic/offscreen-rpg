import { describe, expect, it } from 'vitest';
import { ApiError } from '@offscreen/web-http';
import { passage, view } from '../test/fixtures/story';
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

describe('story text', () => {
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

  it('SPW-5 a changed maximum is explained without an amount', () => {
    const text = noticeText('maximumChanged');
    expect(text).toBe(
      'Something changed, so nothing was started. Choose again.',
    );
    expect(noticeText('maximumChanged', 'Ask again')).toBe(
      'Something changed, so nothing was started. Ask again.',
    );
  });

  it('SPW-49 words a paused step and refusal', () => {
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
      /allowance cannot pay for this\. Nothing was started\.$/,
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
    'SPW-7 SPW-20 SPW-47 a failed illustration request (%s) says whether anything started',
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
    ['a request being checked', still, 'checking', false, /not confirmed yet/],
    ['a step being written', writing, 'idle', true, /choice was received/],
    ['a settled step', still, 'idle', true, /^A new passage is ready\.$/],
    ['nothing happening', still, 'idle', false, /^$/],
  ] as const)(
    'SPW-15 SPW-34 announces %s in its own words',
    (_name, current, status, settled, words) => {
      const story = { kind: 'story', view: current } as const;
      expect(announcement(story, status, settled)).toMatch(words);
    },
  );

  it('SPW-34 announces a refused story, and nothing before the first read', () => {
    expect(announcement({ kind: 'refused' }, 'idle', false)).toMatch(
      /not available/,
    );
    expect(announcement(undefined, 'idle', false)).toBe('');
  });
});
