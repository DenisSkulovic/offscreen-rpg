// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { OWNER_TAG, story } from '../../test/fixtures/api';
import { server } from '../../test/server';
import { fetchStoryPage, loadFirstStoryPage } from './story-loader';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: OWNER_TAG,
};

describe('server loaders', () => {
  it('STW-28 forward the cookie and the owner tag', async () => {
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

  it('STW-28 answer not read, never an empty page, when the read fails', async () => {
    server.use(
      http.get('http://api.test/api/stories', () =>
        HttpResponse.json({ status: 503 }, { status: 503 }),
      ),
    );
    await expect(loadFirstStoryPage(input)).resolves.toBeUndefined();
  });

  it('STW-28 fetchStoryPage throws the numeric status and problem code', async () => {
    server.use(
      http.get('http://api.test/api/stories', () =>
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
    await expect(fetchStoryPage(input)).rejects.toMatchObject({
      status: 409,
      code: 'web_owner_changed',
    });
  });
});
