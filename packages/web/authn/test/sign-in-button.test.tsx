import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInButton } from '../src/components/sign-in-button';

const social = vi.fn();
vi.mock('../src/auth-client', () => ({
  authClient: { signIn: { social: (...args: unknown[]) => social(...args) } },
}));

describe('SignInButton', () => {
  it('starts native GitHub sign-in with fixed destinations, once while in flight', async () => {
    social.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    render(<SignInButton />);
    const button = screen.getByRole('button', { name: /Continue with GitHub/i });
    await user.click(button);
    await user.click(button);
    expect(social).toHaveBeenCalledTimes(1);
    expect(social).toHaveBeenCalledWith({
      provider: 'github',
      callbackURL: '/account',
      errorCallbackURL: '/sign-in?error=signin',
    });
  });

  it('shows a retryable message when sign-in cannot start', async () => {
    social.mockResolvedValue({ data: null, error: { message: 'x' } });
    const user = userEvent.setup();
    render(<SignInButton />);
    await user.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not start');
    expect(screen.getByRole('button')).toBeEnabled();
  });
});
