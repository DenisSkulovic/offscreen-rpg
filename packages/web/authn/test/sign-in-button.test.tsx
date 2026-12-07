import { act, render, screen } from '@testing-library/react';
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
    const button = screen.getByRole('button', {
      name: /Continue with GitHub/i,
    });
    await user.click(button);
    await user.click(button);
    expect(social).toHaveBeenCalledTimes(1);
    expect(social).toHaveBeenCalledWith({
      provider: 'github',
      callbackURL: '/home',
      errorCallbackURL: '/sign-in?error=signin',
    });
  });

  const id = '0b9f3c1e-5a2d-4e7b-9c10-2f6a8d4b7e31';

  async function callbackFor(returnTo: string) {
    // Raw, so that percent-encoded input reaches the component as a browser would deliver it.
    window.history.replaceState(null, '', `/sign-in?returnTo=${returnTo}`);
    social.mockReset();
    social.mockReturnValue(new Promise(() => {}));
    render(<SignInButton />);
    await userEvent.setup().click(screen.getByRole('button'));
    window.history.replaceState(null, '', '/sign-in');
    return (social.mock.calls[0]?.[0] as { callbackURL: string }).callbackURL;
  }

  it.each([
    '/home',
    '/stories',
    '/stories/new',
    `/stories/launches/${id}`,
    `/stories/${id}`,
    `/stories/${id}/history`,
    `/stories/${id}/history/12`,
  ])('returns to the allowed path %s', async (path) => {
    expect(await callbackFor(path)).toBe(path);
  });

  it.each([
    '//evil',
    '/\\evil',
    '%2F%2Fevil',
    '%252F%252Fevil',
    'javascript:alert(1)',
    'https://evil.example/home',
    '/home/../account',
    '/home%0A',
    '/stories/not-a-uuid',
    `/stories/${id}/history/x`,
    '',
  ])('drops the return value %s', async (value) => {
    expect(await callbackFor(value)).toBe('/home');
  });

  it('shows a retryable message when sign-in cannot start', async () => {
    social.mockResolvedValue({ data: null, error: { message: 'x' } });
    const user = userEvent.setup();
    render(<SignInButton />);
    await user.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('announces pending, disables the control and calls once for click and keyboard', async () => {
    let settle: (value: unknown) => void = () => {};
    social.mockReset();
    social.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const user = userEvent.setup();
    render(<SignInButton />);
    const button = screen.getByRole('button', {
      name: /Continue with GitHub/i,
    });
    button.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
    expect(button).toBeDisabled();
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(social).toHaveBeenCalledTimes(1);
    await act(async () => settle({ data: {}, error: null }));
    expect(button).toBeDisabled();
  });

  it('recovers from refusal and a thrown error with an explicit retry', async () => {
    social.mockReset();
    social.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    social.mockRejectedValueOnce(new Error('network'));
    social.mockReturnValueOnce(new Promise(() => {}));
    const user = userEvent.setup();
    render(<SignInButton />);
    const button = screen.getByRole('button');
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(button).toBeEnabled();
    await user.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(social).toHaveBeenCalledTimes(2);
    await user.click(button);
    expect(social).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
  });

  it('restores focus after failure only when the action still owned it', async () => {
    let settle: (value: unknown) => void = () => {};
    social.mockReset();
    social.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    const user = userEvent.setup();
    render(
      <>
        <SignInButton />
        <input aria-label="other" />
      </>,
    );
    const button = screen.getByRole('button');
    button.focus();
    await user.keyboard('{Enter}');
    await act(async () => settle({ data: null, error: { message: 'x' } }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(button).toHaveFocus();

    social.mockReset();
    social.mockReturnValue(new Promise((resolve) => (settle = resolve)));
    await user.keyboard('{Enter}');
    const other = screen.getByLabelText('other');
    other.focus();
    await act(async () => settle({ data: null, error: { message: 'x' } }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(other).toHaveFocus();
  });
});
