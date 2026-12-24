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

const id = '0b9f3c1e-5a2d-4e7b-9c10-2f6a8d4b7e31';
const name = 'Continue with GitHub';

function signInButton() {
  return screen.getByRole('button', { name });
}

/** The body asked of the server by a sign-in from the sign-in page with this raw query value. */
async function askedFor(returnTo: string) {
  // Raw, so that percent-encoded input reaches the component as a browser would deliver it.
  window.history.replaceState(null, '', `/sign-in?returnTo=${returnTo}`);
  const signIn = authOperation('sign-in/social');
  render(<SignInButton />);
  await userEvent.setup().click(signInButton());
  await waitFor(() => {
    expect(signIn.sent).toHaveLength(1);
  });
  return signIn.sent[0]?.body;
}

describe('SignInButton', () => {
  it('AW-1 AW-2 starts provider sign-in once while it is pending', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(<SignInButton />);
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
      errorCallbackURL: '/sign-in?error=signin',
    });
  });

  it.each([`/stories/${id}/history/12`, '/stories?page=2'])(
    'AW-5 asks to return to the accepted destination %s',
    async (path) => {
      expect(await askedFor(path)).toMatchObject({ callbackURL: path });
    },
  );

  it.each(['//evil', '%252F%252Fevil', ''])(
    'AW-5 asks to return home instead of to the dropped value %s',
    async (value) => {
      expect(await askedFor(value)).toEqual({
        provider: 'github',
        callbackURL: '/home',
        errorCallbackURL: '/sign-in?error=signin',
      });
    },
  );

  it('AW-4 a failed provider sign-in keeps the return destination', async () => {
    const body = await askedFor(`/stories/${id}`);
    const failurePage: unknown = Reflect.get(Object(body), 'errorCallbackURL');
    const url = new URL(String(failurePage), 'https://web.test');
    expect(url.pathname).toBe('/sign-in');
    expect(url.searchParams.get('error')).toBe('signin');
    expect(url.searchParams.get('returnTo')).toBe(`/stories/${id}`);
  });

  it('AW-3 shows a retryable alert when sign-in cannot start', async () => {
    authOperation('sign-in/social', 'refused');
    const user = userEvent.setup();
    render(<SignInButton />);
    await user.click(signInButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(signInButton()).toBeEnabled();
  });

  it('AW-2 announces pending and calls once for click and keyboard', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(<SignInButton />);
    const button = signInButton();
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
    expect(button).toBeDisabled();
    await user.click(button);
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(signIn.sent).toHaveLength(1);
    });
    await act(() => signIn.answer('accepted'));
    expect(signIn.sent).toHaveLength(1);
    expect(button).toBeDisabled();
  });

  it('AW-3 recovers from refusal and a thrown error with an explicit retry', async () => {
    const signIn = authOperation('sign-in/social', 'refused', 'unreachable');
    const user = userEvent.setup();
    render(<SignInButton />);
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

  it('AW-14 restores focus after failure only when the action still owned it', async () => {
    const signIn = authOperation('sign-in/social');
    const user = userEvent.setup();
    render(
      <>
        <SignInButton />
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
    render(<SignInButton />);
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
