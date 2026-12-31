import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closed,
  closureRead,
  notClosed,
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

/** The page's props for this query, as Next passes them. */
const query = (searchParams: Record<string, string | string[]>) => ({
  params: Promise.resolve({}),
  searchParams: Promise.resolve(searchParams),
});

describe('sign-in page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-58 the sign-in page sends a signed-in visitor on to an accepted return destination, else home', async () => {
    session(signedIn);
    await expect(SignInPage(query({}))).rejects.toThrow('NEXT_REDIRECT /home');
    await expect(
      SignInPage(query({ returnTo: '/stories/s1?view=journal' })),
    ).rejects.toThrow('NEXT_REDIRECT /stories/s1?view=journal');
    for (const foreign of [
      'https://example.com/',
      '//example.com',
      '/a/../b',
    ]) {
      await expect(SignInPage(query({ returnTo: foreign }))).rejects.toThrow(
        'NEXT_REDIRECT /home',
      );
    }
  });

  it('WEB-58 a return destination given twice counts as none', async () => {
    session(signedIn);
    await expect(
      SignInPage(query({ returnTo: ['/stories', '/account'] })),
    ).rejects.toThrow('NEXT_REDIRECT /home');
  });

  it('WEB-58 the sign-in page renders the sign-in screen when signed out or when the session cannot be read', async () => {
    for (const answer of [signedOut, outage]) {
      session(answer);
      const { unmount } = render(await SignInPage(query({})));
      expect(
        screen.getByRole('heading', { name: 'Sign in' }),
      ).toBeInTheDocument();
      unmount();
    }
  });

  it('WEB-15 mounts the sign-in screen and flags only the exact error value', async () => {
    session(signedOut);
    const { rerender } = render(await SignInPage(query({})));
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(await SignInPage(query({ error: 'signin' })));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(await SignInPage(query({ error: 'other' })));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('WEB-84 leads the session of a closed account to restoring, and nobody else', async () => {
    closureRead(closed);
    await expect(SignInPage(query({ returnTo: '/stories' }))).rejects.toThrow(
      'NEXT_REDIRECT /restore-account',
    );
    for (const answer of [notClosed, signedOut, outage]) {
      closureRead(answer);
      const { unmount } = render(await SignInPage(query({})));
      expect(
        screen.getByRole('heading', { name: 'Sign in' }),
      ).toBeInTheDocument();
      unmount();
    }
  });
});
