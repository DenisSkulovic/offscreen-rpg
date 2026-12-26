// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { problem } from '../../test/fixtures/answers';
import { server } from '../../test/server';
import { loadAdminEntry } from './admin-entry';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'tag-1',
};
const me = (actions: string[]) => () =>
  HttpResponse.json({ environment: 'offscreen-0123456789abcdef', actions });

/** The API's entry read answers this. */
function onEntry(answer: () => Response) {
  server.use(http.get('http://api.test/api/admin/me', answer));
}

describe('admission', () => {
  it('ADW-1 ADW-38 admits only an entry read that lists control.enter', async () => {
    onEntry(me(['control.enter']));
    await expect(loadAdminEntry(input)).resolves.toMatchObject({
      status: 'admitted',
    });
    onEntry(me([]));
    await expect(loadAdminEntry(input)).resolves.toEqual({ status: 'denied' });
  });

  it('ADW-1 asks with the session of the person opening the page', async () => {
    let cookie: string | null = null;
    server.use(
      http.get('http://api.test/api/admin/me', ({ request }) => {
        cookie = request.headers.get('cookie');
        return me(['control.enter'])();
      }),
    );
    await loadAdminEntry(input);
    expect(cookie).toBe('session=1');
  });

  it.each([
    [403, 'forbidden'],
    [404, 'not_available'],
  ])('ADW-38 a %s answer is refused', async (status, code) => {
    onEntry(() => problem(status, code));
    await expect(loadAdminEntry(input)).resolves.toEqual({ status: 'denied' });
  });

  it.each([
    ['a server error', () => problem(503, 'unavailable')],
    ['a malformed body', () => HttpResponse.json({ actions: 'all' })],
    ['a network failure', () => HttpResponse.error()],
  ])('ADW-38 %s is unavailable, never admitted', async (name, answer) => {
    onEntry(answer);
    await expect(loadAdminEntry(input)).resolves.toEqual({
      status: 'unavailable',
    });
  });
});
