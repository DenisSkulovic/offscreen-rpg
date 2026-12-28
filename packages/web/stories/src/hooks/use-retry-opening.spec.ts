import { onlineManager } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { act } from 'react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { accepted, id, OWNER_TAG } from '../../test/fixtures/api';
import { renderScopedHook } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { startStateOptions } from '../queries';
import { useRetryOpening } from './use-retry-opening';

describe('the retry of the opening', () => {
  const offered = { attemptId: id(4), maximum: '1000' };
  /** Counts the retries that arrive, each accepted. */
  function countRetries() {
    const count = { sent: 0 };
    server.use(
      http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () => {
        count.sent += 1;
        return accepted({});
      }),
    );
    return count;
  }

  it('STW-24 STW-30 two presses in one turn send one retry', async () => {
    const count = countRetries();
    const { client, result } = renderScopedHook(() =>
      useRetryOpening(OWNER_TAG, id(9), id(3)),
    );
    act(() => {
      result.current.retry(offered);
      result.current.retry(offered);
    });
    await waitFor(() => {
      expect(count.sent).toBeGreaterThan(0);
      expect(client.isMutating()).toBe(0);
    });
    expect(count.sent).toBe(1);
  });

  it('STW-88 an accepted retry is not said to have failed', async () => {
    const count = countRetries();
    const { client, result } = renderScopedHook(() =>
      useRetryOpening(OWNER_TAG, id(9), id(3)),
    );
    act(() => {
      result.current.retry(offered);
    });
    await waitFor(() => {
      expect(count.sent).toBe(1);
      expect(client.isMutating()).toBe(0);
    });
    await waitFor(() => {
      expect(result.current.status).not.toBe('pending');
    });
    expect(result.current.status).toBe('idle');
    expect(result.current.error).toBeNull();
  });

  it('STW-24 another retry may be sent once one is answered', async () => {
    const count = countRetries();
    const { client, result } = renderScopedHook(() =>
      useRetryOpening(OWNER_TAG, id(9), id(3)),
    );
    for (const sent of [1, 2]) {
      act(() => {
        result.current.retry(offered);
      });
      await waitFor(() => {
        expect(count.sent).toBe(sent);
        expect(client.isMutating()).toBe(0);
      });
    }
  });

  it('STW-24 STW-78 sends once, and has the start read again when no answer comes', async () => {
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
    const key = startStateOptions(OWNER_TAG, id(9)).queryKey;
    client.setQueryData(key, { state: 'not_found' });
    act(() => {
      result.current.retry({ attemptId: id(4), maximum: '1000' });
    });
    await waitFor(() => {
      expect(result.current.status).toBe('failed');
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
        result.current.retry({ attemptId: id(4), maximum: '1000' });
      });
      await waitFor(() => {
        expect(result.current.status).toBe('failed');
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
      result.current.retry({ attemptId: id(4), maximum: '1000' });
    });
    await waitFor(() => {
      expect(sent).toBe(1);
    });
    scope.abort();
    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });
  });
});
