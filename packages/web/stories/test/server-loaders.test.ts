// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { fetchHome, loadFirstStoryPage, loadHome } from '../src/server';
import { OWNER_TAG, story, startMockServer } from './msw';

vi.mock('server-only', () => ({}));

const server = startMockServer();
const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: OWNER_TAG,
};

describe('server loaders', () => {
  it('forward the cookie and the owner tag without caching', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.get('http://api.test/api/stories', ({ request }) => {
        seen.push(
          request.headers.get('cookie'),
          request.headers.get('x-offscreen-owner'),
          request.cache,
        );
        return HttpResponse.json({ items: [story(1)] });
      }),
    );
    await expect(loadFirstStoryPage(input)).resolves.toEqual({
      items: [story(1)],
    });
    expect(seen).toEqual(['session=1', OWNER_TAG, 'no-store']);
  });

  it('answer undefined, never an empty view, when the read fails', async () => {
    server.use(
      http.get('http://api.test/api/stories/home', () =>
        HttpResponse.json({ status: 503 }, { status: 503 }),
      ),
    );
    await expect(loadHome(input)).resolves.toBeUndefined();
  });

  it('the fetcher throws the numeric status and Problem Details code', async () => {
    server.use(
      http.get('http://api.test/api/stories/home', () =>
        HttpResponse.json(
          {
            type: 'about:blank',
            title: 'Conflict',
            status: 409,
            code: 'web_owner_changed',
          },
          { status: 409 },
        ),
      ),
    );
    await expect(fetchHome(input)).rejects.toMatchObject({
      status: 409,
      code: 'web_owner_changed',
    });
  });

  it('does not accept an incomplete owner-mismatch body', async () => {
    server.use(
      http.get('http://api.test/api/stories/home', () =>
        HttpResponse.json(
          { status: 409, code: 'web_owner_changed' },
          { status: 409 },
        ),
      ),
    );
    await expect(fetchHome(input)).rejects.toMatchObject({
      status: 409,
      code: 'invalid_problem',
    });
  });
});
