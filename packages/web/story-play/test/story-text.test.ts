import { describe, expect, it } from 'vitest';
import { noticeText, stepText } from '../src/story-text';

describe('story text', () => {
  it('SPW-25 says only the activity the server reports', () => {
    expect(stepText({ state: 'writing', activity: 'researching' })).toBe(
      'The Storyteller is researching.',
    );
  });

  it('SPW-44 names a held step as an uncertain charge', () => {
    expect(stepText({ state: 'held' })).toMatch(/not yet known.*charged/);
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
    const text = noticeText({ code: 'maximumChanged', maximum: '20000' });
    expect(text).toBe(
      'Something changed, so nothing was started. Choose again.',
    );
    expect(noticeText({ code: 'maximumChanged' }, 'Ask again')).toBe(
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
      'Writing did not finish, and the story is unchanged. Writing is paused for now. Anything it used counts against your allowance.',
    );
    expect(noticeText({ code: 'writingPaused' }, 'Try again')).toBe(
      'Writing is paused for now. Nothing was started.',
    );
  });
});
