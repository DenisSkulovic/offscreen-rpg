import { describe, expect, it } from 'vitest';
import { blockedText, noticeText, stepText } from '../src/story-text';

describe('story text', () => {
  it('SPW-25 says only the activity the server reports', () => {
    expect(stepText({ state: 'writing', activity: 'researching' })).toBe(
      'The Storyteller is researching.',
    );
  });

  it('SPW-44 names a held step as an uncertain charge', () => {
    expect(stepText({ state: 'held' })).toMatch(/not yet known.*charged/);
  });

  it('SPW-21 names live writing as unavailable, and says nothing otherwise', () => {
    expect(blockedText('live_writing_unavailable')).toMatch(/Live writing/);
    expect(blockedText(undefined)).toBe('');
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
});
