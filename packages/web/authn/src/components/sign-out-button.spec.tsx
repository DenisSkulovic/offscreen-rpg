import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { Scoped } from '../../test/fixtures/scope';
import { SignOutButton } from './sign-out-button';

function signOutButton() {
  return screen.getByRole('button', { name: 'Sign out' });
}

/** Leaving is a full document load, which the test document cannot follow. */
function stubLeaving() {
  const assign = vi.fn();
  vi.stubGlobal('location', { assign });
  return assign;
}

describe('SignOutButton', () => {
  it('AW-6 leaves for /sign-in only after the server confirms sign-out', async () => {
    const signOut = authOperation('sign-out', 'accepted');
    const assign = stubLeaving();
    const user = userEvent.setup();
    render(<SignOutButton />, { wrapper: Scoped });
    await user.click(signOutButton());
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/sign-in');
    });
    expect(signOut.sent).toHaveLength(1);
  });

  it('AW-7 stays signed in with a retryable alert when sign-out fails', async () => {
    authOperation('sign-out', 'refused');
    const assign = stubLeaving();
    const user = userEvent.setup();
    render(<SignOutButton />, { wrapper: Scoped });
    await user.click(signOutButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be confirmed',
    );
    expect(assign).not.toHaveBeenCalled();
    expect(signOutButton()).toBeEnabled();
  });

  it('AW-6 AW-8 navigates once and only after a deferred sign-out resolves', async () => {
    const signOut = authOperation('sign-out');
    const assign = stubLeaving();
    const user = userEvent.setup();
    render(<SignOutButton />, { wrapper: Scoped });
    const button = signOutButton();
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    await user.click(button);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(signOut.sent).toHaveLength(1);
    });
    expect(assign).not.toHaveBeenCalled();
    await act(() => signOut.answer('accepted'));
    expect(signOut.sent).toHaveLength(1);
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/sign-in');
  });

  it('AW-7 never navigates on refusal or throw and allows an explicit retry', async () => {
    const signOut = authOperation(
      'sign-out',
      'refused',
      'unreachable',
      'accepted',
    );
    const assign = stubLeaving();
    const user = userEvent.setup();
    render(<SignOutButton />, { wrapper: Scoped });
    const button = signOutButton();
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be confirmed',
    );
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be confirmed',
    );
    expect(assign).not.toHaveBeenCalled();
    await user.click(button);
    await waitFor(() => {
      expect(assign).toHaveBeenCalledTimes(1);
    });
    expect(signOut.sent).toHaveLength(3);
  });

  it('AW-14 keeps focus through a failure, and takes none that has moved on', async () => {
    const signOut = authOperation('sign-out');
    const user = userEvent.setup();
    render(
      <>
        <SignOutButton />
        <input aria-label="other" />
      </>,
      { wrapper: Scoped },
    );
    const button = signOutButton();
    button.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(signOut.sent).toHaveLength(1);
    });
    await act(() => signOut.answer('refused'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');
    const other = screen.getByRole('textbox', { name: 'other' });
    other.focus();
    await waitFor(() => {
      expect(signOut.sent).toHaveLength(2);
    });
    await act(() => signOut.answer('refused'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(other).toHaveFocus();
  });
});
