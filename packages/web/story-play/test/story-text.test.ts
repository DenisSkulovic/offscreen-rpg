import { describe, expect, it } from 'vitest';
import { blockedText, formatMicrousd, stepText } from '../src/story-text';

describe('story text', () => {
  it('SPW-25 says only the activity the server reports', () => {
    expect(stepText({ state: 'writing', activity: 'researching' })).toBe(
      'The Storyteller is researching.',
    );
  });

  it('SPW-44 names a held step as an uncertain charge', () => {
    expect(stepText({ state: 'held' })).toMatch(/not yet known.*charged/);
  });

  it('SPW-21 names the daily limit with when to continue, and says nothing otherwise', () => {
    expect(
      blockedText({ code: 'daily_steps_used_up', until: 'tomorrow' }),
    ).toContain('tomorrow');
    expect(blockedText('live_writing_unavailable')).toMatch(/Live writing/);
    expect(blockedText(undefined)).toBe('');
  });

  it('SPW-5 shows a maximum exactly, never rounded down', () => {
    expect(formatMicrousd('12345')).toBe('US$0.012345');
    expect(formatMicrousd('1500000')).toBe('US$1.50');
  });
});
