import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import { queryClient, queryWrapper } from '../../test/fixtures/render';
import { OWNER, passage, STORY, view } from '../../test/fixtures/story';
import { useProgressFallback } from './use-progress-fallback';

const writing = view(passage(1, 'x'), {
  continuation: { state: 'writing', activity: 'drafting' },
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function fallback(enabled: boolean) {
  return renderHook((on: boolean) => useProgressFallback(OWNER, STORY, on), {
    initialProps: enabled,
    wrapper: queryWrapper(queryClient()),
  });
}

describe('useProgressFallback', () => {
  beforeEach(() => {
    // Real time keeps passing, so answers arrive; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('SPW-26 reads unsettled work again while enabled, until it settles', async () => {
    let shown = writing;
    const story = serveStory(() => shown);
    const { rerender } = fallback(false);
    await pass(5000);
    expect(story.reads).toBe(1);
    rerender(true);
    await pass(2500);
    expect(story.reads).toBe(2);
    shown = view(passage(2, 'y'));
    await pass(2500);
    expect(story.reads).toBe(3);
    await pass(30000);
    expect(story.reads).toBe(3);
  });

  it('SPW-26 stops reading when it unmounts', async () => {
    const story = serveStory(() => writing);
    const { unmount } = fallback(true);
    await pass(2500);
    expect(story.reads).toBe(2);
    unmount();
    await pass(30000);
    expect(story.reads).toBe(2);
  });
});
