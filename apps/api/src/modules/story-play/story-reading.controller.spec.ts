import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { StoryPlay } from '@offscreen/story-play';
import { operations } from '../../../test/fixtures/controller-replies.js';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { stub } from '../../../test/fixtures/stub.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryReadingController } from './story-reading.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const ACTOR = { userId: 'user-1' };
const request = stub<AuthenticatedRequest>({
  user: {
    id: 'user-1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: 't',
    accountTag: 'a',
  },
});

function stories(playing = true) {
  const reading = operations();
  const controller = new StoryReadingController(
    playing
      ? stub<StoryPlay>({
          reading: stub<StoryPlay['reading']>({
            listStories: reading.later('listStories'),
            readStory: reading.later('readStory'),
            listPassages: reading.later('listPassages'),
            readPassage: reading.later('readPassage'),
          }),
        })
      : undefined,
  );
  return { controller, reading };
}

const ROUTES: readonly {
  name: 'list' | 'read' | 'passages' | 'passage';
  call: (controller: StoryReadingController) => Promise<unknown>;
  expected: unknown[];
}[] = [
  {
    name: 'list',
    call: (c) => c.list(request, { cursor: 'c2' }),
    expected: ['listStories', ACTOR, 'c2'],
  },
  {
    name: 'read',
    call: (c) => c.read(request, STORY),
    expected: ['readStory', ACTOR, STORY],
  },
  {
    name: 'passages',
    call: (c) => c.passages(request, STORY, { cursor: '4' }),
    expected: ['listPassages', ACTOR, STORY, '4'],
  },
  {
    name: 'passage',
    call: (c) => c.passage(request, STORY, 2),
    expected: ['readPassage', ACTOR, STORY, 2],
  },
];

test("API-1 API-20 API-31 API-34 each read asks Story Play once, as the session's user, behind the owner tag", async () => {
  for (const { name, call, expected } of ROUTES) {
    const { controller, reading } = stories();
    assert.equal(await call(controller), reading.reply.value, name);
    assert.deepEqual(reading.calls, [expected], name);
    const route = declared(StoryReadingController, name);
    assert.deepEqual(route.guards, ['OwnerTagGuard'], name);
  }
});

test('API-21 a read throws the refusal Story Play returns', async () => {
  for (const { name, call } of ROUTES) {
    const { controller, reading } = stories();
    reading.reply.value = { refused: 'not_found' };
    await assert.rejects(call(controller), { code: 'not_found' }, name);
  }
});

test('API-4 without Story Play every read answers unavailable', async () => {
  for (const { name, call } of ROUTES) {
    await assert.rejects(
      call(stories(false).controller),
      { code: 'unavailable' },
      name,
    );
  }
});

test('API-14 a page mark of passages that the database cannot hold is not well formed', () => {
  const query = parameterSchema(StoryReadingController, 'passages', 2);
  assert.deepEqual(query.parse({ cursor: '2147483647' }), {
    cursor: '2147483647',
  });
  assert.deepEqual(query.parse({}), {});
  for (const cursor of [
    '2147483648',
    '-99999999999',
    '1e20',
    '0',
    '-1',
    'x',
    '',
  ]) {
    assert.equal(query.safeParse({ cursor }).success, false, cursor);
  }
});

test.todo('API-116 the Story Prompts are read apart from the story view');
