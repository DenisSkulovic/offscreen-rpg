import { onlineManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { holdPost } from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { active, view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { useRefreshOnReturn } from './use-refresh-on-return';

const OWNER = 'owner-tag-1';
const pending = view({ checkoutInProgress: true });
const live = () => scoped(new AbortController().signal);

describe('useRefreshOnReturn', () => {
  it('BLW-5 asks once, also under StrictMode, and keeps the old view until the answer', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    const { result, rerender } = renderHook(
      () => useRefreshOnReturn(OWNER, pending, true),
      { wrapper: live() },
    );
    expect(result.current.confirming).toBe(true);
    expect(result.current.view).toEqual(pending);
    await waitFor(() => {
      expect(post.owners).toEqual([OWNER]);
    });
    rerender();
    post.release();
    await waitFor(() => {
      expect(result.current.confirming).toBe(false);
    });
    expect(result.current.view).toEqual(active);
    expect(result.current.message).toBeNull();
    expect(post.owners).toEqual([OWNER]);
  });

  it('BLW-5 an unconfirmed return says so and leaves the view as it was', async () => {
    server.use(http.post('*/api/billing/refresh', () => HttpResponse.error()));
    const { result } = renderHook(
      () => useRefreshOnReturn(OWNER, pending, true),
      { wrapper: live() },
    );
    await waitFor(() => {
      expect(result.current.confirming).toBe(false);
    });
    expect(result.current.message).toBe(
      'We could not confirm your membership yet. Reload the page in a moment.',
    );
    expect(result.current.view).toEqual(pending);
  });

  it.each([
    ['the page was not opened from Checkout', pending, false],
    ['there is no view to confirm', null, true],
  ])('BLW-5 sends nothing when %s', (_name, initial, returned) => {
    const sent = vi.spyOn(window, 'fetch');
    const { result } = renderHook(
      () => useRefreshOnReturn(OWNER, initial, returned),
      { wrapper: live() },
    );
    expect(result.current.confirming).toBe(false);
    expect(sent).not.toHaveBeenCalled();
  });

  it('BLW-4 BLW-5 offline, the confirmation is asked at once and not held to be sent later', async () => {
    const post = holdPost('refresh', () => HttpResponse.json(active));
    onlineManager.setOnline(false);
    renderHook(() => useRefreshOnReturn(OWNER, pending, true), {
      wrapper: live(),
    });
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    post.release();
    onlineManager.setOnline(true);
  });
});
