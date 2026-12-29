import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  declared,
  parameterSchema,
} from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import type { DevInspection } from '../story-play/story-play.providers.js';
import { DevInspectionController } from './dev-inspection.controller.js';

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

function inspecting(inspectors = ['user-1']) {
  const { calls, reply, later } = operations();
  const controller = new DevInspectionController({
    inspectors,
    inspection: stub<DevInspection['inspection']>({
      listSteps: later('listSteps'),
      listChanges: later('listChanges'),
    }),
  });
  return { controller, calls, reply };
}

test('API-26 capabilities follow the allowlist', () => {
  for (const [inspectors, inspect] of [
    [['user-1'], true],
    [['user-2'], false],
    [[], false],
  ] as const) {
    const { controller, calls } = inspecting([...inspectors]);
    assert.deepEqual(controller.capabilities(request), { inspect });
    assert.deepEqual(calls, []);
  }
});

type Call = (controller: DevInspectionController) => Promise<unknown>;
const ROUTES: [string, Call, unknown[]][] = [
  ['steps', (c) => c.steps(request, STORY), ['listSteps', ACTOR, STORY]],
  [
    'changes',
    (c) => c.changes(request, STORY, 2, { cursor: 'c2' }),
    ['listChanges', ACTOR, STORY, 2, 'c2'],
  ],
  [
    'changes',
    (c) => c.changes(request, STORY, 2, {}),
    ['listChanges', ACTOR, STORY, 2, undefined],
  ],
];

test("API-1 API-20 SP-147 each inspection read is asked as the session's user and answered as given", async () => {
  for (const [route, call, expected] of ROUTES) {
    const { controller, calls, reply } = inspecting();
    assert.equal(await call(controller), reply.value, route);
    assert.deepEqual(calls, [expected], route);
  }
});

test('API-21 API-26 a refusal of an inspection read is the one 404', async () => {
  for (const [route, call] of ROUTES) {
    const { controller, reply } = inspecting();
    reply.value = { refused: 'not_found' };
    await assert.rejects(
      call(controller),
      (error) => error instanceof RefusalError && error.code === 'not_found',
      route,
    );
  }
});

test('API-14 API-90 the changes query takes a bounded cursor and nothing else', () => {
  const schema = parameterSchema(DevInspectionController, 'changes', 3);
  assert.equal(schema.safeParse({ cursor: 'c' }).success, true);
  for (const query of [
    { cursor: '' },
    { cursor: 'x'.repeat(513) },
    { before: 'b' },
  ]) {
    assert.equal(schema.safeParse(query).success, false, JSON.stringify(query));
  }
});

test('API-23 API-35 every inspection route requires the owner tag and keeps its answer private', () => {
  for (const route of ['capabilities', 'steps', 'changes']) {
    assert.deepEqual(
      declared(DevInspectionController, route),
      {
        status: undefined,
        headers: { 'Cache-Control': 'private, no-store' },
        guards: ['OwnerTagGuard'],
      },
      route,
    );
  }
});
