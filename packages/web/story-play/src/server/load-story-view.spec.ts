// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { passage, problem, STORY, view } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { loadStoryView } from './load-story-view';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'owner-1',
  storyId: STORY,
};
const address = `http://api.test/api/stories/${STORY}`;

describe('loadStoryView', () => {
  it('SPW-35 reads the story view with the cookie and the owner tag', async () => {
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
    await expect(loadStoryView(input)).resolves.toEqual(view(passage(1, 'x')));
    expect(seen).toEqual(['session=1', 'owner-1']);
  });

  it.each([
    ['a refusal', () => problem(404, 'not_found')],
    ['an answer that is not a story view', () => HttpResponse.json({})],
  ])('SPW-35 answers nothing for %s', async (_name, answer) => {
    server.use(http.get(address, answer));
    await expect(loadStoryView(input)).resolves.toBeUndefined();
  });
});
