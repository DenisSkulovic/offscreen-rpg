import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ControlAccountPage from '@/app/(control)/control/[userId]/page';
import ControlLayout from '@/app/(control)/control/layout';
import ControlPage from '@/app/(control)/control/page';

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

const ownerTag = `v1.player.${'a'.repeat(64)}`;
const user = { id: 'u1', name: 'N', email: 'n@example.com', ownerTag };

let requested: string[];

/** `/api/me` always succeeds; the argument answers `/api/admin/me`. */
function adminAnswers(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requested.push(new URL(url).pathname);
      return Promise.resolve(
        url.endsWith('/api/admin/me')
          ? new Response(JSON.stringify(body), { status })
          : new Response(JSON.stringify(user), { status: 200 }),
      );
    }),
  );
}

const refused = (status: number, code: string) => {
  adminAnswers(status, { type: 'about:blank', title: 'x', status, code });
};

const routes = [
  ['layout', () => ControlLayout({ children: 'private' })],
  ['list page', () => ControlPage()],
  [
    'account page',
    () =>
      ControlAccountPage({
        params: Promise.resolve({ userId: 'u2' }),
        searchParams: Promise.resolve({}),
      }),
  ],
] as const;

describe('Control account page', () => {
  beforeEach(() => {
    requested = [];
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    ['u1', true],
    ['u2', false],
  ])(
    'ADW-5 the summary of %s is asked for only when it is the operator’s own account',
    async (userId, canReadSummary) => {
      adminAnswers(200, {
        environment: 'offscreen-0123456789abcdef',
        actions: ['control.enter', 'account.summary.read'],
      });
      const page = await ControlAccountPage({
        params: Promise.resolve({ userId }),
        searchParams: Promise.resolve({}),
      });
      expect(page.props).toMatchObject({
        children: { props: { targetUserId: userId, canReadSummary } },
      });
    },
  );
});

describe.each(routes)('Control %s', (_name, render) => {
  beforeEach(() => {
    requested = [];
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each([
    [403, 'forbidden'],
    // A release host has no Admin routes.
    [404, 'not_available'],
  ])('WEB-17 is not found when the API answers %i', async (status, code) => {
    refused(status, code);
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

  it('WEB-16 renders once the API admits the session, checked by this route itself', async () => {
    adminAnswers(200, {
      environment: 'offscreen-0123456789abcdef',
      actions: ['control.enter'],
    });
    await expect(render()).resolves.toBeDefined();
    expect(requested).toEqual(['/api/me', '/api/admin/me']);
  });
});
