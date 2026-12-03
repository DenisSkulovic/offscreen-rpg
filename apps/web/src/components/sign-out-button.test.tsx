import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignOutButton } from './sign-out-button';

const signOut = vi.fn();

vi.mock('@/src/lib/auth-client', () => ({
  authClient: { signOut: (...args: unknown[]) => signOut(...args) },
}));

describe('SignOutButton', () => {
  it('invokes native Better Auth signOut', async () => {
    signOut.mockResolvedValue({ data: {}, error: null });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    await user.click(screen.getByRole('button', { name: /^Sign out$/i }));
    expect(signOut).toHaveBeenCalled();
    assign.mockRestore();
  });
});