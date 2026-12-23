import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import { queryClient, queryWrapper } from '../../test/fixtures/render';
import { OWNER, passage, STORY, view } from '../../test/fixtures/story';
import { useProgressFallback } from './use-progress-fallback';

const writing = view(passage(1, 'x'), {
  continuation: { state: 'writing', activity: 'drafting' },
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const readTimes = (story: { reads: number }, times: number) =>
  waitFor(() => {
    expect(story.reads).toBe(times);
  });

/** The hook once the first read has answered: only then is there work to wait for. */
async function fallback(enabled: boolean) {
  const hook = renderHook(
    (on: boolean) => useProgressFallback(OWNER, STORY, on),
    { initialProps: enabled, wrapper: queryWrapper(queryClient()) },
  );
  const answered = async () => {
    await waitFor(() => {
      expect(hook.result.current.fetchStatus).toBe('idle');
      expect(hook.result.current.data).toBeDefined();
    });
  };
  await answered();
  return { ...hook, answered };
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
    const { rerender, answered } = await fallback(false);
    await pass(5000);
    expect(story.reads).toBe(1);
    rerender(true);
    await pass(2500);
    await readTimes(story, 2);
    await answered();
    shown = view(passage(2, 'y'));
    await pass(2500);
    await readTimes(story, 3);
    await answered();
    await pass(30_000);
    expect(story.reads).toBe(3);
  });

  it('SPW-26 stops reading when it unmounts', async () => {
    const story = serveStory(() => writing);
    const { unmount, answered } = await fallback(true);
    await pass(2500);
    await readTimes(story, 2);
    await answered();
    unmount();
    await pass(30_000);
    expect(story.reads).toBe(2);
  });
});
