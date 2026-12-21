import { existsSync } from 'node:fs';
import path from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GlobalError from '../../app/global-error';
import RootError from '../../app/error';
import NotFound from '../../app/not-found';
import HomePage from '../../app/page';
import SignInPage from '../../app/sign-in/page';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

const ownerTag = `v1.player.${'a'.repeat(64)}`;
const signedIn = () =>
  new Response(
    JSON.stringify({ id: 'u1', name: 'N', email: 'n@example.com', ownerTag }),
    { status: 200 },
  );
const signedOut = () => new Response(null, { status: 401 });
const outage = () => new Response(null, { status: 503 });

function session(answer: () => Response) {
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(answer())),
  );
}

describe('public pages', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-59 the landing page offers sign-in to a visitor who is not signed in, even when the session cannot be read', async () => {
    for (const answer of [signedOut, outage]) {
      session(answer);
      render(await HomePage());
      expect(
        screen.getByRole('heading', { name: 'Storyhand' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        '/sign-in',
      );
      expect(screen.queryByRole('link', { name: 'Your stories' })).toBeNull();
      cleanup();
    }
  });

  it('WEB-59 the landing page offers a signed-in participant their stories and does not redirect', async () => {
    session(signedIn);
    render(await HomePage());
    expect(screen.getByRole('link', { name: 'Your stories' })).toHaveAttribute(
      'href',
      '/home',
    );
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  it('WEB-3 the not-found page links home', () => {
    render(<NotFound />);
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('WEB-58 the sign-in page sends a signed-in visitor on to an accepted return destination, else home', async () => {
    session(signedIn);
    await expect(
      SignInPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow('NEXT_REDIRECT /home');
    await expect(
      SignInPage({
        searchParams: Promise.resolve({ returnTo: '/stories/s1?view=journal' }),
      }),
    ).rejects.toThrow('NEXT_REDIRECT /stories/s1?view=journal');
    for (const foreign of [
      'https://example.com/',
      '//example.com',
      '/a/../b',
    ]) {
      await expect(
        SignInPage({ searchParams: Promise.resolve({ returnTo: foreign }) }),
      ).rejects.toThrow('NEXT_REDIRECT /home');
    }
  });

  it('WEB-58 the sign-in page renders the sign-in screen when signed out or when the session cannot be read', async () => {
    for (const answer of [signedOut, outage]) {
      session(answer);
      render(await SignInPage({ searchParams: Promise.resolve({}) }));
      expect(
        screen.getByRole('heading', { name: 'Sign in' }),
      ).toBeInTheDocument();
      cleanup();
    }
  });

  it('WEB-15 mounts the sign-in screen and flags only the exact error value', async () => {
    session(signedOut);
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'signin' }) }),
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'other' }) }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('WEB-30 retries from the root error page with one reset call', async () => {
    const reset = vi.fn();
    render(<RootError error={new Error('test')} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('WEB-28 shows the error reference and nothing from the error itself', () => {
    const error = Object.assign(new Error('secret detail'), {
      digest: '1234567890',
    });
    render(<RootError error={error} reset={vi.fn()} />);
    expect(screen.queryByText(/secret detail/)).toBeNull();
    expect(screen.getByText(/1234567890/)).toBeInTheDocument();
  });

  it('WEB-29 a failing root layout still gets an error page with retry', async () => {
    const file = path.resolve(__dirname, '../../app/global-error.tsx');
    expect(existsSync(file)).toBe(true);
    const reset = vi.fn();
    render(<GlobalError error={new Error('x')} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
