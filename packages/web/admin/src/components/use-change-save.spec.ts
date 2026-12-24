import { act, renderHook, waitFor } from '@testing-library/react';
import {
  onlineManager,
  QueryClientProvider,
  type QueryKey,
} from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import { useChangeSave } from './use-change-save';

const KEY: QueryKey = ['figures'];
const refused = new Error('refused');

/** Sends one change that ends as `send` says, with the figures read before. */
async function change(send: () => Promise<never>) {
  const client = scopedQueryClient();
  client.setQueryData(KEY, 'read before');
  const { result } = renderHook(
    () =>
      useChangeSave<string>(send, KEY, (error) =>
        error === refused ? 'not saved' : undefined,
      ),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(QueryClientProvider, { client }, children),
    },
  );
  act(() => {
    result.current.save.mutate('one change');
  });
  await waitFor(() => {
    expect(result.current.save.isError).toBe(true);
  });
  return {
    ...result.current,
    client,
    readAgain: client.getQueryState(KEY)?.isInvalidated,
  };
}

describe('useChangeSave', () => {
  it('ADW-21 reads again after a definite refusal, and locks nothing', async () => {
    const after = await change(() => Promise.reject(refused));
    expect(after).toMatchObject({
      refusal: 'not saved',
      locked: false,
      readAgain: true,
    });
  });

  it('ADW-20 ADW-23 stays locked, and reads nothing, while the outcome is in doubt', async () => {
    const after = await change(() => Promise.reject(new Error('lost')));
    expect(after).toMatchObject({ locked: true, readAgain: false });
    expect(after.refusal).toBeUndefined();
  });

  it('ADW-28 offline, a change is sent at once and not again on reconnect', async () => {
    const send = vi.fn(() => Promise.reject(new Error('lost')));
    onlineManager.setOnline(false);
    const { client } = await change(send).finally(() => {
      onlineManager.setOnline(true);
    });
    await act(() => client.resumePausedMutations());
    expect(send).toHaveBeenCalledTimes(1);
  });
});
