// @vitest-environment node
import { hydrate, QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { refusal } from '../../test/fixtures/api';
import { view } from '../../test/fixtures/views';
import { server } from '../../test/server';
import { billingOptions } from '../queries';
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

/** What the browser's cache holds once it takes over the server's state. */
async function firstView() {
  const client = new QueryClient();
  hydrate(client, await loadBilling(input));
  return client.getQueryData(billingOptions(input.ownerTag).queryKey);
}

describe('loadBilling', () => {
  it('BLW-1 BLW-9 reads the view with the cookie and the owner tag, for the first render', async () => {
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
    await expect(firstView()).resolves.toEqual(view());
    expect(seen).toEqual(['session=1', 'owner-1']);
  });

  it.each([
    ['is not configured', refusal(404, 'not_available')],
    ['is unavailable', refusal(503, 'unavailable')],
    [
      'answers an unknown membership',
      () => HttpResponse.json({ ...view(), membership: 'gold' }),
    ],
    ['does not answer', () => HttpResponse.error()],
  ])(
    'BLW-7 BLW-8 leaves the read to the screen when billing %s',
    async (_, answer) => {
      onRead(answer);
      await expect(firstView()).resolves.toBeUndefined();
    },
  );
});
