import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Database } from '@offscreen/db';
import type { StoryServices } from '@offscreen/stories';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryNameController } from './story-name.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const request = stub<AuthenticatedRequest>({
  user: {
    id: 'user-1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: 't',
    accountTag: 'a',
  },
});

function naming() {
  const rename = operations();
  const db = stub<Database['db']>({});
  const controller = new StoryNameController(
    stub<Database>({ db }),
    stub<StoryServices['naming']>({ rename: rename.later('rename') }),
  );
  return { controller, db, rename };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test("API-119 a new name is handed to Stories as the session's user and answered as stored", async () => {
  const { controller, db, rename } = naming();
  rename.reply.value = { kind: 'renamed', title: 'The keeper' };
  assert.deepEqual(
    await controller.rename(request, STORY, {
      name: 'The keeper',
      replaces: 'A lamp',
    }),
    { name: 'The keeper' },
  );
  assert.deepEqual(rename.calls, [
    [
      'rename',
      db,
      { userId: 'user-1' },
      { storyId: STORY, title: 'The keeper', replaces: 'A lamp' },
    ],
  ]);
});

test('API-119 what Stories refuses is answered as missing, out of date or not well formed', async () => {
  for (const [kind, code] of [
    ['not-available', 'not_found'],
    ['stale-title', 'out_of_date'],
    ['invalid-input', 'invalid_request'],
  ] as const) {
    const { controller, rename } = naming();
    rename.reply.value = { kind };
    await assert.rejects(
      controller.rename(request, STORY, { name: 'B', replaces: 'A' }),
      refusal(code),
    );
  }
});

test('API-14 API-119 the body names a title and the one it replaces, and nothing else', () => {
  const body = parameterSchema(StoryNameController, 'rename', 2);
  assert.ok(body.safeParse({ name: 'B', replaces: 'A' }).success);
  for (const refused of [
    { name: ' ', replaces: 'A' },
    { name: 'a'.repeat(201), replaces: 'A' },
    { name: 'B' },
    { name: 'B', replaces: 'A', more: 1 },
  ]) {
    assert.ok(!body.safeParse(refused).success);
  }
  assert.equal(declared(StoryNameController, 'rename').status, undefined);
});
