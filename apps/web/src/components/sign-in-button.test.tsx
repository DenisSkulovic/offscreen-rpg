import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInButton } from './sign-in-button';

const signInSocial = vi.fn();

vi.mock('@/src/lib/auth-client', () => ({
  authClient: {
    signIn: { social: (...args: unknown[]) => signInSocial(...args) },
  },
}));

describe('SignInButton', () => {
  it('invokes native Better Auth social sign-in with fixed destinations', async () => {
    signInSocial.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    render(<SignInButton />);
    await user.click(screen.getByRole('button', { name: /Continue with GitHub/i }));
    expect(signInSocial).toHaveBeenCalledWith({
      provider: 'github',
      callbackURL: '/stories',
      errorCallbackURL: '/sign-in?error=signin',
    });
  });
});