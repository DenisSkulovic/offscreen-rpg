import { onlineManager } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { act } from 'react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { id, OWNER_TAG } from '../test/fixtures/api';
import { renderScopedHook } from '../test/fixtures/render';
import { server } from '../test/server';
import { startStateKey } from './queries';
import { useRetryOpening } from './use-retry-opening';

describe('the retry of the opening', () => {
  it('STW-24 sends once, and has the start read again when no answer comes', async () => {
    const sent: unknown[] = [];
    server.use(
      http.post(
        '*/api/stories/:storyId/attempts/:attemptId/retry',
        async ({ request }) => {
          sent.push(await request.json());
          return HttpResponse.error();
        },
      ),
    );
    const { client, result } = renderScopedHook(() =>
      useRetryOpening(OWNER_TAG, id(9), id(3)),
    );
    const key = startStateKey(OWNER_TAG, id(9));
    client.setQueryData(key, 'read before');
    act(() => {
      result.current.mutate({ attemptId: id(4), maximum: '1000' });
    });
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(sent).toEqual([{ maximum: '1000' }]);
  });

  it('STW-24 offline, the retry is sent at once and not again on reconnect', async () => {
    let sent = 0;
    server.use(
      http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () => {
        sent += 1;
        return HttpResponse.error();
      }),
    );
    const { client, result } = renderScopedHook(() =>
      useRetryOpening(OWNER_TAG, id(9), id(3)),
    );
    onlineManager.setOnline(false);
    try {
      act(() => {
        result.current.mutate({ attemptId: id(4), maximum: '1000' });
      });
      await waitFor(() => {
        expect(result.current.isError).toBe(true);
      });
    } finally {
      onlineManager.setOnline(true);
    }
    await act(() => client.resumePausedMutations());
    expect(sent).toBe(1);
  });

  it('STW-24 the retry ends with the session scope it runs under', async () => {
    let sent = 0;
    server.use(
      http.post(
        '*/api/stories/:storyId/attempts/:attemptId/retry',
        async () => {
          sent += 1;
          await new Promise(() => undefined);
          return HttpResponse.error();
        },
      ),
    );
    const scope = new AbortController();
    const { result } = renderScopedHook(
      () => useRetryOpening(OWNER_TAG, id(9), id(3)),
      scope.signal,
    );
    act(() => {
      result.current.mutate({ attemptId: id(4), maximum: '1000' });
    });
    await waitFor(() => {
      expect(sent).toBe(1);
    });
    scope.abort();
    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
  });
});
