import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  onlineManager,
  QueryClientProvider,
  type QueryKey,
} from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useChangeSave } from './use-change-save';

const KEY: QueryKey = ['figures'];
const RECEIPT = { status: 'applied', version: '9' } as const;
const refused = new Error('refused');

type Request = Parameters<typeof useChangeSave<string>>[0]['request'];

/** The hook, over figures read before. */
function setup(request: Request, current = true) {
  const client = scopedQueryClient();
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

  it('ADW-19 ADW-23 is in doubt while it is sent, then saved with its receipt, and reads again', async () => {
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

  it('ADW-20 reads again after a definite refusal, and a new change may start', async () => {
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

  it('ADW-21 stays in doubt, with the command to retry, while the outcome is unknown', async () => {
    const { result, send } = setup(() => Promise.reject(new Error('lost')));
    send();
    await waitFor(() => {
      expect(result.current).toMatchObject({
        availability: 'unconfirmed',
        change: { status: 'unconfirmed', command: 'one change' },
      });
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
