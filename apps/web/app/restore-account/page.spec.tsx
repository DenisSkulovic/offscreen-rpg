import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  closed,
  closure,
  closureRead,
  notClosed,
  outage,
  signedOut,
} from '../../test/fixtures/session-answers';
import { SessionBackendError } from '@/src/server/session';
import RestoreAccountPage, { metadata } from './page';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

describe('restore page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-84 shows a closed account its restoring, read with the cookie alone, and asks not to be indexed', async () => {
    const read = closureRead(closed);
    render(await RestoreAccountPage());
    expect(
      screen.getByRole('heading', { name: 'Your account is deleted' }),
    ).toBeInTheDocument();
    expect(read).toHaveBeenCalledExactlyOnceWith(
      'http://game-api:3001/api/account/closure',
      expect.objectContaining({
        headers: { cookie: 'session=s' },
        cache: 'no-store',
        redirect: 'error',
      }),
    );
    expect(metadata.robots).toEqual({ index: false });
  });

  it('WEB-84 tells its screen that the time to restore has passed', async () => {
    const restorableUntil = '2000-01-01T00:00:00.000Z';
    closureRead(
      () =>
        new Response(JSON.stringify({ ...closure, restorableUntil }), {
          status: 200,
        }),
    );
    render(await RestoreAccountPage());
    expect(
      screen.getByText('This account can no longer be restored.'),
    ).toBeInTheDocument();
  });

  it('WEB-84 sends everybody without a closure to sign in', async () => {
    for (const answer of [notClosed, signedOut]) {
      closureRead(answer);
      await expect(RestoreAccountPage()).rejects.toThrow(
        'NEXT_REDIRECT /sign-in',
      );
    }
  });

  it('WEB-84 shows the error page when the closure cannot be read', async () => {
    closureRead(outage);
    await expect(RestoreAccountPage()).rejects.toBeInstanceOf(
      SessionBackendError,
    );
  });
});
