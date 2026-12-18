import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignOutButton } from '../src/components/sign-out-button';

const signOut = vi.fn();
vi.mock('../src/auth-client', () => ({
  authClient: {
    signOut: (...args: unknown[]): ReturnType<typeof signOut> =>
      signOut(...args),
  },
}));

describe('SignOutButton', () => {
  it('AW-6 leaves for /sign-in only after the server confirms sign-out', async () => {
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

  it('AW-7 stays signed in with a retryable alert when sign-out fails', async () => {
    signOut.mockResolvedValue({ data: null, error: { message: 'x' } });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    await user.click(screen.getByRole('button', { name: /^Sign out$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be completed',
    );
    expect(assign).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('AW-6 AW-8 navigates once and only after a deferred sign-out resolves', async () => {
    let settle: (value: unknown) => void = () => {
      void 0;
    };
    signOut.mockReset();
    signOut.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    const button = screen.getByRole('button', { name: /^Sign out$/i });
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
    expect(button).toBeDisabled();
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    await act(async () => {
      await Promise.resolve();
      settle({ data: { success: true }, error: null });
    });
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/sign-in');
    vi.unstubAllGlobals();
  });

  it('AW-7 never navigates on refusal or throw and allows an explicit retry', async () => {
    signOut.mockReset();
    signOut.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    signOut.mockRejectedValueOnce(new Error('network'));
    signOut.mockResolvedValueOnce({ data: { success: true }, error: null });
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    const user = userEvent.setup();
    render(<SignOutButton />);
    const button = screen.getByRole('button');
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be completed',
    );
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be completed',
    );
    expect(assign).not.toHaveBeenCalled();
    await user.click(button);
    expect(signOut).toHaveBeenCalledTimes(3);
    expect(assign).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('AW-14 restores focus after failure only when the action still owned it', async () => {
    let settle: (value: unknown) => void = () => {
      void 0;
    };
    signOut.mockReset();
    signOut.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const user = userEvent.setup();
    render(
      <>
        <SignOutButton />
        <input aria-label="other" />
      </>,
    );
    const button = screen.getByRole('button');
    button.focus();
    await user.keyboard('{Enter}');
    await act(async () => {
      await Promise.resolve();
      settle({ data: null, error: { message: 'x' } });
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(button).toHaveFocus();

    signOut.mockReset();
    signOut.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await user.keyboard('{Enter}');
    const other = screen.getByLabelText('other');
    other.focus();
    await act(async () => {
      await Promise.resolve();
      settle({ data: null, error: { message: 'x' } });
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(other).toHaveFocus();
  });
});
