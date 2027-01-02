import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ApiError } from '@offscreen/web-http';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeEventSource,
  installEventSource,
  piece,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import {
  LATEST,
  OLDER,
  OTHER_STORY,
  OWNER_TAG,
  steps,
  STORY,
} from '../../test/fixtures/evidence';
import { providing } from '../../test/fixtures/render';
import { stepsOptions } from '../queries';
import { useDevEvents } from './use-dev-events';

const KEY = stepsOptions(OWNER_TAG, STORY).queryKey;
const LATER = stepsOptions(OWNER_TAG, OTHER_STORY).queryKey;
const READ = steps('read');
const SINCE = steps('since');

beforeEach(installEventSource);

interface Shown {
  storyId: string;
  attempt: string | undefined;
}

function open() {
  const initialProps: Shown = { storyId: STORY, attempt: LATEST };
  const client = new QueryClient();
  client.setQueryData(KEY, READ);
  const view = renderHook(
    ({ storyId, attempt }: Shown) =>
      useDevEvents({ storyId, ownerTag: OWNER_TAG, attempt }),
    {
      initialProps,
      wrapper: providing(client),
    },
  );
  const read = () => client.getQueryState(KEY);
  return {
    ...view,
    client,
    /** Whether what was read is still held, and whether it is to be read again. */
    held: () => read()?.data,
    stale: () => read()?.isInvalidated,
  };
}

const send = (...frames: (object | string)[]) => {
  act(() => {
    for (const frame of frames) {
      stream().emit(frame);
    }
  });
};

/** A connection the server confirmed, with what was read since. */
function openLive() {
  const view = open();
  send(ready);
  view.client.setQueryData(KEY, READ);
  return view;
}

describe('useDevEvents', () => {
  it('SWB-7 keeps one stream, and listens to it, when the effect runs twice', () => {
    const { result } = renderHook(
      () =>
        useDevEvents({
          storyId: STORY,
          ownerTag: OWNER_TAG,
          attempt: undefined,
        }),
      { wrapper: providing(new QueryClient()), reactStrictMode: true },
    );
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(FakeEventSource.open()).toHaveLength(1);
    send(ready);
    expect(result.current.live).toBe(true);
  });

  it('SWB-7 SWB-10 opens the stream of this story and attempt for this owner and waits', () => {
    const { result } = open();
    expect(FakeEventSource.opened.map((s) => s.url)).toEqual([
      `/api/dev/stories/${STORY}/events?attempt=${LATEST}&owner=${encodeURIComponent(OWNER_TAG)}`,
    ]);
    expect(result.current).toEqual({ live: false, preview: 'unavailable' });
  });

  it('SWB-7 is live once ready names this owner and story, and reads again', () => {
    const { result, stale } = open();
    send(ready);
    expect(result.current.live).toBe(true);
    expect(stale()).toBe(true);
  });

  it.each([
    ['a change', { type: 'changed' }],
    ['a ready for another story', { ...ready, storyId: OTHER_STORY }],
    ['a ready for another owner', { ...ready, owner: 'other' }],
    ['what is not a frame', 'not json'],
  ])('SWB-7 accepts nothing before ready and closes on %s', (_, first) => {
    const { result, held } = open();
    send(first);
    expect(FakeEventSource.open()).toHaveLength(0);
    expect(result.current.live).toBe(false);
    expect(result.current.preview).toBe('unavailable');
    expect(held()).toBeUndefined();
  });

  it('SWB-30 joins the preview pieces and interrupts them at a gap', () => {
    const { result } = openLive();
    send(piece(LATEST, 1, 2, 'Once '), piece(LATEST, 3, 3, 'upon'));
    expect(result.current.preview).toMatchObject({
      text: 'Once upon',
      interrupted: false,
    });
    send(piece(LATEST, 7, 7, 'lost'));
    expect(result.current.preview).toMatchObject({
      text: '',
      interrupted: true,
    });
  });

  it('SWB-36 ignores a preview of another attempt', () => {
    const { result } = openLive();
    send(piece(LATEST, 1, 1, 'Once'), piece(OLDER, 1, 1, 'Never'));
    expect(result.current.preview).toMatchObject({
      attemptId: LATEST,
      text: 'Once',
    });
  });

  it('SWB-10 opens the stream anew for another attempt, and leaves the evidence', () => {
    const { result, rerender, held } = openLive();
    send(piece(LATEST, 1, 1, 'Once'));
    const first = stream();
    rerender({ storyId: STORY, attempt: OLDER });
    expect(first.closed).toBe(true);
    expect(stream().url).toContain(`attempt=${OLDER}`);
    expect(result.current).toEqual({ live: false, preview: 'unavailable' });
    expect(held()).toEqual(READ);
    send(ready);
    expect(result.current).toEqual({ live: true, preview: undefined });
  });

  it('SWB-10 SWB-7 back at an attempt before the other stream was confirmed, it waits for ready again', () => {
    const { result, rerender } = openLive();
    send(piece(LATEST, 1, 1, 'Once'));
    rerender({ storyId: STORY, attempt: OLDER });
    rerender({ storyId: STORY, attempt: LATEST });
    expect(result.current).toEqual({ live: false, preview: 'unavailable' });
  });

  it('SWB-38 without a running attempt the stream is live and carries no preview', () => {
    const { result, rerender } = openLive();
    rerender({ storyId: STORY, attempt: undefined });
    expect(stream().url).not.toContain('attempt');
    send(ready);
    expect(result.current).toEqual({ live: true, preview: 'unavailable' });
  });

  it('SWB-38 says the stream carries no preview, until a new ready', () => {
    const { result } = openLive();
    send({ type: 'preview-unavailable' });
    expect(result.current.preview).toBe('unavailable');
    send(ready);
    expect(result.current.preview).toBeUndefined();
  });

  it.each(['changed', 'heartbeat'])('SWB-9 reads again on %s', (type) => {
    const { stale, held } = openLive();
    send({ type });
    expect(stale()).toBe(true);
    expect(held()).toEqual(READ);
  });

  it('SWB-8 a failed stream drops the evidence and preview, and recovers on ready', () => {
    const { result, held, client } = openLive();
    send(piece(LATEST, 1, 1, 'Once'));
    act(() => {
      stream().fail();
    });
    expect(result.current.live).toBe(false);
    expect(result.current.preview).toBe('unavailable');
    expect(held()).toBeUndefined();
    client.setQueryData(KEY, SINCE);
    act(() => {
      stream().fail();
    });
    // Once per loss: a second error leaves what polling read since.
    expect(held()).toEqual(SINCE);
    send(ready);
    expect(result.current).toEqual({ live: true, preview: undefined });
  });

  it('SWB-7 a stream that reconnects must be confirmed again before anything is accepted', () => {
    const { result, held } = openLive();
    act(() => {
      stream().fail();
    });
    send({ type: 'changed' });
    expect(FakeEventSource.open()).toHaveLength(0);
    expect(result.current.live).toBe(false);
    expect(held()).toBeUndefined();
  });

  it('SWB-28 a refused stream is opened again and must be confirmed again', async () => {
    vi.useFakeTimers();
    const { result, held, stale, client } = openLive();
    act(() => {
      stream().refuse();
    });
    expect(result.current.live).toBe(false);
    expect(held()).toBeUndefined();
    client.setQueryData(KEY, SINCE);
    await act(() => vi.advanceTimersByTimeAsync(900));
    // The wait comes before the read.
    expect(stale()).toBe(false);
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    expect(stale()).toBe(true);
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(result.current.live).toBe(false);
    client.setQueryData(KEY, SINCE);
    send(ready);
    expect(result.current.live).toBe(true);
    expect(held()).toEqual(SINCE);
    expect(stale()).toBe(true);
  });

  it.each([
    ['is not found', 1, new ApiError(404, 'not_found')],
    ['refuses the session', 1, new ApiError(401, 'unauthenticated')],
    ['fails otherwise', 2, new ApiError(503, 'unavailable')],
  ])(
    'SWB-28 a refused stream whose evidence read %s leaves %i streams opened',
    async (_name, streams, failure) => {
      vi.useFakeTimers();
      const { client } = openLive();
      const stop = new QueryObserver(client, {
        queryKey: KEY,
        queryFn: () => Promise.reject(failure),
        retry: false,
        staleTime: Infinity,
      }).subscribe(() => undefined);
      act(() => {
        stream().refuse();
      });
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      expect(FakeEventSource.opened).toHaveLength(streams);
      stop();
    },
  );

  it('SWB-28 nothing is opened again once the panels closed', async () => {
    vi.useFakeTimers();
    const { unmount } = openLive();
    act(() => {
      stream().refuse();
    });
    unmount();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('SWB-7 a stream closed for its first event is not opened again', async () => {
    vi.useFakeTimers();
    open();
    send({ type: 'changed' });
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('SWB-8 counts a stream silent for 40 s as lost and opens another, which ready confirms', async () => {
    vi.useFakeTimers();
    const { result, held } = openLive();
    const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await wait(39_000);
    send({ type: 'heartbeat' });
    await wait(39_999);
    expect(result.current.live).toBe(true);
    const silent = stream();
    await wait(1);
    expect(result.current.live).toBe(false);
    expect(held()).toBeUndefined();
    expect(silent.closed).toBe(true);
    await wait(2_000);
    expect(FakeEventSource.open()).toHaveLength(1);
    send(ready);
    expect(result.current.live).toBe(true);
  });

  it('SWB-8 the silence of a loss already told hides nothing again', async () => {
    vi.useFakeTimers();
    const { held, client } = openLive();
    act(() => {
      stream().fail();
    });
    client.setQueryData(KEY, SINCE);
    const silent = stream();
    await act(() => vi.advanceTimersByTimeAsync(40_000));
    expect(silent.closed).toBe(true);
    expect(held()).toEqual(SINCE);
  });

  it('SWB-5 another story closes the stream, and unmounting closes the last', () => {
    vi.useFakeTimers();
    const { rerender, unmount, held, client } = openLive();
    const first = stream();
    rerender({ storyId: OTHER_STORY, attempt: LATEST });
    expect(first.closed).toBe(true);
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(stream().url).toContain(OTHER_STORY);
    unmount();
    expect(FakeEventSource.open()).toHaveLength(0);
    // No silence wait is left to drop what is read after the panels are gone.
    client.setQueryData(LATER, SINCE);
    act(() => {
      vi.advanceTimersByTime(41_000);
    });
    expect(client.getQueryData(LATER)).toEqual(SINCE);
    expect(held()).toEqual(READ);
  });

  it('SWB-9 is unavailable where the browser has no stream', () => {
    vi.stubGlobal('EventSource', undefined);
    const { result, held } = open();
    expect(result.current.live).toBe(false);
    expect(held()).toEqual(READ);
  });
});
