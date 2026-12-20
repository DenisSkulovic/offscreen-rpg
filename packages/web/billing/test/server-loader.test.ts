// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { loadBilling } from '../src/server';

vi.mock('server-only', () => ({}));

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
});

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'owner-1',
};
const view = {
  mode: 'test',
  membership: 'not_member',
  subscription: null,
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: true,
  canManage: false,
};

describe('loadBilling', () => {
  it('BLW-1 reads the view with the cookie and the owner tag', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.get('http://api.test/api/billing', ({ request }) => {
        seen.push(
          request.headers.get('cookie'),
          request.headers.get('x-offscreen-owner'),
        );
        return HttpResponse.json(view);
      }),
    );
    await expect(loadBilling(input)).resolves.toEqual({
      status: 'ready',
      view,
    });
    expect(seen).toEqual(['session=1', 'owner-1']);
  });

  it('BLW-1 404 is unavailable; anything else is an error, never an invented view', async () => {
    server.use(
      http.get('http://api.test/api/billing', () =>
        HttpResponse.json(
          { status: 404, code: 'not_available' },
          { status: 404 },
        ),
      ),
    );
    await expect(loadBilling(input)).resolves.toEqual({
      status: 'unavailable',
    });
    server.use(
      http.get('http://api.test/api/billing', () =>
        HttpResponse.json(
          { status: 503, code: 'unavailable' },
          { status: 503 },
        ),
      ),
    );
    await expect(loadBilling(input)).resolves.toEqual({ status: 'error' });
    server.use(
      http.get('http://api.test/api/billing', () =>
        HttpResponse.json({ ...view, membership: 'gold' }),
      ),
    );
    await expect(loadBilling(input)).resolves.toEqual({ status: 'error' });
  });
});

describe('public surface', () => {
  it('BLW-6 exports exactly the screen and the server loader', async () => {
    expect(Object.keys(await import('../src')).sort()).toEqual([
      'BillingScreen',
    ]);
    expect(Object.keys(await import('../src/server')).sort()).toEqual([
      'loadBilling',
    ]);
  });
});
