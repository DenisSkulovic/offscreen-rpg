import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  CHECKOUT_URL,
  holdPost,
  PORTAL_URL,
  refusal,
} from '../../test/fixtures/api';
import { scoped } from '../../test/fixtures/scope';
import { server } from '../../test/server';
import { useMembershipAction } from './use-membership-action';

const OWNER = 'owner-tag-1';

/** MSW cannot observe a navigation, so the browser's way out is replaced. */
const leaving = () =>
  vi.spyOn(window.location, 'assign').mockImplementation(() => undefined);

const live = () => scoped(new AbortController().signal);

/** In StrictMode, as in development, where React runs every effect twice. */
const action = () =>
  renderHook(() => useMembershipAction(OWNER), { wrapper: live() }).result;

describe('useMembershipAction', () => {
  it('BLW-4 stays busy and on the page until the address arrives, then leaves for it', async () => {
    const assign = leaving();
    const post = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    const result = action();
    act(() => {
      result.current.go('checkout');
    });
    await waitFor(() => {
      expect(result.current.busy).toBe(true);
    });
    await waitFor(() => {
      expect(post.owners).toEqual([OWNER]);
    });
    expect(assign).not.toHaveBeenCalled();
    post.release();
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(CHECKOUT_URL);
    });
    // Still busy: the page is being left, so no second request may start.
    expect(result.current.busy).toBe(true);
    expect(result.current.message).toBeNull();
  });

  it('BLW-4 a refusal is reported, and the next attempt starts without it', async () => {
    const assign = leaving();
    server.use(
      http.post('*/api/billing/portal', refusal(409, 'no_customer'), {
        once: true,
      }),
    );
    const result = action();
    act(() => {
      result.current.go('portal');
    });
    await waitFor(() => {
      expect(result.current.message).toBe(
        'There is no membership to manage yet.',
      );
    });
    expect(result.current.busy).toBe(false);
    expect(assign).not.toHaveBeenCalled();
    const post = holdPost('portal', () =>
      HttpResponse.json({ url: PORTAL_URL }),
    );
    act(() => {
      result.current.go('portal');
    });
    await waitFor(() => {
      expect(result.current.message).toBeNull();
    });
    post.release();
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(PORTAL_URL);
    });
  });

  it('BLW-4 an answer that comes after the participant left the page takes them nowhere', async () => {
    const assign = leaving();
    const late = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    const left = renderHook(() => useMembershipAction(OWNER), {
      wrapper: live(),
    });
    act(() => {
      left.result.current.go('checkout');
    });
    await waitFor(() => {
      expect(late.owners).toHaveLength(1);
    });
    left.unmount();
    late.release();
    // Asked later and answered later: when this one leaves, the late answer has been handled too.
    holdPost('portal', () => HttpResponse.json({ url: PORTAL_URL })).release();
    const result = action();
    act(() => {
      result.current.go('portal');
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(PORTAL_URL);
    });
    expect(assign).not.toHaveBeenCalledWith(CHECKOUT_URL);
  });

  it.each([
    ['no answer', () => HttpResponse.error()],
    [
      'an address that is not https',
      () => HttpResponse.json({ url: 'http://checkout.stripe.com/c/pay/x' }),
    ],
  ])('BLW-4 %s: the page stays and says so', async (_name, answer) => {
    const assign = leaving();
    server.use(http.post('*/api/billing/checkout', answer));
    const result = action();
    act(() => {
      result.current.go('checkout');
    });
    await waitFor(() => {
      expect(result.current.message).toBe('Something went wrong. Try again.');
    });
    expect(result.current.busy).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('BLW-4 a scope that ends cancels the request, and the page stays', async () => {
    const assign = leaving();
    const post = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    const scope = new AbortController();
    const { result } = renderHook(() => useMembershipAction(OWNER), {
      wrapper: scoped(scope.signal),
    });
    act(() => {
      result.current.go('checkout');
    });
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    scope.abort();
    await waitFor(() => {
      expect(result.current.busy).toBe(false);
    });
    expect(assign).not.toHaveBeenCalled();
    post.release();
  });

  it('BLW-4 two activations in the same tick send one request', async () => {
    const assign = leaving();
    const post = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    const result = action();
    act(() => {
      result.current.go('checkout');
      result.current.go('checkout');
    });
    post.release();
    await waitFor(() => {
      expect(assign).toHaveBeenCalled();
    });
    expect(post.owners).toHaveLength(1);
  });

  it('BLW-4 offline, the request is made at once and not held to be sent later', async () => {
    leaving();
    const post = holdPost('checkout', () =>
      HttpResponse.json({ url: CHECKOUT_URL }),
    );
    onlineManager.setOnline(false);
    const result = action();
    act(() => {
      result.current.go('checkout');
    });
    await waitFor(() => {
      expect(post.owners).toHaveLength(1);
    });
    post.release();
    onlineManager.setOnline(true);
  });
});
