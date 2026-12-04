import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignOutButton } from '../src/components/sign-out-button';

const signOut = vi.fn();
vi.mock('../src/auth-client', () => ({
  authClient: { signOut: (...args: unknown[]) => signOut(...args) },
}));

describe('SignOutButton', () => {
  it('leaves for /sign-in only after the server confirms sign-out', async () => {
    signOut.mockResolvedValue({ data: { success: true }, error: null });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    await user.click(screen.getByRole('button', { name: /^Sign out$/i }));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/sign-in');
    vi.unstubAllGlobals();
  });

  it('stays on the page with a retryable message when sign-out fails', async () => {
    signOut.mockResolvedValue({ data: null, error: { message: 'x' } });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    await user.click(screen.getByRole('button', { name: /^Sign out$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be completed');
    expect(assign).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
