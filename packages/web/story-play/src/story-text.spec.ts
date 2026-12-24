import { describe, expect, it } from 'vitest';
import { commandState } from '../test/fixtures/command';
import { passage, view } from '../test/fixtures/story';
import { announcement, noticeText, stepText } from './story-text';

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
    ['a request being sent', still, { sending: true }, false, /^Sending your/],
    [
      'an unconfirmed request',
      still,
      {
        pointer: {
          storyId: 's',
          command: { kind: 'retry', attemptId: 'a', maximum: '1' },
        },
      } as const,
      false,
      /not confirmed yet/,
    ],
    ['a step being written', writing, {}, true, /choice was received/],
    ['a settled step', still, {}, true, /^A new passage is ready\.$/],
    ['nothing happening', still, {}, false, /^$/],
  ])(
    'SPW-15 SPW-34 announces %s in its own words',
    (_name, current, state, settled, words) => {
      const read = { pending: false, refused: false, view: current };
      expect(announcement(read, commandState(state), settled)).toMatch(words);
    },
  );

  it.each([
    ['a first read', { pending: true, refused: false }, /^Loading the story/],
    ['a refused story', { pending: false, refused: true }, /not available/],
    ['a failed first read', { pending: false, refused: false }, /^$/],
  ])('SPW-34 announces %s', (_name, read, words) => {
    expect(
      announcement({ ...read, view: undefined }, commandState(), false),
    ).toMatch(words);
  });
});
