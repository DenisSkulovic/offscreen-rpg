import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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

  it('AW-2 offers sign-in again when the browser brings the page back as it was left', async () => {
    const signIn = authOperation('sign-in/social', 'accepted', 'accepted');
    const result = signingIn();
    act(() => {
      result.current.signIn();
    });
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    showPage({ persisted: false });
    expect(result.current.status).toBe('pending');
    showPage({ persisted: true });
    expect(result.current.status).toBe('idle');
    act(() => {
      result.current.signIn();
    });
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(2);
    });
  });
});
