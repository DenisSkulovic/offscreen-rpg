import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { StoryPlay } from '@offscreen/story-play';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryLibraryController } from './story-library.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const DOCUMENT = '22222222-2222-4222-8222-222222222222';
const VERSION = '33333333-3333-4333-8333-333333333333';
const AT = { storyId: STORY, passage: 2, documentId: DOCUMENT };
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

function library(playing = true) {
  const { calls, reply, later } = operations();
  const controller = new StoryLibraryController(
    playing
      ? stub<StoryPlay>({
          library: stub<StoryPlay['library']>({
            listForParticipant: later('list'),
            readForParticipant: later('read'),
            readHistory: later('history'),
          }),
        })
      : undefined,
  );
  return { controller, calls, reply };
}

type Call = (controller: StoryLibraryController) => Promise<unknown>;
const ROUTES: [string, Call, string, unknown][] = [
  [
    'library',
    (c) => c.library(request, STORY, 2, {}),
    'list',
    { storyId: STORY, passage: 2 },
  ],
  [
    'library',
    (c) => c.library(request, STORY, 2, { cursor: 'c2' }),
    'list',
    { storyId: STORY, passage: 2, cursor: 'c2' },
  ],
  ['libraryDocument', (c) => c.libraryDocument(request, AT, {}), 'read', AT],
  [
    'libraryDocument',
    (c) => c.libraryDocument(request, AT, { versionId: VERSION }),
    'read',
    { ...AT, versionId: VERSION },
  ],
  ['libraryHistory', (c) => c.libraryHistory(request, AT), 'history', AT],
];

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test("API-1 API-20 API-33 each library route reads that passage as the session's user", async () => {
  for (const [route, call, operation, at] of ROUTES) {
    const { controller, calls, reply } = library();
    assert.equal(await call(controller), reply.value, route);
    assert.deepEqual(calls, [[operation, ACTOR, at]], route);
  }
});

test('API-21 every library route throws the refusal Story Play returns', async () => {
  for (const [route, call] of ROUTES) {
    const { controller, reply } = library();
    reply.value = { refused: 'not_found' };
    await assert.rejects(call(controller), refusal('not_found'), route);
  }
});

test('API-4 without Story Play every library route answers unavailable', async () => {
  for (const [route, call] of ROUTES) {
    await assert.rejects(
      call(library(false).controller),
      refusal('unavailable'),
      route,
    );
  }
});

test('API-14 a document is addressed by its story, passage number and document', () => {
  const path = { storyId: STORY, number: '2', documentId: DOCUMENT };
  for (const route of ['libraryDocument', 'libraryHistory']) {
    const schema = parameterSchema(StoryLibraryController, route, 1);
    assert.deepEqual(schema.parse(path), AT, route);
    for (const patch of [
      { storyId: 'x' },
      { number: '-1' },
      { documentId: 'x' },
    ]) {
      assert.equal(schema.safeParse({ ...path, ...patch }).success, false);
    }
  }
});

test('API-118 each library route takes passage 0, the setup, and nothing below it', () => {
  const list = parameterSchema(StoryLibraryController, 'library', 2);
  assert.equal(list.parse('0'), 0);
  assert.equal(list.safeParse('-1').success, false);
  const path = { storyId: STORY, number: '0', documentId: DOCUMENT };
  for (const route of ['libraryDocument', 'libraryHistory']) {
    const schema = parameterSchema(StoryLibraryController, route, 1);
    assert.deepEqual(schema.parse(path), { ...AT, passage: 0 }, route);
    assert.equal(schema.safeParse({ ...path, number: '-1' }).success, false);
  }
});

test('API-14 API-90 a document query takes a version and nothing else', () => {
  const schema = parameterSchema(StoryLibraryController, 'libraryDocument', 2);
  assert.equal(schema.safeParse({ versionId: VERSION }).success, true);
  for (const query of [{ versionId: 'x' }, { cursor: 'c' }, { before: 'b' }]) {
    assert.equal(schema.safeParse(query).success, false, JSON.stringify(query));
  }
});

test('API-23 every library route requires the owner tag', () => {
  for (const [route] of ROUTES) {
    assert.deepEqual(declared(StoryLibraryController, route).guards, [
      'OwnerTagGuard',
    ]);
  }
});
