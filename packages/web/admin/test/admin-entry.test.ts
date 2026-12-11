import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAdminEntry } from '../src/server/index';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'tag-1',
};
const me = (actions: string[]) => ({
  environment: 'offscreen-0123456789abcdef',
  actions,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const problem = (status: number, code: string) =>
  json(status, { type: 'about:blank', status, code });

afterEach(() => vi.unstubAllGlobals());

describe('admission', () => {
  it('ADW-1 admits only an entry read that lists control.enter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(json(200, me(['control.enter']))),
    );
    await expect(loadAdminEntry(input)).resolves.toMatchObject({
      status: 'admitted',
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(200, me([]))));
    await expect(loadAdminEntry(input)).resolves.toEqual({ status: 'denied' });
  });

  it.each([
    [403, 'forbidden'],
    [404, 'not_available'],
  ])('ADW-1 a %s answer is refused', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(problem(status, code)));
    await expect(loadAdminEntry(input)).resolves.toEqual({ status: 'denied' });
  });

  it.each([
    ['a server error', () => problem(503, 'unavailable')],
    ['a malformed body', () => json(200, { actions: 'all' })],
    ['a network failure', () => Promise.reject(new TypeError('offline'))],
  ])('ADW-1 %s is unavailable, never admitted', async (_name, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    await expect(loadAdminEntry(input)).resolves.toEqual({
      status: 'unavailable',
    });
  });
});
