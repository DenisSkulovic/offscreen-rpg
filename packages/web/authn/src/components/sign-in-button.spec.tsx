import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { SignInButton } from './sign-in-button';

const name = 'Continue with GitHub';

function signInButton() {
  return screen.getByRole('button', { name });
}

describe('SignInButton', () => {
  it('AW-1 AW-2 starts provider sign-in once while it is pending', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(<SignInButton destination="/home" />);
    const button = signInButton();
    await user.click(button);
    await user.click(button);
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await signIn.answer('accepted');
    expect(signIn.sent).toHaveLength(1);
    expect(signIn.sent[0]?.body).toEqual({
      provider: 'github',
      callbackURL: '/home',
      errorCallbackURL: '/sign-in?error=signin&returnTo=%2Fhome',
    });
  });

  it('AW-4 AW-5 returns to the destination it is given, also after a failed attempt', async () => {
    const signIn = authOperation('sign-in/social');
    render(<SignInButton destination="/stories?page=2" />);
    await userEvent.setup().click(signInButton());
    await waitFor(() => {
      expect(signIn.sent.map(({ body }) => body)).toEqual([
        {
          provider: 'github',
          callbackURL: '/stories?page=2',
          errorCallbackURL:
            '/sign-in?error=signin&returnTo=%2Fstories%3Fpage%3D2',
        },
      ]);
    });
  });

  it('AW-3 shows a retryable alert when sign-in cannot start', async () => {
    authOperation('sign-in/social', 'refused');
    const user = userEvent.setup();
    render(<SignInButton destination="/home" />);
    await user.click(signInButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(signInButton()).toBeEnabled();
  });

  it('AW-2 announces pending, keeps focus and calls once for click and keyboard', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(<SignInButton destination="/home" />);
    const button = signInButton();
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();
    await user.click(button);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await act(() => signIn.answer('accepted'));
    expect(signIn.sent).toHaveLength(1);
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('AW-3 recovers from refusal and a thrown error with an explicit retry', async () => {
    const signIn = authOperation('sign-in/social', 'refused', 'unreachable');
    const user = userEvent.setup();
    render(<SignInButton destination="/home" />);
    const button = signInButton();
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(button).toBeEnabled();
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(signIn.sent).toHaveLength(2);
    await user.click(button);
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(3);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
  });

  it('AW-14 keeps focus through a failure, and takes none that has moved on', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(
      <>
        <SignInButton destination="/home" />
        <input aria-label="other" />
      </>,
    );
    const button = signInButton();
    button.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await act(() => signIn.answer('refused'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(button).toHaveFocus();

    await user.keyboard('{Enter}');
    const other = screen.getByRole('textbox', { name: 'other' });
    other.focus();
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(2);
    });
    await act(() => signIn.answer('refused'));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(other).toHaveFocus();
  });

  it('AW-2 two activations in one turn start one sign-in', async () => {
    const signIn = authOperation('sign-in/social');
    render(<SignInButton destination="/home" />);
    const button = signInButton();
    // eslint-disable-next-line testing-library/no-unnecessary-act -- one `act` keeps React from rendering between the two clicks
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => {
      expect(signIn.sent.length).toBeGreaterThan(0);
    });
    await act(() => signIn.answer('accepted'));
    expect(signIn.sent).toHaveLength(1);
  });

  it.todo(
    'AW-14 sign-in and sign-out controls have 44 by 44 px targets (browser suite)',
  );
});
