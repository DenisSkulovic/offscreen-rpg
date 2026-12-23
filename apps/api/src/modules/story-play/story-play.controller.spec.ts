import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { StoryPlay } from '@offscreen/story-play';
import {
  declared,
  handlerOf,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { isStoryWork } from '../../http/limits/rate-limit.rules.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryPlayController } from './story-play.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const ATTEMPT = '22222222-2222-4222-8222-222222222222';
const ACTOR = { userId: 'user-1' };
// What a body cannot smuggle past the path.
const FORGED = {
  storyId: 'forged',
  passage: 99,
  attemptId: 'forged',
  userId: 'forged',
};
const request = stub<AuthenticatedRequest>({
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com', ownerTag: 't' },
});

function stories(playing = true) {
  const commands = operations();
  const reading = operations();
  const illustrating = operations();
  const controller = new StoryPlayController(
    playing
      ? stub<StoryPlay>({
          commands: stub<StoryPlay['commands']>({
            start: commands.later('start'),
            choose: commands.later('choose'),
            retry: commands.later('retry'),
          }),
          reading: stub<StoryPlay['reading']>({
            readStart: reading.later('readStart'),
            readStartOffer: reading.now('readStartOffer'),
            listStories: reading.later('listStories'),
            readStory: reading.later('readStory'),
            listPassages: reading.later('listPassages'),
            readPassage: reading.later('readPassage'),
          }),
          illustrations: stub<StoryPlay['illustrations']>({
            request: illustrating.later('request'),
          }),
        })
      : undefined,
    new OperationTraceClient(),
  );
  return { controller, commands, reading, illustrating };
}

type Stories = ReturnType<typeof stories>;
interface Route {
  name: string;
  call: (controller: StoryPlayController) => unknown;
  from: 'commands' | 'reading' | 'illustrating';
  expected: unknown[];
}

const command = (
  name: string,
  call: Route['call'],
  from: Route['from'],
  ...expected: unknown[]
): Route => ({ name, call, from, expected });

const ROUTES: Route[] = [
  command(
    'choose',
    (c) => c.choose(request, STORY, 2, { option: 1, ...FORGED }),
    'commands',
    'choose',
    ACTOR,
    { option: 1, ...FORGED, storyId: STORY, passage: 2 },
  ),
  command(
    'retry',
    (c) => c.retry(request, STORY, ATTEMPT, { maximum: '5', ...FORGED }),
    'commands',
    'retry',
    ACTOR,
    { maximum: '5', ...FORGED, storyId: STORY, attemptId: ATTEMPT },
  ),
  command(
    'requestIllustration',
    (c) =>
      c.requestIllustration(request, STORY, 2, { maximum: '5', ...FORGED }),
    'illustrating',
    'request',
    ACTOR,
    { maximum: '5', ...FORGED, storyId: STORY, passage: 2 },
  ),
  command(
    'list',
    (c) => c.list(request, { cursor: 'c2' }),
    'reading',
    'listStories',
    ACTOR,
    'c2',
  ),
  command(
    'read',
    (c) => c.read(request, STORY),
    'reading',
    'readStory',
    ACTOR,
    STORY,
  ),
  command(
    'passages',
    (c) => c.passages(request, STORY, { before: '4' }),
    'reading',
    'listPassages',
    ACTOR,
    STORY,
    '4',
  ),
  command(
    'passage',
    (c) => c.passage(request, STORY, 2),
    'reading',
    'readPassage',
    ACTOR,
    STORY,
    2,
  ),
  command(
    'startOffer',
    (c) => c.startOffer('live'),
    'reading',
    'readStartOffer',
    'live',
  ),
];

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;
// A route that answers at once throws where the others reject.
const called = async (call: () => unknown) => await call();

test("API-1 API-20 API-31 API-34 each route calls one operation as the session's user, the path over the body", async () => {
  for (const { name, call, from, expected } of ROUTES) {
    const all = stories();
    const answered = await call(all.controller);
    assert.equal(answered, all[from].reply.value, name);
    assert.deepEqual(all[from].calls, [expected], name);
    assert.equal(calls(all), 1, name);
  }
});

const calls = ({ commands, reading, illustrating }: Stories) =>
  commands.calls.length + reading.calls.length + illustrating.calls.length;

test('API-14 a body that is no object passes only the path, for Story Play to refuse', async () => {
  for (const body of [undefined, null, 'x', 3]) {
    const { controller, commands, illustrating } = stories();
    await controller.choose(request, STORY, 2, body);
    await controller.retry(request, STORY, ATTEMPT, body);
    await controller.requestIllustration(request, STORY, 2, body);
    assert.deepEqual(
      [...commands.calls, ...illustrating.calls].map((call) => call[2]),
      [
        { storyId: STORY, passage: 2 },
        { storyId: STORY, attemptId: ATTEMPT },
        { storyId: STORY, passage: 2 },
      ],
    );
  }
});

test('API-21 every route throws the refusal Story Play returns, with the maximum when it changed', async () => {
  for (const { name, call, from } of ROUTES) {
    const all = stories();
    all[from].reply.value = { refused: 'maximum_changed', maximum: '7' };
    await assert.rejects(
      called(() => call(all.controller)),
      { code: 'maximum_changed', extra: { maximum: '7' } },
      name,
    );
  }
});

test('API-4 without Story Play every route answers unavailable', async () => {
  const absent: Route['call'][] = [
    ...ROUTES.map((route) => route.call),
    (c) => c.start(request, { clientKey: 'k' }),
    (c) => c.readStart(request, 'k'),
  ];
  for (const call of absent) {
    await assert.rejects(
      called(() => call(stories(false).controller)),
      refusal('unavailable'),
    );
  }
});

test("API-31 API-32 SP-18 a start passes the body whole and answers the start's state under its client key", async () => {
  const { controller, commands, reading } = stories();
  const body = { clientKey: 'k1', userId: 'forged' };
  const state = { state: 'being_started', storyId: STORY };
  reading.reply.value = state;
  assert.equal(await controller.start(request, body), state);
  assert.deepEqual(commands.calls, [['start', ACTOR, body]]);
  assert.deepEqual(reading.calls, [['readStart', ACTOR, 'k1']]);
});

test('API-32 an admitted start without a text key reads the empty key', async () => {
  for (const body of [undefined, null, {}, { clientKey: 7 }]) {
    const { controller, reading } = stories();
    await controller.start(request, body);
    assert.deepEqual(reading.calls, [['readStart', ACTOR, '']]);
  }
});

test('API-21 a refused start reads no start state', async () => {
  const { controller, commands, reading } = stories();
  commands.reply.value = { refused: 'invalid_input' };
  await assert.rejects(controller.start(request, {}), refusal('invalid_input'));
  assert.deepEqual(reading.calls, []);
});

test("API-20 a start is read by the session's user and its client key", async () => {
  const { controller, reading } = stories();
  assert.equal(await controller.readStart(request, 'k1'), reading.reply.value);
  assert.deepEqual(reading.calls, [['readStart', ACTOR, 'k1']]);
});

test('API-27 API-32 the routes that start Storyteller work are marked and answer 202; every route requires the owner tag', () => {
  for (const [name, status, work] of [
    ['start', 202, true],
    ['choose', 202, true],
    ['retry', 202, true],
    ['requestIllustration', 202, true],
    ['startOffer', undefined, false],
    ['readStart', undefined, false],
    ['list', undefined, false],
    ['read', undefined, false],
    ['passages', undefined, false],
    ['passage', undefined, false],
  ] as const) {
    const route = declared(StoryPlayController, name);
    assert.equal(route.status, status, name);
    assert.deepEqual(route.guards, ['OwnerTagGuard'], name);
    const context = new ExecutionContextHost(
      [],
      StoryPlayController,
      handlerOf(StoryPlayController, name),
    );
    assert.equal(isStoryWork(context), work, name);
  }
});
