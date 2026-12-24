import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { SignInButton } from './sign-in-button';

describe('SignInButton', () => {
  it('AW-2 AW-3 says that GitHub is opening, and that sign-in could not start', async () => {
    const signIn = authOperation('sign-in/social');
    render(<SignInButton destination="/home" />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Continue with GitHub' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await act(() => signIn.answer('refused'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign-in could not start. Please try again.',
    );
  });

  it.todo(
    'AW-14 sign-in and sign-out controls have 44 by 44 px targets (browser suite)',
  );
});
