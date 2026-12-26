import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  outage,
  session,
  signedIn,
  signedOut,
} from '../test/fixtures/session-answers';
import HomePage, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));

describe('landing page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-59 the landing page offers sign-in to a visitor who is not signed in, even when the session cannot be read', async () => {
    for (const answer of [signedOut, outage]) {
      session(answer);
      const { unmount } = render(await HomePage());
      expect(
        screen.getByRole('heading', { name: 'Storyhand' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        '/sign-in',
      );
      expect(
        screen.queryByRole('link', { name: 'Your stories' }),
      ).not.toBeInTheDocument();
      unmount();
    }
  });

  it('WEB-82 has one main region and one level-one heading', async () => {
    session(signedOut);
    render(await HomePage());
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('WEB-32 its title names Storyhand without the template', () => {
    expect(metadata.title).toEqual({ absolute: 'Storyhand' });
  });

  it('WEB-59 the landing page offers a signed-in participant their stories and does not redirect', async () => {
    session(signedIn);
    render(await HomePage());
    expect(screen.getByRole('link', { name: 'Your stories' })).toHaveAttribute(
      'href',
      '/home',
    );
    expect(
      screen.queryByRole('link', { name: 'Sign in' }),
    ).not.toBeInTheDocument();
  });
});
