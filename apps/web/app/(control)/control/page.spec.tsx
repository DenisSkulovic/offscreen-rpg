import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminAnswers,
  ownerTag,
  refused,
} from '../../../test/fixtures/admin-api';
import ControlPage from './page';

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

const render = () => ControlPage();

describe('Control list page', () => {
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

  it.each([
    [['control.enter'], false],
    [['control.enter', 'platform.freeze.set'], true],
  ])(
    'WEB-14 WEB-16 with the grants %j the list belongs to this session and offers the freeze: %s',
    async (actions, canFreezePlatform) => {
      adminAnswers(200, { environment: 'offscreen-0123456789abcdef', actions });
      expect((await render()).props).toMatchObject({
        ownerTag,
        children: { props: { ownerTag, userId: 'u1', canFreezePlatform } },
      });
    },
  );

  it('WEB-16 renders once the API admits the session, checked by this route itself', async () => {
    const requested = adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    await expect(render()).resolves.toBeDefined();
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
  });
});
