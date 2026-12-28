import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { showPage } from '../../test/fixtures/page-show';
import { PAGE_SCOPE } from '../../test/fixtures/scope';
import { scopedQueryClient } from '../testing';
import { ScopeContext } from './use-page-scope';
import { useSignOut } from './use-sign-out';

const assign = vi.fn();
const reload = vi.fn();
// A test document can neither leave nor reload; the setup removes the stub.
beforeEach(() => {
  vi.stubGlobal('location', { assign, reload });
});

function signingOut(scope?: AbortSignal) {
  const client = scopedQueryClient(scope);
  return renderHook(() => useSignOut(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(
        QueryClientProvider,
        { client },
        createElement(ScopeContext, { value: PAGE_SCOPE }, children),
      ),
  });
}

describe('useSignOut', () => {
  it('AW-6 AW-8 two activations in one turn send one request, and the page is left once it is confirmed', async () => {
    const signOut = authOperation('sign-out');
    const { result } = signingOut();
    act(() => {
      result.current.signOut();
      result.current.signOut();
    });
    await waitFor(() => {
      expect(signOut.sent.length).toBeGreaterThan(0);
    });
    expect(result.current.status).toBe('pending');
    expect(assign).not.toHaveBeenCalled();
    await act(() => signOut.answer('accepted'));
    expect(assign.mock.calls).toEqual([['/sign-in']]);
    act(() => {
      result.current.signOut();
    });
    expect(result.current.status).toBe('pending');
    expect(signOut.sent).toHaveLength(1);
  });

  it('AW-7 a refusal and a lost connection stay on the page, and it can be asked again', async () => {
    const signOut = authOperation('sign-out', 'refused', 'unreachable');
    const { result } = signingOut();
    for (const attempt of [1, 2]) {
      act(() => {
        result.current.signOut();
      });
      await waitFor(() => {
        expect(signOut.sent).toHaveLength(attempt);
        expect(result.current.status).toBe('failed');
      });
    }
    expect(assign).not.toHaveBeenCalled();
  });

  it('AW-6 AW-32 leaves also when the person has gone to another page meanwhile, which reloads when it is brought back', async () => {
    const signOut = authOperation('sign-out');
    const { result, unmount } = signingOut();
    act(() => {
      result.current.signOut();
    });
    await waitFor(() => {
      expect(signOut.sent).toHaveLength(1);
    });
    unmount();
    await signOut.answer('accepted');
    expect(assign).toHaveBeenCalledWith('/sign-in');
    showPage({ persisted: false });
    expect(reload).not.toHaveBeenCalled();
    showPage({ persisted: true });
    expect(reload).toHaveBeenCalled();
  });

  it('AW-23 leaves nothing in the storage of the browser', async () => {
    localStorage.clear();
    const signOut = authOperation('sign-out', 'accepted');
    const { result } = signingOut();
    act(() => {
      result.current.signOut();
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/sign-in');
    });
    expect(signOut.sent).toHaveLength(1);
    const kept = Object.keys(localStorage);
    localStorage.clear();
    expect(kept).toEqual([]);
  });

  it('AW-19 the end of the scope cancels it, and nothing leaves', async () => {
    const signOut = authOperation('sign-out');
    const scope = new AbortController();
    const { result } = signingOut(scope.signal);
    act(() => {
      result.current.signOut();
    });
    await waitFor(() => {
      expect(signOut.sent).toHaveLength(1);
    });
    act(() => {
      scope.abort();
    });
    await waitFor(() => {
      expect(result.current.status).toBe('failed');
    });
    await signOut.answer('accepted');
    expect(assign).not.toHaveBeenCalled();
  });
});
