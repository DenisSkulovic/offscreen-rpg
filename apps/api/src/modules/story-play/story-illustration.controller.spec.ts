import assert from 'node:assert/strict';
import { test } from 'vitest';
import { buffer } from 'node:stream/consumers';
import { StreamableFile } from '@nestjs/common';
import express, { type Response } from 'express';
import { StoryPlayUnavailable, type StoryPlay } from '@offscreen/story-play';
import { declared } from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { classifyProblem } from '../../http/problems/problem.rules.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { StoryIllustrationController } from './story-illustration.controller.js';

const STORY = '11111111-1111-4111-8111-111111111111';
const DIGEST = 'a'.repeat(64);
const TAG = `"${DIGEST}"`;
const PNG = {
  bytes: new Uint8Array([1, 2, 3]),
  contentType: 'image/png',
  digest: DIGEST,
};
const user = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: 't',
  accountTag: 'a',
};

function inheriting<T extends object>(prototype: object, own: T): T {
  Object.setPrototypeOf(own, prototype);
  return own;
}

/** A `GET` and its response, with Express's own comparison of `If-None-Match` (`req.fresh`). */
function exchange(sent: Record<string, string> = {}) {
  const headers = new Map<string, string>();
  const response = stub<Response>(
    inheriting<object>(express.response, {
      statusCode: 200,
      setHeader: (name: string, value: string) =>
        headers.set(name.toLowerCase(), value),
      getHeader: (name: string) => headers.get(name.toLowerCase()),
      removeHeader: (name: string) => headers.delete(name.toLowerCase()),
    }),
  );
  const request = stub<AuthenticatedRequest>(
    inheriting<object>(express.request, {
      method: 'GET',
      headers: sent,
      res: response,
      user,
    }),
  );
  return { request, response, headers };
}

/** Story Play with one shown image, which it reads only for a caller who does not hold it. */
function shown() {
  const read: string[] = [];
  const controller = new StoryIllustrationController(
    stub<StoryPlay>({
      illustrations: stub<StoryPlay['illustrations']>({
        readImage: (
          _actor: unknown,
          _at: unknown,
          holds?: (digest: string) => boolean,
        ) => {
          if (holds?.(DIGEST) === true) {
            return Promise.resolve({ digest: DIGEST, unchanged: true });
          }
          read.push(DIGEST);
          return Promise.resolve(PNG);
        },
      }),
    }),
  );
  return { controller, read };
}

const KEPT = { 'cache-control': 'private, no-cache', etag: TAG };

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
  const { request, response } = exchange();
  reply.value = PNG;
  const file = await controller.illustration(request, response, STORY, 2);
  assert.ok(file instanceof StreamableFile);
  assert.equal(file.options.type, 'image/png');
  assert.deepEqual([...(await buffer(file.getStream()))], [1, 2, 3]);
  assert.deepEqual(calls[0]?.slice(0, 3), [
    'readImage',
    { userId: 'user-1' },
    { storyId: STORY, passage: 2 },
  ]);
});

test('API-111 a shown image may be kept by the browser, under the tag of its digest', async () => {
  const { controller } = shown();
  const { request, response, headers } = exchange();
  await controller.illustration(request, response, STORY, 2);
  assert.deepEqual(Object.fromEntries(headers), KEPT);
  assert.equal(response.statusCode, 200);
});

test('API-112 a request that names the tag, weak, strong, in a list or as any, is answered 304 with no image read', async () => {
  for (const named of [TAG, `W/${TAG}`, `"other", W/${TAG}`, '*']) {
    const { controller, read } = shown();
    const { request, response, headers } = exchange({
      'if-none-match': named,
    });
    const answer = await controller.illustration(request, response, STORY, 2);
    assert.equal(answer, undefined, named);
    assert.equal(response.statusCode, 304);
    assert.deepEqual(Object.fromEntries(headers), KEPT);
    assert.deepEqual(read, []);
  }
});

test('API-112 a request that names another tag is answered with the image', async () => {
  const { controller, read } = shown();
  const { request, response } = exchange({ 'if-none-match': '"other"' });
  const answer = await controller.illustration(request, response, STORY, 2);
  assert.ok(answer instanceof StreamableFile);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(read, [DIGEST]);
});

test('API-113 a refused request leaves no tag and no header that lets the answer be kept', async () => {
  for (const sent of [{}, { 'if-none-match': TAG }]) {
    const { controller, reply } = illustrations();
    const { request, response, headers } = exchange(sent);
    reply.value = { refused: 'not_found' };
    await assert.rejects(
      controller.illustration(request, response, STORY, 2),
      refusal('not_found'),
    );
    assert.deepEqual(Object.fromEntries(headers), {});
  }
});

test('API-113 an image that cannot be read after its tag was compared leaves no tag', async () => {
  const controller = new StoryIllustrationController(
    stub<StoryPlay>({
      illustrations: stub<StoryPlay['illustrations']>({
        readImage: (
          _actor: unknown,
          _at: unknown,
          holds?: (digest: string) => boolean,
        ) => {
          holds?.(DIGEST);
          return Promise.reject(new StoryPlayUnavailable('image'));
        },
      }),
    }),
  );
  const { request, response, headers } = exchange({
    'if-none-match': '"other"',
  });
  await assert.rejects(
    controller.illustration(request, response, STORY, 2),
    StoryPlayUnavailable,
  );
  assert.deepEqual(Object.fromEntries(headers), {});
});

test('API-79 what Story Play does not find is the refusal of a missing story', async () => {
  const { controller, reply } = illustrations();
  const { request, response } = exchange();
  reply.value = { refused: 'not_found' };
  await assert.rejects(
    controller.illustration(request, response, STORY, 2),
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
  const { request, response } = exchange();
  const answer = controller.illustration(request, response, STORY, 2);
  await assert.rejects(answer, (error) => {
    assert.deepEqual(classifyProblem(error), {
      status: 503,
      code: 'unavailable',
    });
    return true;
  });
});

test('API-4 without Story Play an illustration answers unavailable', async () => {
  const controller = new StoryIllustrationController(undefined);
  const { request, response } = exchange();
  await assert.rejects(
    controller.illustration(request, response, STORY, 1),
    refusal('unavailable'),
  );
});

test('API-36 API-79 an image is never sniffed, and takes its owner tag from the query', () => {
  assert.deepEqual(declared(StoryIllustrationController, 'illustration'), {
    status: undefined,
    headers: {
      'X-Content-Type-Options': 'nosniff',
    },
    guards: ['OwnerQueryTagGuard'],
  });
});

test('API-120 API-111 the image of an offered picture is read at its number, and answered as one by passage is', async () => {
  const { controller, calls, reply } = illustrations();
  const { request, response, headers } = exchange();
  reply.value = PNG;
  const file = await controller.picture(request, response, {
    storyId: STORY,
    number: 2,
    offer: 3,
  });
  assert.ok(file instanceof StreamableFile);
  assert.deepEqual(calls[0]?.slice(0, 3), [
    'readImage',
    { userId: 'user-1' },
    { storyId: STORY, passage: 2, offer: 3 },
  ]);
  assert.deepEqual(Object.fromEntries(headers), KEPT);
  assert.deepEqual(declared(StoryIllustrationController, 'picture'), {
    status: undefined,
    headers: { 'X-Content-Type-Options': 'nosniff' },
    guards: ['OwnerQueryTagGuard'],
  });
});

test('API-121 a repeat after a failure answers out_of_date, which is a conflict', () => {
  assert.deepEqual(classifyProblem(new RefusalError('out_of_date')), {
    status: 409,
    code: 'out_of_date',
  });
});
