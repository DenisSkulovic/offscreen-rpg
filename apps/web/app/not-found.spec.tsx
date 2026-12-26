import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { session, signedIn } from '../test/fixtures/session-answers';
import NotFound from './not-found';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));

describe('not-found page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-3 the not-found page links home', () => {
    render(<NotFound />);
    expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
      'href',
      '/',
    );
  });

  it('WEB-82 has one main region and one level-one heading', () => {
    render(<NotFound />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it.fails(
    'WEB-75 the not-found page leads a signed-in person to their Home',
    async () => {
      session(signedIn);
      render(await Promise.resolve(NotFound()));
      expect(screen.getByRole('link', { name: 'Return home' })).toHaveAttribute(
        'href',
        '/home',
      );
    },
  );
});
