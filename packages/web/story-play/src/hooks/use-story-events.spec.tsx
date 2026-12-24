import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import {
  FakeEventSource,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { queryWrapper } from '../../test/fixtures/render';
import {
  OWNER,
  passage,
  problem,
  STORY,
  view,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyKeys } from '../story-keys';
import { useStoryEvents } from './use-story-events';

const first = view(passage(1, 'x'));
const OTHER = '22222222-2222-4222-8222-222222222222';

function watch(strict = false) {
  const client = scopedQueryClient();
  const QueryWrapper = queryWrapper(client);
  const hook = renderHook(
    (storyId: string) => useStoryEvents({ storyId, ownerTag: OWNER }),
    {
      initialProps: STORY,
      wrapper: ({ children }) => {
        const tree = <QueryWrapper>{children}</QueryWrapper>;
        return strict ? <StrictMode>{tree}</StrictMode> : tree;
      },
    },
  );
  /** The first read has answered, not merely left. */
  const read = () =>
    waitFor(() => {
      expect(client.getQueryData(storyKeys.story(OWNER, STORY))).toBeDefined();
    });
  return { ...hook, read };
}

const open = () => FakeEventSource.opened.filter((source) => !source.closed);
const source = () => {
  const [only] = open();
  if (!only) {
    throw new Error('no open stream');
  }
  return only;
};

describe('useStoryEvents', () => {
  beforeEach(stubEventSource);
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('SPW-26 keeps one stream per story, closed on unmount', async () => {
    serveStory(() => first);
    const { result, unmount } = watch(true);
    expect(open()).toHaveLength(1);
    expect(source().url).toBe(
      `/api/stories/${STORY}/events?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(result.current).toBe('connecting');
    source().open();
    await waitFor(() => {
      expect(result.current).toBe('live');
    });
    unmount();
    expect(open()).toHaveLength(0);
  });

  it('SPW-26 reads the story again for a notice of this story, and for nothing else', async () => {
    const story = serveStory(() => first);
    const { read } = watch();
    await read();
    source().send({ storyId: OTHER });
    source().send({ text: 'no story named' });
    source().sendRaw('{not json');
    source().sendRaw(7);
    source().send({ storyId: STORY });
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
  });

  it('SPW-22 SPW-26 a lost stream reads as unavailable and reads the story once per loss', async () => {
    const story = serveStory(() => first);
    const { result, read } = watch();
    await read();
    source().fail();
    source().fail();
    expect(result.current).toBe('unavailable');
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    source().open();
    expect(result.current).toBe('live');
    await waitFor(() => {
      expect(story.reads).toBe(3);
    });
    source().fail();
    await waitFor(() => {
      expect(story.reads).toBe(4);
    });
  });

  it('SPW-26 reads unsettled work again, often while no stream is live and seldom with one', async () => {
    // Real time keeps passing, so answers arrive; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const story = serveStory(() =>
      view(passage(1, 'x'), {
        continuation: { state: 'writing', activity: 'drafting' },
      }),
    );
    const { read } = watch();
    await read();
    await pass(2500);
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    source().open();
    // The one read of the opening, for what changed before it.
    await waitFor(() => {
      expect(story.reads).toBe(3);
    });
    await pass(9500);
    expect(story.reads).toBe(3);
    // A hint may have been lost.
    await pass(1500);
    await waitFor(() => {
      expect(story.reads).toBe(4);
    });
    source().fail();
    // The one read of the loss, then the polling again.
    await waitFor(() => {
      expect(story.reads).toBe(5);
    });
    await pass(2500);
    await waitFor(() => {
      expect(story.reads).toBe(6);
    });
  });

  it('SPW-50 a refused stream is opened again after one read, and what it missed is read then', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const story = serveStory(() => first);
    const { result, read } = watch();
    await read();
    source().refuse();
    expect(result.current).toBe('unavailable');
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    expect(open()).toHaveLength(0);
    await pass(2_000);
    expect(open()).toHaveLength(1);
    expect(story.reads).toBe(2);
    source().open();
    expect(result.current).toBe('live');
    await waitFor(() => {
      expect(story.reads).toBe(3);
    });
  });

  it.each([
    ['the story', 404, 'not_found'],
    ['the session', 401, 'unauthenticated'],
  ])(
    'SPW-50 a stream stays closed once the read refuses %s',
    async (_name, status, code) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      let refused = false;
      const story = serveStory(() => (refused ? problem(status, code) : first));
      const { read } = watch();
      await read();
      refused = true;
      source().refuse();
      await waitFor(() => {
        expect(story.reads).toBe(2);
      });
      await act(() => vi.advanceTimersByTimeAsync(120_000));
      expect(FakeEventSource.opened).toHaveLength(1);
    },
  );

  it('SPW-50 nothing is opened again after the participant left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const story = serveStory(() => first);
    const { read, unmount } = watch();
    await read();
    source().refuse();
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    unmount();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('SPW-24 keeps no stream for a refused story', async () => {
    serveStory(() => problem(404, 'not_found'));
    watch();
    await waitFor(() => {
      expect(open()).toHaveLength(0);
    });
  });

  it('SPW-24 keeps no stream once the session is refused', async () => {
    serveStory(() => problem(401, 'unauthenticated'));
    watch();
    await waitFor(() => {
      expect(open()).toHaveLength(0);
    });
  });

  it('SPW-26 another story starts a stream of its own, connecting again', () => {
    serveStory(() => first);
    server.use(
      http.get(`*/api/stories/${OTHER}`, () => problem(400, 'invalid_request')),
    );
    const { result, rerender } = watch();
    source().open();
    rerender(OTHER);
    expect(result.current).toBe('connecting');
    expect(source().url).toContain(OTHER);
  });
});
