import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { restoration } from '../../test/fixtures/restoration-api';
import { Scoped } from '../../test/fixtures/scope';
import { currentUser } from '../../test/fixtures/users';
import { useRestoreAccount } from './use-restore-account';

function mount() {
  const replace = vi.fn();
  vi.stubGlobal('location', {
    replace,
    origin: window.location.origin,
    href: window.location.href,
  });
  const view = renderHook(() => useRestoreAccount(), { wrapper: Scoped });
  return { ...view, replace };
}

describe('useRestoreAccount', () => {
  it('AW-43 sends one restoration with the owner tag and leaves for home once confirmed', async () => {
    const api = restoration();
    const { result, replace } = mount();
    act(() => {
      result.current.restore();
      result.current.restore();
    });
    await waitFor(() => {
      expect(api.owners).toEqual([currentUser().ownerTag]);
      expect(result.current.status).toBe('pending');
    });
    expect(replace).not.toHaveBeenCalled();
    await act(() => api.answer('restored'));
    await waitFor(() => {
      expect(replace).toHaveBeenCalledExactlyOnceWith('/home');
    });
    expect(result.current.status).toBe('pending');
  });

  it.each(['failed', 'unreachable'] as const)(
    'AW-43 an unconfirmed restoration (%s) stays and can be sent again',
    async (answer) => {
      const api = restoration(answer, 'restored');
      const { result, replace } = mount();
      act(() => {
        result.current.restore();
      });
      await waitFor(() => {
        expect(result.current.status).toBe('failed');
      });
      expect(replace).not.toHaveBeenCalled();
      act(() => {
        result.current.restore();
      });
      await waitFor(() => {
        expect(replace).toHaveBeenCalledExactlyOnceWith('/home');
      });
      expect(api.owners).toHaveLength(2);
    },
  );

  it('AW-43 tells that the time to restore has passed', async () => {
    restoration('expired');
    const { result, replace } = mount();
    act(() => {
      result.current.restore();
    });
    await waitFor(() => {
      expect(result.current.status).toBe('expired');
    });
    expect(replace).not.toHaveBeenCalled();
  });
});
