import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import { clientWithStory, queryWrapper } from '../../test/fixtures/render';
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
async function fallback(live: boolean) {
  const hook = renderHook(
    (isLive: boolean) => useProgressFallback(OWNER, STORY, isLive),
    { initialProps: live, wrapper: queryWrapper(await clientWithStory()) },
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

  it('SPW-26 reads unsettled work again until it settles, sooner without a live stream', async () => {
    let shown = writing;
    const story = serveStory(() => shown);
    const { rerender, answered } = await fallback(true);
    await pass(9500);
    expect(story.reads).toBe(1);
    rerender(false);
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

  it('SPW-26 a live stream leaves at least 10 s between two reads', async () => {
    const story = serveStory(() => writing);
    await fallback(true);
    await pass(9500);
    expect(story.reads).toBe(1);
    await pass(1500);
    await readTimes(story, 2);
  });

  it('SPW-48 with a live stream a pending picture is read again after 10, 10, 10 and then 30 s', async () => {
    const story = serveStory(() =>
      view({
        ...passage(1, 'x'),
        pictures: [
          {
            number: 1,
            shape: 'square',
            title: 'The gate',
            state: 'pending',
            askedMsAgo: 0,
          },
        ],
      }),
    );
    const { answered } = await fallback(true);
    for (const reads of [2, 3, 4]) {
      await pass(11_000);
      await readTimes(story, reads);
      await answered();
    }
    // The waits so far took 30 to 33 s of the 33 that passed, each with its jitter.
    await pass(26_000);
    expect(story.reads).toBe(4);
    await pass(8000);
    await readTimes(story, 5);
  });

  it('SPW-26 stops reading when it unmounts', async () => {
    const story = serveStory(() => writing);
    const { unmount, answered } = await fallback(false);
    await pass(2500);
    await readTimes(story, 2);
    await answered();
    unmount();
    await pass(30_000);
    expect(story.reads).toBe(2);
  });
});
