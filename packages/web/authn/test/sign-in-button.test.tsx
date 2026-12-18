import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SignInButton } from '../src/components/sign-in-button';

const social = vi.fn();
vi.mock('../src/auth-client', () => ({
  authClient: {
    signIn: {
      social: (...args: unknown[]): ReturnType<typeof social> =>
        social(...args),
    },
  },
}));

describe('SignInButton', () => {
  it('AW-1 AW-2 starts provider sign-in once while it is pending', async () => {
    social.mockReturnValue(
      new Promise(() => {
        void 0;
      }),
    );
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

  function firstCallString(field: string): string {
    const arg: unknown = social.mock.calls[0]?.[0];
    const value: unknown =
      typeof arg === 'object' && arg !== null
        ? Reflect.get(arg, field)
        : undefined;
    if (typeof value !== 'string') {
      throw new Error(`social sign-in was not called with a string ${field}`);
    }
    return value;
  }

  const id = '0b9f3c1e-5a2d-4e7b-9c10-2f6a8d4b7e31';

  async function callbackFor(returnTo: string) {
    // Raw, so that percent-encoded input reaches the component as a browser would deliver it.
    window.history.replaceState(null, '', `/sign-in?returnTo=${returnTo}`);
    social.mockReset();
    social.mockReturnValue(
      new Promise(() => {
        void 0;
      }),
    );
    render(<SignInButton />);
    await userEvent.setup().click(screen.getByRole('button'));
    window.history.replaceState(null, '', '/sign-in');
    return firstCallString('callbackURL');
  }

  it.each([
    '/home',
    '/stories',
    '/stories/new',
    `/stories/launches/${id}`,
    `/stories/${id}`,
    `/stories/${id}/history`,
    `/stories/${id}/history/12`,
  ])('AW-5 returns to the own-origin path %s', async (path) => {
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
    '/./home',
    '/a\\..\\..\\\\evil',
    '/a%5C..%5C..%5C%5Cevil',
    '/home%0A',
    '',
  ])('AW-5 drops the return value %s', async (value) => {
    expect(await callbackFor(value)).toBe('/home');
  });

  it('AW-5 keeps the query of an own-origin destination', async () => {
    expect(await callbackFor('/stories?page=2')).toBe('/stories?page=2');
  });

  it.each(['/%E0%A4%A', `/%${'25'.repeat(8)}41`])(
    'AW-5 drops %s, which cannot be decoded or keeps changing',
    async (value) => {
      expect(await callbackFor(value)).toBe('/home');
    },
  );

  it.each(['/%252e%252e/evil', '/%2F%2Fevil'])(
    'AW-5 drops %s, which escapes only after more decoding',
    async (value) => {
      expect(await callbackFor(value)).toBe('/home');
    },
  );

  it.each(['/account', `/stories/${id}/archive`, '/stories/not-a-uuid'])(
    'AW-5 returns to any own-origin page such as %s',
    async (path) => {
      expect(await callbackFor(path)).toBe(path);
    },
  );

  it('AW-4 a failed provider sign-in keeps the return destination', async () => {
    window.history.replaceState(null, '', `/sign-in?returnTo=/stories/${id}`);
    social.mockReset();
    social.mockReturnValue(
      new Promise(() => {
        void 0;
      }),
    );
    render(<SignInButton />);
    await userEvent.setup().click(screen.getByRole('button'));
    window.history.replaceState(null, '', '/sign-in');
    const errorCallbackUrl = firstCallString('errorCallbackURL');
    const url = new URL(errorCallbackUrl, 'https://web.test');
    expect(url.pathname).toBe('/sign-in');
    expect(url.searchParams.get('error')).toBe('signin');
    expect(url.searchParams.get('returnTo')).toBe(`/stories/${id}`);
  });

  it('AW-3 shows a retryable alert when sign-in cannot start', async () => {
    social.mockResolvedValue({ data: null, error: { message: 'x' } });
    const user = userEvent.setup();
    render(<SignInButton />);
    await user.click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not start',
    );
    expect(screen.getByRole('button')).toBeEnabled();
  });

  it('AW-2 announces pending and calls once for click and keyboard', async () => {
    let settle: (value: unknown) => void = () => {
      void 0;
    };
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
    await act(async () => {
      await Promise.resolve();
      settle({ data: {}, error: null });
    });
    expect(button).toBeDisabled();
  });

  it('AW-3 recovers from refusal and a thrown error with an explicit retry', async () => {
    social.mockReset();
    social.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    social.mockRejectedValueOnce(new Error('network'));
    social.mockReturnValueOnce(
      new Promise(() => {
        void 0;
      }),
    );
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

  it('AW-14 restores focus after failure only when the action still owned it', async () => {
    let settle: (value: unknown) => void = () => {
      void 0;
    };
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
    await act(async () => {
      await Promise.resolve();
      settle({ data: null, error: { message: 'x' } });
    });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(button).toHaveFocus();

    social.mockReset();
    social.mockReturnValue(new Promise((resolve) => (settle = resolve)));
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

  it('AW-2 two activations in one turn start one sign-in', () => {
    social.mockReset();
    social.mockReturnValue(
      new Promise(() => {
        void 0;
      }),
    );
    render(<SignInButton />);
    const button = screen.getByRole('button');
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(social).toHaveBeenCalledTimes(1);
  });
});
