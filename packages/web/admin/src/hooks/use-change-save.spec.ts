import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  onlineManager,
  QueryClientProvider,
  queryOptions,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useChangeSave } from './use-change-save';

const KEY: QueryKey = ['figures'];
const RECEIPT = { status: 'applied', version: '9' } as const;
const refused = new Error('refused');

/** The read of what is changed, whose reading again never ends. */
const NEVER_READ_AGAIN = queryOptions({
  queryKey: KEY,
  queryFn: () => new Promise<string>(() => undefined),
  initialData: 'read before',
  staleTime: Infinity,
});

type Request = Parameters<typeof useChangeSave<string>>[0]['request'];

/** The hook, over figures read before. */
function setup(request: Request, current = true, scope?: AbortSignal) {
  const client = scopedQueryClient(scope);
  client.setQueryData(KEY, 'read before');
  const { result } = renderHook(
    () =>
      useChangeSave<string>({
        request,
        readKey: KEY,
        current,
        notSavedReason: (error) => (error === refused ? 'stale' : undefined),
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    },
  );
  return {
    client,
    result,
    send: () => {
      act(() => {
        result.current.send('one change');
      });
    },
    isReadAgain: () => client.getQueryState(KEY)?.isInvalidated,
  };
}

describe('useChangeSave', () => {
  it.each([
    [true, 'ready'],
    [false, 'stale'],
  ])(
    'ADW-17 when the state is current: %s, a new change is %s',
    (current, availability) => {
      const { result } = setup(vi.fn<Request>(), current);
      expect(result.current).toMatchObject({
        availability,
        change: { status: 'idle' },
      });
    },
  );

  it('ADW-19 ADW-23 ADW-55 is in doubt while it is sent, then saved with its receipt, and reads again', async () => {
    const answer = Promise.withResolvers<typeof RECEIPT>();
    const { result, send, isReadAgain } = setup(() => answer.promise);
    send();
    await waitFor(() => {
      expect(result.current.availability).toBe('sending');
    });
    answer.resolve(RECEIPT);
    await waitFor(() => {
      expect(result.current.change).toEqual({
        status: 'saved',
        command: 'one change',
        receipt: RECEIPT,
      });
    });
    expect(result.current.availability).toBe('ready');
    expect(isReadAgain()).toBe(true);
  });

  it.each([
    ['saved', () => Promise.resolve(RECEIPT), 'saved', 'sending'],
    ['refused', () => Promise.reject(refused), 'refused', 'sending'],
    [
      'unknown',
      () => Promise.reject(new Error('lost')),
      'unconfirmed',
      'unconfirmed',
    ],
  ])(
    'ADW-86 shows a %s outcome while what was changed is still being read again',
    async (name, request, status, availability) => {
      const client = scopedQueryClient();
      const { result } = renderHook(
        () => {
          useQuery(NEVER_READ_AGAIN);
          return useChangeSave<string>({
            request,
            readKey: KEY,
            current: false,
            notSavedReason: (error) =>
              error === refused ? 'stale' : undefined,
          });
        },
        {
          wrapper: ({ children }: { children: ReactNode }) =>
            createElement(QueryClientProvider, { client }, children),
        },
      );
      act(() => {
        result.current.send('one change');
      });
      await waitFor(() => {
        expect(result.current.change.status).toBe(status);
      });
      // Read again first: no other change starts from what was read before.
      expect(result.current.availability).toBe(availability);
    },
  );

  it('ADW-20 ADW-55 reads again after a definite refusal, and a new change may start', async () => {
    const { result, send, isReadAgain } = setup(() => Promise.reject(refused));
    send();
    await waitFor(() => {
      expect(result.current.change).toEqual({
        status: 'refused',
        command: 'one change',
        why: 'stale',
      });
    });
    expect(result.current.availability).toBe('ready');
    expect(isReadAgain()).toBe(true);
  });

  it('ADW-21 ADW-23 ADW-55 ADW-57 stays in doubt, with the command to retry, while the outcome is unknown, reads again and asks before leaving', async () => {
    const { result, send, isReadAgain } = setup(() =>
      Promise.reject(new Error('lost')),
    );
    send();
    await waitFor(() => {
      expect(result.current).toMatchObject({
        availability: 'unconfirmed',
        change: {
          status: 'unconfirmed',
          command: 'one change',
          isRetrying: false,
        },
      });
    });
    expect(isReadAgain()).toBe(true);
    const leave = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
  });

  it('ADW-57 stays in doubt, with its command, while the retry is sent', async () => {
    const answer = Promise.withResolvers<typeof RECEIPT>();
    const request = vi
      .fn<Request>(() => answer.promise)
      .mockRejectedValueOnce(new Error('lost'));
    const { result, send } = setup(request);
    send();
    await waitFor(() => {
      expect(result.current.change.status).toBe('unconfirmed');
    });
    send();
    await waitFor(() => {
      expect(result.current).toMatchObject({
        availability: 'unconfirmed',
        change: {
          status: 'unconfirmed',
          command: 'one change',
          isRetrying: true,
        },
      });
    });
    answer.resolve(RECEIPT);
    await waitFor(() => {
      expect(result.current.change.status).toBe('saved');
    });
  });

  it('ADW-73 pressed again before the screen shows it, sends one change, and the next only after its answer', async () => {
    const request = vi.fn<Request>(() => Promise.resolve(RECEIPT));
    const { result, send } = setup(request);
    act(() => {
      result.current.send('one change');
      result.current.send('another change');
    });
    await waitFor(() => {
      expect(result.current.change.status).toBe('saved');
    });
    expect(request.mock.calls.map(([command]) => command)).toEqual([
      'one change',
    ]);
    send();
    await waitFor(() => {
      expect(request).toHaveBeenCalledTimes(2);
    });
  });

  it('ADW-28 AW-19 the end of the session scope cancels a change', async () => {
    const request = vi.fn<Request>(() => Promise.resolve(RECEIPT));
    const scope = new AbortController();
    const { send } = setup(request, true, scope.signal);
    send();
    await waitFor(() => {
      expect(request).toHaveBeenCalledWith('one change', scope.signal);
    });
  });

  it('ADW-28 offline, a change is sent at once and not again on reconnect', async () => {
    const request = vi.fn<Request>(() => Promise.reject(new Error('lost')));
    onlineManager.setOnline(false);
    const { client, result, send } = setup(request);
    send();
    await waitFor(() => {
      expect(result.current.change.status).toBe('unconfirmed');
    }).finally(() => {
      onlineManager.setOnline(true);
    });
    await act(() => client.resumePausedMutations());
    expect(request).toHaveBeenCalledTimes(1);
  });
});
