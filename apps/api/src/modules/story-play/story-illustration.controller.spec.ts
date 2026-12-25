import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buffer } from 'node:stream/consumers';
import { StreamableFile } from '@nestjs/common';
import { StoryPlayUnavailable, type StoryPlay } from '@offscreen/story-play';
import { declared } from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { classifyProblem } from '../../http/problems/problem.rules.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryIllustrationController } from './story-illustration.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const request = stub<AuthenticatedRequest>({
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com', ownerTag: 't' },
});

function illustrations() {
  const { calls, reply, later } = operations();
  const controller = new StoryIllustrationController(
    stub<StoryPlay>({
      illustrations: stub<StoryPlay['illustrations']>({
        readImage: later('readImage'),
      }),
    }),
  );
  return { controller, calls, reply };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test('API-20 API-79 a shown illustration is answered as its stored bytes and content type', async () => {
  const { controller, calls, reply } = illustrations();
  reply.value = {
    bytes: new Uint8Array([1, 2, 3]),
    contentType: 'image/png',
  };
  const file = await controller.illustration(request, STORY, 2);
  assert.ok(file instanceof StreamableFile);
  assert.equal(file.options.type, 'image/png');
  assert.deepEqual([...(await buffer(file.getStream()))], [1, 2, 3]);
  assert.deepEqual(calls, [
    ['readImage', { userId: 'user-1' }, { storyId: STORY, passage: 2 }],
  ]);
});

test('API-79 what Story Play does not find is the refusal of a missing story', async () => {
  const { controller, reply } = illustrations();
  reply.value = { refused: 'not_found' };
  await assert.rejects(
    controller.illustration(request, STORY, 2),
    refusal('not_found'),
  );
});

test('API-87 an image that cannot be read for now is answered 503, never 404', async () => {
  const controller = new StoryIllustrationController(
    stub<StoryPlay>({
      illustrations: stub<StoryPlay['illustrations']>({
        readImage: () => Promise.reject(new StoryPlayUnavailable('image')),
      }),
    }),
  );
  await assert.rejects(controller.illustration(request, STORY, 2), (error) => {
    assert.deepEqual(classifyProblem(error), {
      status: 503,
      code: 'unavailable',
    });
    return true;
  });
});

test('API-4 without Story Play an illustration answers unavailable', async () => {
  const controller = new StoryIllustrationController(undefined);
  await assert.rejects(
    controller.illustration(request, STORY, 1),
    refusal('unavailable'),
  );
});

test('API-36 API-79 an image is never cached nor sniffed, and takes its owner tag from the query', () => {
  assert.deepEqual(declared(StoryIllustrationController, 'illustration'), {
    status: undefined,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
    guards: ['OwnerQueryTagGuard'],
  });
});
