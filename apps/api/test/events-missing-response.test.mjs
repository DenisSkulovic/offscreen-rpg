import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StoryEventsController } from '../dist/src/modules/story-play/story-events.controller.js';
import { RefusalError } from '../dist/src/http/problems/refusal.rules.js';

const STORY = '11111111-1111-4111-8111-111111111111';

test('API-39 SSE refuses before subscribing when the response object is missing', async () => {
  let subscribeCalls = 0;
  const controller = new StoryEventsController(
    {
      subscribe: async () => {
        subscribeCalls += 1;
        return (async function* () {
          yield* [];
        })();
      },
    },
    { api: { getSession: async () => null } },
    { sessionForUser: async () => null },
  );

  await assert.rejects(
    () =>
      controller.events(
        { user: { id: 'user-1', ownerTag: 'tag-1' } },
        STORY,
        new AbortController().signal,
      ),
    (error) => error instanceof RefusalError && error.code === 'unavailable',
  );
  assert.equal(subscribeCalls, 0);
});
