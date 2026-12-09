import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStreamLimits } from '@offscreen/story-play/progress';
import { EventsController } from '../dist/src/modules/story-play/events.controller.js';
import { RefusalError } from '../dist/src/http/refusal-codes.js';

const STORY = '11111111-1111-4111-8111-111111111111';

test('SSE refuses before opening a stream when the response object is missing', async () => {
  let streamOpens = 0;
  const controller = new EventsController(
    {
      db: {
        execute: async () => {
          streamOpens += 1;
          throw new Error('openPlayerStream must not run');
        },
      },
    },
    {
      subscriber: {
        subscribe: async () => {
          streamOpens += 1;
          return async () => {};
        },
      },
    },
    createStreamLimits(),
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
  assert.equal(streamOpens, 0);
});
