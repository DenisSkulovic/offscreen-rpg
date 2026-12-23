// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { refusal } from '../../test/fixtures/api';
import { view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { loadBilling } from './billing-loader';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'owner-1',
};

/** The API's membership read answers this. */
function onRead(answer: () => Response) {
  server.use(http.get('http://api.test/api/billing', answer));
}

describe('loadBilling', () => {
  it('BLW-1 reads the view with the cookie and the owner tag', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.get('http://api.test/api/billing', ({ request }) => {
        seen.push(
          request.headers.get('cookie'),
          request.headers.get('x-offscreen-owner'),
        );
        return HttpResponse.json(view());
      }),
    );
    await expect(loadBilling(input)).resolves.toEqual({
      status: 'ready',
      view: view(),
    });
    expect(seen).toEqual(['session=1', 'owner-1']);
  });

  it('BLW-1 404 is unavailable; anything else is an error, never an invented view', async () => {
    onRead(refusal(404, 'not_available'));
    await expect(loadBilling(input)).resolves.toEqual({
      status: 'unavailable',
    });
    onRead(refusal(503, 'unavailable'));
    await expect(loadBilling(input)).resolves.toEqual({ status: 'error' });
    onRead(() => HttpResponse.json({ ...view(), membership: 'gold' }));
    await expect(loadBilling(input)).resolves.toEqual({ status: 'error' });
  });

  it('BLW-1 an API that does not answer is an error', async () => {
    onRead(() => HttpResponse.error());
    await expect(loadBilling(input)).resolves.toEqual({ status: 'error' });
  });
});
