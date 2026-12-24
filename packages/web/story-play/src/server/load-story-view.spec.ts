// @vitest-environment node
import { hydrate, QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { passage, problem, STORY, view } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyViewOptions } from '../queries';
import { loadStoryView } from './load-story-view';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'owner-1',
  storyId: STORY,
};
const address = `http://api.test/api/stories/${STORY}`;

/** What the browser's cache holds once it takes over the server's state. */
async function firstView() {
  const client = new QueryClient();
  hydrate(client, await loadStoryView(input));
  return client.getQueryData(storyViewOptions(input.ownerTag, STORY).queryKey);
}

describe('loadStoryView', () => {
  it('SPW-35 reads the story view with the cookie and the owner tag, for the first render', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.get(address, ({ request }) => {
        seen.push(
          request.headers.get('cookie'),
          request.headers.get('x-offscreen-owner'),
        );
        return HttpResponse.json(view(passage(1, 'x')));
      }),
    );
    await expect(firstView()).resolves.toEqual({
      kind: 'story',
      view: view(passage(1, 'x')),
      rendered: true,
    });
    expect(seen).toEqual(['session=1', 'owner-1']);
  });

  it.each([
    ['a refusal', () => problem(404, 'not_found')],
    ['an outage', () => problem(503, 'unavailable')],
    ['no answer', () => HttpResponse.error()],
    ['an answer that is not a story view', () => HttpResponse.json({})],
  ])('SPW-35 leaves the read to the screen after %s', async (_name, answer) => {
    server.use(http.get(address, answer));
    await expect(firstView()).resolves.toBeUndefined();
  });
});
