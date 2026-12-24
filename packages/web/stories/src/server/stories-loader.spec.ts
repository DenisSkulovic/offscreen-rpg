// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { OWNER_TAG, refusal, story } from '../../test/fixtures/api';
import { server } from '../../test/server';
import { storyListOptions } from '../queries';
import { loadStories } from './stories-loader';

vi.mock('server-only', () => ({}));

const load = () =>
  loadStories({
    apiOrigin: 'http://api.test',
    cookie: 'session=1',
    ownerTag: OWNER_TAG,
  });

describe('loadStories', () => {
  it('STW-28 answers the first page under the key the screens read, asked with the cookie and the owner tag', async () => {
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
    const { queries } = await load();
    expect(queries).toHaveLength(1);
    expect(queries[0]?.queryKey).toEqual(storyListOptions(OWNER_TAG).queryKey);
    expect(queries[0]?.state.data).toEqual({
      pages: [{ items: [story(1)] }],
      pageParams: [undefined],
    });
    expect(seen).toEqual(['session=1', OWNER_TAG, 'no-store']);
  });

  it('STW-28 leaves a failed read out, after one attempt', async () => {
    let asked = 0;
    server.use(
      http.get('http://api.test/api/stories', () => {
        asked += 1;
        return refusal(503, 'unavailable');
      }),
    );
    expect((await load()).queries).toEqual([]);
    expect(asked).toBe(1);
  });
});
