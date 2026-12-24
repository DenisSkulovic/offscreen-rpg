import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { Scoped } from '../../test/fixtures/scope';
import { SignOutButton } from './sign-out-button';

describe('SignOutButton', () => {
  it('AW-7 AW-8 says that it is signing out, and that it could not be confirmed', async () => {
    const signOut = authOperation('sign-out');
    render(<SignOutButton />, { wrapper: Scoped });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
      expect(signOut.sent).toHaveLength(1);
    });
    await act(() => signOut.answer('refused'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign-out could not be confirmed, so you may still be signed in.',
    );
  });
});
