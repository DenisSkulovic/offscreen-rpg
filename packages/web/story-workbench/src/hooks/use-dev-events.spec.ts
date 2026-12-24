import { QueryClient } from '@tanstack/react-query';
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
  OTHER_STORY,
  OWNER_TAG,
  STORY,
} from '../../test/fixtures/evidence';
import { providing } from '../../test/fixtures/render';
import { useDevEvents } from './use-dev-events';

const KEY = [OWNER_TAG, 'dev', STORY, 'steps'];

beforeEach(installEventSource);

function open() {
  const client = new QueryClient();
  client.setQueryData(KEY, 'read');
  const view = renderHook(
    ({ storyId }) => useDevEvents({ storyId, ownerTag: OWNER_TAG }),
    { initialProps: { storyId: STORY }, wrapper: providing(client) },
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
  view.client.setQueryData(KEY, 'read');
  return view;
}

describe('useDevEvents', () => {
  it('SWB-7 keeps one stream, and listens to it, when the effect runs twice', () => {
    const { result } = renderHook(
      () => useDevEvents({ storyId: STORY, ownerTag: OWNER_TAG }),
      { wrapper: providing(new QueryClient()), reactStrictMode: true },
    );
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(FakeEventSource.open()).toHaveLength(1);
    send(ready);
    expect(result.current.connection).toBe('live');
  });

  it('SWB-7 opens the stream of this story for this owner and waits', () => {
    const { result } = open();
    expect(FakeEventSource.opened.map((s) => s.url)).toEqual([
      `/api/dev/stories/${STORY}/events?owner=${encodeURIComponent(OWNER_TAG)}`,
    ]);
    expect(result.current).toEqual({
      connection: 'connecting',
      preview: undefined,
      previewUnavailable: false,
    });
  });

  it('SWB-7 is live once ready names this owner and story, and reads again', () => {
    const { result, stale } = open();
    send(ready);
    expect(result.current.connection).toBe('live');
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
    expect(result.current.connection).toBe('unavailable');
    expect(result.current.preview).toBeUndefined();
    expect(held()).toBeUndefined();
  });

  it('SWB-10 joins the preview pieces and interrupts them at a gap', () => {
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

  it('SWB-10 says the stream carries no preview, until a new ready', () => {
    const { result } = openLive();
    send({ type: 'preview-unavailable' });
    expect(result.current.previewUnavailable).toBe(true);
    send(ready);
    expect(result.current.previewUnavailable).toBe(false);
  });

  it.each(['changed', 'heartbeat'])('SWB-9 reads again on %s', (type) => {
    const { stale, held } = openLive();
    send({ type });
    expect(stale()).toBe(true);
    expect(held()).toBe('read');
  });

  it('SWB-8 a failed stream drops the evidence and preview, and recovers on ready', () => {
    const { result, held, client } = openLive();
    send(piece(LATEST, 1, 1, 'Once'));
    act(() => {
      stream().fail();
    });
    expect(result.current.connection).toBe('unavailable');
    expect(result.current.preview).toBeUndefined();
    expect(held()).toBeUndefined();
    client.setQueryData(KEY, 'read by polling');
    act(() => {
      stream().fail();
    });
    // Once per loss: a second error leaves what polling read since.
    expect(held()).toBe('read by polling');
    send(ready);
    expect(result.current.connection).toBe('live');
  });

  it('SWB-7 a stream that reconnects must be confirmed again before anything is accepted', () => {
    const { result, held } = openLive();
    act(() => {
      stream().fail();
    });
    send({ type: 'changed' });
    expect(FakeEventSource.open()).toHaveLength(0);
    expect(result.current.connection).toBe('unavailable');
    expect(held()).toBeUndefined();
  });

  it('SWB-28 a refused stream is opened again and must be confirmed again', async () => {
    vi.useFakeTimers();
    const { result, held, stale, client } = openLive();
    act(() => {
      stream().refuse();
    });
    expect(result.current.connection).toBe('unavailable');
    expect(held()).toBeUndefined();
    client.setQueryData(KEY, 'read by polling');
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(result.current.connection).toBe('unavailable');
    expect(stale()).toBe(false);
    send(ready);
    expect(result.current.connection).toBe('live');
    expect(held()).toBe('read by polling');
    expect(stale()).toBe(true);
  });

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

  it('SWB-8 counts a stream silent for 30 s as lost, and any frame restarts the wait', () => {
    vi.useFakeTimers();
    const { result, held } = openLive();
    const wait = (ms: number) => {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    };
    wait(29_000);
    send({ type: 'heartbeat' });
    wait(29_000);
    expect(result.current.connection).toBe('live');
    wait(1_000);
    expect(result.current.connection).toBe('unavailable');
    expect(held()).toBeUndefined();
    send({ type: 'heartbeat' });
    expect(result.current.connection).toBe('live');
  });

  it('SWB-5 another story closes the stream and drops its preview, and unmounting closes the last', () => {
    vi.useFakeTimers();
    const { result, rerender, unmount, held, client } = openLive();
    send(piece(LATEST, 1, 1, 'Once'));
    const first = stream();
    rerender({ storyId: OTHER_STORY });
    expect(first.closed).toBe(true);
    expect(result.current.preview).toBeUndefined();
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(stream().url).toContain(OTHER_STORY);
    unmount();
    expect(FakeEventSource.open()).toHaveLength(0);
    // No silence wait is left to drop what is read after the panels are gone.
    client.setQueryData([OWNER_TAG, 'dev', OTHER_STORY, 'steps'], 'later');
    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(client.getQueryData([OWNER_TAG, 'dev', OTHER_STORY, 'steps'])).toBe(
      'later',
    );
    expect(held()).toBe('read');
  });

  it('SWB-9 is unavailable where the browser has no stream', () => {
    vi.stubGlobal('EventSource', undefined);
    const { result, held } = open();
    expect(result.current.connection).toBe('unavailable');
    expect(held()).toBe('read');
  });
});
