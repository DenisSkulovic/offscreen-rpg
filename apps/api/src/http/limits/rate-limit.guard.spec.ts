import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { ThrottlerStorage } from '@nestjs/throttler';
import {
  incoming,
  recordingResponse,
} from '../../../test/fixtures/http-exchange.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../problems/refusal.errors.js';
import { RateLimitGuard, StoryWork } from './rate-limit.guard.js';
import { isStoryWork } from './rate-limit.rules.js';

const start = (): void => undefined;
const read = (): void => undefined;
StoryWork()(Object, 'start', { value: start });

const context = (handler: () => void, ...args: unknown[]): ExecutionContext =>
  new ExecutionContextHost(args, Object, handler);

/** One request through the guard over a storage that answers it is blocked for so long, or not. */
function guarded(blockedFor: number | undefined) {
  const storage = stub<ThrottlerStorage>({
    increment: () =>
      Promise.resolve({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: blockedFor !== undefined,
        timeToBlockExpire: blockedFor ?? 0,
      }),
  });
  const guard = new RateLimitGuard(
    { throttlers: [{ ttl: 1000, limit: 1 }], setHeaders: false },
    storage,
    new Reflector(),
  );
  const { response, answer } = recordingResponse();
  const request = incoming({ ip: '10.0.0.1' });
  const activation = guard.canActivate(context(read, request, response));
  return { activation, answer };
}

test('API-27 a route marked as story work is told apart from an unmarked one', () => {
  assert.equal(isStoryWork(context(start)), true);
  assert.equal(isStoryWork(context(read)), false);
});

test('API-28 a request within its limit passes without Retry-After', async () => {
  const { activation, answer } = guarded(undefined);
  assert.equal(await activation, true);
  assert.deepEqual(answer.headers, {});
});

test('API-27 API-45 a request over a limit is refused as rate_limited with Retry-After of at least one second', async () => {
  for (const [blockedFor, header] of [
    [7, '7'],
    [0, '1'],
  ] as const) {
    const { activation, answer } = guarded(blockedFor);
    await assert.rejects(activation, (error) => {
      assert.ok(error instanceof RefusalError);
      assert.equal(error.code, 'rate_limited');
      return true;
    });
    assert.equal(answer.headers['Retry-After'], header);
  }
});
