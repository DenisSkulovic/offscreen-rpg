import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  outage,
  session,
  signedIn,
  signedOut,
} from '../../test/fixtures/session-answers';
import SignInPage from './page';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

describe('sign-in page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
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
      const { unmount } = render(
        await SignInPage({ searchParams: Promise.resolve({}) }),
      );
      expect(
        screen.getByRole('heading', { name: 'Sign in' }),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it('WEB-15 mounts the sign-in screen and flags only the exact error value', async () => {
    session(signedOut);
    const { rerender } = render(
      await SignInPage({ searchParams: Promise.resolve({}) }),
    );
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(
      await SignInPage({ searchParams: Promise.resolve({ error: 'signin' }) }),
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(
      await SignInPage({ searchParams: Promise.resolve({ error: 'other' }) }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
