import { http, HttpResponse } from 'msw';
import type { StoryView } from '@offscreen/story-play/schemas';
import { server } from '../server';
import { API, RECORD } from './story';

/** Serves the story view `read` answers, and counts the reads that arrived. */
export function serveStory(read: () => StoryView | Response) {
  const story = { reads: 0 };
  server.use(
    http.get(API, () => {
      story.reads += 1;
      const answer = read();
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );
  return story;
}

/** Records every POST to `path` below the story, with the record the tab held when it left. */
export function servePost(
  path: string,
  respond: () => Response | Promise<Response>,
) {
  const sent: { url: string; body: unknown; stored: string | null }[] = [];
  server.use(
    http.post(`${API}/${path}`, async ({ request }) => {
      sent.push({
        url: request.url,
        body: await request.json(),
        stored:
          typeof window === 'undefined'
            ? null
            : window.sessionStorage.getItem(RECORD),
      });
      return respond();
    }),
  );
  return sent;
}

/** An answer that waits until the case releases it. */
export function held(answer: () => Response) {
  const gate = Promise.withResolvers<null>();
  return {
    respond: async () => {
      await gate.promise;
      return answer();
    },
    release: () => {
      gate.resolve(null);
    },
  };
}
