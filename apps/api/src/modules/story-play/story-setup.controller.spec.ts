import assert from 'node:assert/strict';
import { test } from 'vitest';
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
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StorySetupController } from './story-setup.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const STEP = '22222222-2222-4222-8222-222222222222';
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

function setups(playing = true) {
  const commands = operations();
  const reading = operations();
  const controller = new StorySetupController(
    playing
      ? stub<StoryPlay>({
          commands: stub<StoryPlay['commands']>({
            requestSetup: commands.later('requestSetup'),
            changePrompt: commands.later('changePrompt'),
            keepSetup: commands.later('keepSetup'),
            beginStory: commands.later('beginStory'),
          }),
          reading: stub<StoryPlay['reading']>({
            readPrompts: reading.later('readPrompts'),
          }),
        })
      : undefined,
    new OperationTraceClient(),
  );
  return { controller, commands, reading };
}

interface Route {
  name:
    'anotherSetup' | 'changePrompt' | 'keepSetup' | 'beginStory' | 'prompts';
  call: (controller: StorySetupController) => unknown;
  from: 'commands' | 'reading';
  status: number;
  expected: unknown[];
}

const ROUTES: Route[] = [
  {
    name: 'anotherSetup',
    call: (c) =>
      c.anotherSetup(request, STORY, STEP, { revision: 2, maximum: '5' }),
    from: 'commands',
    status: 202,
    expected: [
      'requestSetup',
      ACTOR,
      { revision: 2, maximum: '5', storyId: STORY, stepId: STEP },
    ],
  },
  {
    name: 'changePrompt',
    call: (c) =>
      c.changePrompt(request, STORY, { revision: 2, prompt: 'Begin.' }),
    from: 'commands',
    status: 200,
    expected: [
      'changePrompt',
      ACTOR,
      { revision: 2, prompt: 'Begin.', storyId: STORY },
    ],
  },
  {
    name: 'keepSetup',
    call: (c) => c.keepSetup(request, STORY, 3, { revision: 2 }),
    from: 'commands',
    status: 200,
    expected: ['keepSetup', ACTOR, { revision: 2, storyId: STORY, setup: 3 }],
  },
  {
    name: 'beginStory',
    call: (c) => c.beginStory(request, STORY, 3, { revision: 2, maximum: '5' }),
    from: 'commands',
    status: 202,
    expected: [
      'beginStory',
      ACTOR,
      { revision: 2, maximum: '5', storyId: STORY, setup: 3 },
    ],
  },
  {
    name: 'prompts',
    call: (c) => c.prompts(request, STORY),
    from: 'reading',
    status: 200,
    expected: ['readPrompts', ACTOR, STORY],
  },
];

const contextOf = (name: Route['name']) =>
  new ExecutionContextHost(
    [],
    StorySetupController,
    handlerOf(StorySetupController, name),
  );

test('API-114 API-1 each route before the story begins calls one operation with what it names', async () => {
  for (const { name, call, from, expected } of ROUTES) {
    const all = setups();
    assert.equal(await call(all.controller), all[from].reply.value, name);
    assert.deepEqual(all[from].calls, [expected], name);
    assert.equal(all.commands.calls.length + all.reading.calls.length, 1, name);
  }
});

test('API-32 API-114 another setup and the first passage answer 202, the others 200', () => {
  for (const { name, from, status } of ROUTES) {
    // Nest answers a `POST` that states nothing with 201.
    const stated = declared(StorySetupController, name).status;
    assert.equal(stated, from === 'commands' ? status : undefined, name);
  }
});

test('API-27 API-114 the commands are story work, the reading is not', () => {
  for (const { name, from } of ROUTES) {
    assert.equal(isStoryWork(contextOf(name)), from === 'commands', name);
  }
});

test('API-21 API-41 every route before the story begins throws the refusal of Story Play', async () => {
  for (const refused of [
    'being_written',
    'decision_open',
    'setup_too_large',
    'out_of_date',
    'not_found',
  ]) {
    for (const { name, call, from } of ROUTES) {
      const all = setups();
      all[from].reply.value = { refused };
      await assert.rejects(
        async () => await call(all.controller),
        { code: refused },
        name,
      );
    }
  }
});

test('API-4 without Story Play every route before the story begins answers unavailable', async () => {
  for (const { call, name } of ROUTES) {
    await assert.rejects(
      async () => await call(setups(false).controller),
      (error: unknown) =>
        error instanceof RefusalError && error.code === 'unavailable',
      name,
    );
  }
});
