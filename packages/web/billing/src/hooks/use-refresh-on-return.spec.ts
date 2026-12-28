import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { holdPost } from '../../test/fixtures/api';
import { scopedWith } from '../../test/fixtures/scope';
import { active, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { billingOptions } from '../queries';
import { useRefreshOnReturn } from './use-refresh-on-return';

const OWNER = 'owner-tag-1';
const PAYING = view({ checkoutInProgress: true });
const KEY = billingOptions(OWNER).queryKey;

/** The hook on a page that holds the view of a checkout in progress. */
function opened({ returned }: { returned: boolean }) {
  const { client, wrapper } = scopedWith(PAYING);
  const hook = renderHook(() => useRefreshOnReturn(OWNER, returned), {
    wrapper,
  });
  return { ...hook, client };
}

describe('useRefreshOnReturn', () => {
  it('BLW-5 BLW-27 asks once, also under StrictMode, and its answer replaces the view', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    const { client, result, rerender } = opened({ returned: true });
    await waitFor(() => {
      expect(result.current).toBe('pending');
      expect(post.owners).toEqual([OWNER]);
    });
    rerender();
    expect(client.getQueryData(KEY)).toEqual(PAYING);
    post.release();
    await waitFor(() => {
      expect(result.current).toBe('success');
    });
    expect(client.getQueryData(KEY)).toEqual(active);
    expect(post.owners).toEqual([OWNER]);
  });

  it('BLW-27 an older read that is still running cannot replace the answer', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    const { client, result } = opened({ returned: true });
    const older = Promise.withResolvers<typeof PAYING>();
    const reading = client
      .query({ queryKey: KEY, queryFn: () => older.promise, staleTime: 0 })
      .catch(() => undefined);
    post.release();
    await waitFor(() => {
      expect(result.current).toBe('success');
    });
    await act(async () => {
      older.resolve(PAYING);
      await reading;
    });
    expect(client.getQueryData(KEY)).toEqual(active);
  });

  it('BLW-29 without an answer it ends in an error and leaves the view as it was', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    const { client, result } = opened({ returned: true });
    await waitFor(() => {
      expect(result.current).toBe('error');
    });
    expect(client.getQueryData(KEY)).toEqual(PAYING);
  });

  it('BLW-27 BLW-29 an unconfirmed answer replaces the view and ends in an error', async () => {
    const stored = { ...active, unconfirmed: true };
    holdPost('refresh', () => HttpResponse.json(stored)).release();
    const { client, result } = opened({ returned: true });
    await waitFor(() => {
      expect(result.current).toBe('error');
    });
    expect(client.getQueryData(KEY)).toEqual(stored);
  });

  it('BLW-5 sends nothing when the page was not opened from the payment pages', () => {
    const sent = vi.spyOn(window, 'fetch');
    const { result } = opened({ returned: false });
    expect(result.current).toBe('none');
    expect(sent).not.toHaveBeenCalled();
  });

  it('BLW-25 offline, the confirmation is asked at once and not held to be sent later', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    onlineManager.setOnline(false);
    opened({ returned: true });
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    post.release();
    onlineManager.setOnline(true);
  });
});
