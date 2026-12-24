import { act, renderHook, waitFor } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  type QueryKey,
} from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { useChangeSave } from './use-change-save';

const KEY: QueryKey = ['figures'];
const refused = new Error('refused');

/** Sends one change that ends as `send` says, with the figures read before. */
async function change(send: () => Promise<never>) {
  const client = new QueryClient();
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
});
