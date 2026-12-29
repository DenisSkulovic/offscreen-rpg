import { render as show, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountTag,
  adminAnswers,
  ownerTag,
  refused,
} from '../../../test/fixtures/admin-api';
import ControlLayout from './layout';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=1' })),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

const render = () => ControlLayout({ children: 'private' });

describe('Control layout', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    [403, 'forbidden'],
    // A release host has no Admin routes.
    [404, 'not_available'],
  ])('WEB-17 is not found when the API answers %i', async (status, code) => {
    const requested = refused(status, code);
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
  });

  it('WEB-18 shows only the unavailable state when admission cannot be checked', async () => {
    refused(503, 'unavailable');
    const element = await render();
    const type: unknown = element.type;
    expect(typeof type === 'function' ? type.name : undefined).toBe(
      'ControlUnavailable',
    );
    expect(element.props).toEqual({});
  });

  it('WEB-14 WEB-16 WEB-83 renders once the API admits the session, checked by this route itself', async () => {
    const requested = adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    const layout = await render();
    // The area under this session's scope, in the shell of its environment.
    expect(layout.props).toMatchObject({ ownerTag });
    window.sessionStorage.setItem(
      'offscreen.typed',
      JSON.stringify({ writer: 'somebody else' }),
    );
    show(layout);
    expect(window.sessionStorage.getItem('offscreen.typed')).toBeNull();
    expect(screen.getByRole('banner')).toHaveTextContent(
      'offscreen-0123456789abcdef',
    );
    expect(screen.getByText('private')).toBeInTheDocument();
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
    // A sign-out in another tab removes what this account typed.
    window.sessionStorage.setItem(
      'offscreen.typed',
      JSON.stringify({ writer: accountTag }),
    );
    const elsewhere = new BroadcastChannel('offscreen.session');
    elsewhere.postMessage(null);
    await vi.waitFor(() => {
      expect(window.sessionStorage.getItem('offscreen.typed')).toBeNull();
    });
    elsewhere.close();
  });
});
