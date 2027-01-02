import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { id, OWNER_TAG, refusal } from '../../test/fixtures/api';
import { server } from '../../test/server';
import {
  FakeEventSource,
  openStream,
  openStreams,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { renderScopedHook } from '../../test/fixtures/render';
import { startStateOptions } from '../queries';
import { useStartStream } from './use-start-stream';

const listen = (storyId: string | undefined) =>
  renderScopedHook(
    () => {
      useStartStream(OWNER_TAG, id(9), storyId);
    },
    undefined,
    true,
  );

describe('useStartStream', () => {
  beforeEach(stubEventSource);
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('STW-92 opens no stream without a story', () => {
    listen(undefined);
    expect(FakeEventSource.opened).toHaveLength(0);
  });

  it('STW-92 keeps one stream, and each message reads the start again', () => {
    const { client, unmount } = listen(id(3));
    const invalidated = vi.spyOn(client, 'invalidateQueries');
    expect(openStreams()).toHaveLength(1);
    openStream().send(id(3));
    expect(invalidated).toHaveBeenCalledWith({
      queryKey: startStateOptions(OWNER_TAG, id(9)).queryKey,
    });
    unmount();
    expect(openStreams()).toHaveLength(0);
  });

  it('STW-92 a sign of life reads nothing', () => {
    const { client } = listen(id(3));
    const invalidated = vi.spyOn(client, 'invalidateQueries');
    openStream().alive();
    expect(invalidated).not.toHaveBeenCalled();
  });

  it.each([
    ['refuses the session', 0, () => refusal(401, 'unauthenticated')],
    ['finds no start', 0, () => HttpResponse.json({ state: 'not_found' })],
    [
      'finds it written',
      0,
      () => HttpResponse.json({ state: 'playable', storyId: id(3) }),
    ],
    [
      'finds it being written',
      1,
      () => HttpResponse.json({ state: 'being_started', storyId: id(3) }),
    ],
    ['fails otherwise', 1, () => refusal(503, 'unavailable')],
  ])(
    'STW-92 a given-up stream whose read %s leaves %i streams open',
    async (_name, streams, answer) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      let reads = 0;
      server.use(
        http.get(`*/api/stories/starts/${id(9)}`, () => {
          reads += 1;
          return answer();
        }),
      );
      const { client } = listen(id(3));
      openStream().refuse();
      await act(() => vi.advanceTimersByTimeAsync(2_000));
      await waitFor(() => {
        expect(client.isFetching()).toBe(0);
      });
      expect([openStreams().length, reads]).toEqual([streams, 1]);
    },
  );
});
