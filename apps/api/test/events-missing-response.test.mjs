import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStreamLimits } from '@offscreen/story-play/progress';
import { EventsController } from '../dist/src/modules/story-play/events.controller.js';
import { RefusalError } from '../dist/src/http/refusal-codes.js';

const STORY = '11111111-1111-4111-8111-111111111111';

test('API-39 SSE refuses before opening a stream when the response object is missing', async () => {
  let subscribeCalls = 0;
  let acquireCalls = 0;
  const limits = createStreamLimits();
  const acquire = limits.acquire.bind(limits);
  const controller = new EventsController(
    {
      db: {
        transaction: async () => {
          throw new Error('openPlayerStream must not run');
        },
      },
    },
    {
      subscriber: {
        subscribe: async () => {
          subscribeCalls += 1;
          return async () => {
            void 0;
          };
        },
      },
    },
    {
      acquire(userId, storyId) {
        acquireCalls += 1;
        return acquire(userId, storyId);
      },
    },
    { getSession: async () => null },
    { sessionForUser: async () => null },
  );

  await assert.rejects(
    () =>
      controller.events(
        {
          user: { id: 'user-1', ownerTag: 'tag-1' },
        },
        STORY,
        new AbortController().signal,
      ),
    (error) => error instanceof RefusalError && error.code === 'unavailable',
  );
  assert.equal(acquireCalls, 0);
  assert.equal(subscribeCalls, 0);
});
