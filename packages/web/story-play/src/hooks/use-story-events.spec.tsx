import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serveStory } from '../../test/fixtures/api';
import {
  FakeEventSource,
  openStream,
  openStreams,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { clientWithStory, queryWrapper } from '../../test/fixtures/render';
import {
  OWNER,
  passage,
  problem,
  STORY,
  view,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyViewOptions } from '../queries';
import { useStoryEvents } from './use-story-events';

const first = view(passage(1, 'x'));
const OTHER = '22222222-2222-4222-8222-222222222222';

function watch(client = scopedQueryClient()) {
  const hook = renderHook(
    (storyId: string) => useStoryEvents({ storyId, ownerTag: OWNER }),
    {
      initialProps: STORY,
      wrapper: queryWrapper(client),
    },
  );
  /** The first read has answered, not merely left. */
  const read = () =>
    waitFor(() => {
      expect(
        client.getQueryData(storyViewOptions(OWNER, STORY).queryKey),
      ).toBeDefined();
    });
  return { ...hook, client, read };
}

/** The first read waits for `answerFirst` and then answers `held`; each later one shows a change. */
function holdFirstRead(held: Response) {
  const client = scopedQueryClient();
  const story = { reads: 0 };
  let answerFirst = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    answerFirst = resolve;
  });
  server.use(
    http.get(`*/api/stories/${STORY}`, async ({ request }) => {
      // StrictMode starts the first read twice and cancels one.
      if (request.signal.aborted) {
        return Response.error();
      }
      story.reads += 1;
      if (story.reads > 1) {
        return Response.json({ ...first, title: 'later' });
      }
      await released;
      return held;
    }),
  );
  const shown = () =>
    client.getQueryData(storyViewOptions(OWNER, STORY).queryKey);
  return { client, story, answerFirst, shown };
}

describe('useStoryEvents', () => {
  beforeEach(stubEventSource);
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('SPW-26 keeps one stream per story, closed on unmount', async () => {
    serveStory(() => first);
    const { result, unmount } = watch();
    expect(openStreams()).toHaveLength(1);
    expect(openStream().url).toBe(
      `/api/stories/${STORY}/events?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(result.current).toBe('connecting');
    openStream().open();
    await waitFor(() => {
      expect(result.current).toBe('live');
    });
    unmount();
    expect(openStreams()).toHaveLength(0);
  });

  it('SPW-26 reads the story again for a notice of this story, and for nothing else', async () => {
    const story = serveStory(() => first);
    const { read } = watch();
    await read();
    openStream().send({ storyId: OTHER });
    openStream().send({ text: 'no story named' });
    openStream().sendRaw('{not json');
    openStream().sendRaw(7);
    openStream().send({ storyId: STORY });
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
  });

  it('SPW-26 a sign of life reads nothing', async () => {
    serveStory(() => first);
    const { client, read } = watch();
    await read();
    openStream().open();
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    openStream().alive();
    expect(client.isFetching()).toBe(0);
  });

  it('SPW-65 a stream silent for 40 s reads as unavailable until another one opens, which reads the story', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const story = serveStory(() => first);
    const { result } = watch(await clientWithStory());
    openStream().open();
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    const silent = openStream();
    await pass(40_000);
    expect(result.current).toBe('unavailable');
    expect(silent.closed).toBe(true);
    await pass(2_000);
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    const before = story.reads;
    openStream().open();
    expect(result.current).toBe('live');
    await waitFor(() => {
      expect(story.reads).toBe(before + 1);
    });
  });

  it('SPW-26 notices during the first read of the story lead to one more read after it', async () => {
    const { client, story, answerFirst, shown } = holdFirstRead(
      Response.json(first),
    );
    watch(client);
    await waitFor(() => {
      expect(story.reads).toBe(1);
    });
    openStream().send({ storyId: STORY });
    openStream().send({ storyId: STORY });
    answerFirst();
    await waitFor(() => {
      expect(shown()).toMatchObject({
        kind: 'story',
        view: { title: 'later' },
      });
    });
    expect(story.reads).toBe(2);
  });

  it('SPW-24 SPW-26 nothing more is read after a first read that refused the story', async () => {
    const { client, story, answerFirst, shown } = holdFirstRead(
      problem(404, 'story_not_found'),
    );
    watch(client);
    await waitFor(() => {
      expect(story.reads).toBe(1);
    });
    openStream().send({ storyId: STORY });
    answerFirst();
    await waitFor(() => {
      expect(shown()).toMatchObject({ kind: 'refused' });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(story.reads).toBe(1);
  });

  it('SPW-65 SPW-50 a lost stream reads as unavailable, and the story is read at its opening and not at its loss', async () => {
    const story = serveStory(() => first);
    const { result, client, read } = watch();
    await read();
    openStream().fail();
    openStream().fail();
    expect(result.current).toBe('unavailable');
    expect(client.isFetching()).toBe(0);
    openStream().open();
    expect(result.current).toBe('live');
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
  });

  it('SPW-26 SPW-65 reads unsettled work again, often while no stream is live and seldom with one', async () => {
    // Real time keeps passing, so answers arrive; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const story = serveStory(() =>
      view(passage(1, 'x'), {
        continuation: { state: 'writing', activity: 'drafting' },
      }),
    );
    watch(await clientWithStory());
    await pass(2500);
    await waitFor(() => {
      expect(story.reads).toBe(2);
    });
    openStream().open();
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
    openStream().fail();
    // The polling again; the view has not changed for several reads, so the longest wait, spread, is all that is left.
    await pass(12_500);
    await waitFor(() => {
      expect(story.reads).toBe(5);
    });
  });

  it('SPW-50 a refused stream is opened again after a wait and one read, and what it missed is read then', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const story = serveStory(() => first);
    const { result } = watch(await clientWithStory());
    openStream().refuse();
    expect(result.current).toBe('unavailable');
    await pass(900);
    expect(story.reads).toBe(1);
    expect(openStreams()).toHaveLength(0);
    await pass(1_100);
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    expect(story.reads).toBe(2);
    openStream().open();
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
      const opened = FakeEventSource.opened.length;
      const before = story.reads;
      openStream().refuse();
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      await waitFor(() => {
        expect(story.reads).toBe(before + 1);
      });
      await act(() => vi.advanceTimersByTimeAsync(120_000));
      expect(FakeEventSource.opened).toHaveLength(opened);
    },
  );

  it('SPW-50 nothing is read or opened again after the participant left', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const story = serveStory(() => first);
    const { read, unmount } = watch();
    await read();
    const opened = FakeEventSource.opened.length;
    const before = story.reads;
    openStream().refuse();
    unmount();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(story.reads).toBe(before);
    expect(FakeEventSource.opened).toHaveLength(opened);
  });

  it('SPW-50 keeps no stream for a refused story', async () => {
    serveStory(() => problem(404, 'not_found'));
    watch();
    await waitFor(() => {
      expect(openStreams()).toHaveLength(0);
    });
  });

  it('SPW-50 keeps no stream once the session is refused', async () => {
    serveStory(() => problem(401, 'unauthenticated'));
    watch();
    await waitFor(() => {
      expect(openStreams()).toHaveLength(0);
    });
  });

  it('SPW-26 another story starts a stream of its own, connecting again', () => {
    serveStory(() => first);
    server.use(
      http.get(`*/api/stories/${OTHER}`, () => problem(400, 'invalid_request')),
    );
    const { result, rerender } = watch();
    openStream().open();
    rerender(OTHER);
    expect(result.current).toBe('connecting');
    expect(openStream().url).toContain(OTHER);
  });
});
