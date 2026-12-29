import { render, screen } from '@testing-library/react';
import { isValidElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountTag,
  ownerTag,
  session,
  signedIn,
  signedOut,
} from '../../test/fixtures/session-answers';
import AuthenticatedLayout from './layout';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/home',
  useRouter: () => ({ refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
}));

describe('layout of the signed-in area', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-60 WEB-14 WEB-83 puts the header before the page, under the scope of this session', async () => {
    session(signedIn);
    const layout = await AuthenticatedLayout({ children: <main>Page</main> });
    expect(isValidElement(layout) && layout.props).toMatchObject({
      ownerTag,
      accountTag,
    });
    window.sessionStorage.setItem(
      'offscreen.typed',
      JSON.stringify({ writer: 'somebody else' }),
    );
    render(layout);
    // WEB-83: what another account typed here has left the tab.
    expect(window.sessionStorage.getItem('offscreen.typed')).toBeNull();
    const header = screen.getByRole('banner');
    expect(
      header.compareDocumentPosition(screen.getByRole('main')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('WEB-11 renders nothing for a visitor who is signed out', async () => {
    session(signedOut);
    await expect(
      AuthenticatedLayout({ children: <main>Page</main> }),
    ).rejects.toThrow('NEXT_REDIRECT /sign-in');
  });
});
