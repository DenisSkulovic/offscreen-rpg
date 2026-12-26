import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { showPage } from '../../test/fixtures/page-show';
import { useSignIn } from './use-sign-in';

const signingIn = () => renderHook(() => useSignIn('/home')).result;

describe('useSignIn', () => {
  it('AW-2 two activations in one turn start one sign-in, which stays pending once the browser leaves', async () => {
    const signIn = authOperation('sign-in/social');
    const result = signingIn();
    act(() => {
      result.current.signIn();
      result.current.signIn();
    });
    expect(result.current.status).toBe('pending');
    await waitFor(() => {
      expect(signIn.sent.length).toBeGreaterThan(0);
    });
    await act(() => signIn.answer('accepted'));
    act(() => {
      result.current.signIn();
    });
    expect(result.current.status).toBe('pending');
    expect(signIn.sent).toHaveLength(1);
  });

  it('AW-3 reports a refusal and a lost connection, and starts again when asked', async () => {
    const signIn = authOperation('sign-in/social', 'refused', 'unreachable');
    const result = signingIn();
    for (const attempt of [1, 2]) {
      act(() => {
        result.current.signIn();
      });
      expect(result.current.status).toBe('pending');
      await waitFor(() => {
        expect(result.current.status).toBe('failed');
      });
      expect(signIn.sent).toHaveLength(attempt);
    }
  });

  it('AW-32 the page reloads when the browser brings it back as it was left', async () => {
    const reload = vi
      .spyOn(window.location, 'reload')
      .mockImplementation(() => undefined);
    const signIn = authOperation('sign-in/social');
    const result = signingIn();
    act(() => {
      result.current.signIn();
    });
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await act(() => signIn.answer('accepted'));
    showPage({ persisted: false });
    expect(reload).not.toHaveBeenCalled();
    showPage({ persisted: true });
    expect(reload).toHaveBeenCalled();
  });
});
