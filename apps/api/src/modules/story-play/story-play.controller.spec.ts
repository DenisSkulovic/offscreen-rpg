import assert from 'node:assert/strict';
import { test } from 'vitest';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { StoryPlay } from '@offscreen/story-play';
import type { StartInput } from '@offscreen/story-play/schemas';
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
const START: StartInput = {
  clientKey: 'k1',
  mode: 'live',
  prompt: 'Begin.',
};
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
            readStartOffer: reading.later('readStartOffer'),
          }),
          illustrations: stub<StoryPlay['illustrations']>({
            request: illustrating.later('request'),
            requestOffered: illustrating.later('requestOffered'),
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
    (c) => c.choose(request, STORY, 2, { option: 1 }),
    'commands',
    'choose',
    ACTOR,
    { option: 1, storyId: STORY, passage: 2 },
  ),
  command(
    'retry',
    (c) => c.retry(request, STORY, ATTEMPT),
    'commands',
    'retry',
    ACTOR,
    { storyId: STORY, attemptId: ATTEMPT },
  ),
  command(
    'requestIllustration',
    (c) => c.requestIllustration(request, STORY, 2),
    'illustrating',
    'request',
    ACTOR,
    { storyId: STORY, passage: 2 },
  ),
  command(
    'API-120 requestPicture',
    (c) =>
      c.requestPicture(
        request,
        { storyId: STORY, number: 2, offer: 3 },
        { lastAttempt: ATTEMPT },
      ),
    'illustrating',
    'requestOffered',
    ACTOR,
    { lastAttempt: ATTEMPT, storyId: STORY, passage: 2, offer: 3 },
  ),
  command(
    'startOffer',
    (c) => c.startOffer(request, { mode: 'live' }),
    'reading',
    'readStartOffer',
    ACTOR,
    'live',
  ),
];

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;
// A route that answers at once throws where the others reject.
const called = async (call: () => unknown) => await call();

test("API-1 API-20 API-31 API-34 each route calls one operation as the session's user, with its path and body", async () => {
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

test('API-21 every route throws the refusal Story Play returns', async () => {
  for (const { name, call, from } of ROUTES) {
    const all = stories();
    all[from].reply.value = { refused: 'writing_paused' };
    await assert.rejects(
      called(() => call(all.controller)),
      { code: 'writing_paused' },
      name,
    );
  }
});

test('API-4 without Story Play every route answers unavailable', async () => {
  const absent: Route['call'][] = [
    ...ROUTES.map((route) => route.call),
    (c) => c.start(request, START),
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
  const state = { state: 'being_started', storyId: STORY };
  reading.reply.value = state;
  assert.equal(await controller.start(request, START), state);
  assert.deepEqual(commands.calls, [['start', ACTOR, START]]);
  assert.deepEqual(reading.calls, [['readStart', ACTOR, 'k1']]);
});

test('API-21 a refused start reads no start state', async () => {
  const { controller, commands, reading } = stories();
  commands.reply.value = { refused: 'profile_unavailable' };
  await assert.rejects(
    controller.start(request, START),
    refusal('profile_unavailable'),
  );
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
