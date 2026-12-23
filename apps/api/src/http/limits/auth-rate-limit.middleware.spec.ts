import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ThrottlerStorage } from '@nestjs/throttler';
import {
  incoming,
  recordingResponse,
} from '../../../test/fixtures/http-exchange.js';
import { stub } from '../../../test/fixtures/stub.js';
import { ProblemClient } from '../problems/problem.client.js';
import { AuthRateLimitMiddleware } from './auth-rate-limit.middleware.js';

type Hit = Parameters<ThrottlerStorage['increment']>;

/** Runs one request against a storage with the given answer, until it passes or is answered. */
async function hit(answerOfStorage: () => Promise<number | undefined>) {
  const hits: Hit[] = [];
  const storage = stub<ThrottlerStorage>({
    increment: async (...args: Hit) => {
      hits.push(args);
      const blockedFor = await answerOfStorage();
      return {
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: blockedFor !== undefined,
        timeToBlockExpire: blockedFor ?? 0,
      };
    },
  });
  const limit = new AuthRateLimitMiddleware(storage, new ProblemClient());
  const { response, answer } = recordingResponse();
  const passed: unknown[][] = [];
  limit.use(
    incoming({ path: '/api/auth/sign-out', ip: '10.0.0.1' }),
    response,
    (...args: unknown[]) => passed.push(args),
  );
  await new Promise((done) => setImmediate(done));
  return { hits, passed, ...answer };
}

test('API-28 the authentication limit counts per operation and address, and passes a request within it', async () => {
  const within = await hit(() => Promise.resolve(undefined));
  assert.deepEqual(within.hits, [
    [
      'auth:/api/auth/sign-out:address:10.0.0.1',
      60_000,
      30,
      60_000,
      'auth-address',
    ],
  ]);
  assert.deepEqual(within.passed, [[]]);
  assert.equal(within.status, undefined);
});

test('API-28 API-45 a request over the limit answers 429 rate_limited with the exact wait', async () => {
  const over = await hit(() => Promise.resolve(7));
  assert.deepEqual(over.passed, []);
  assert.equal(over.status, 429);
  assert.partialDeepStrictEqual(over.body, { code: 'rate_limited' });
  assert.equal(over.headers['Retry-After'], '7');
});

test('API-45 Retry-After is at least one second', async () => {
  const over = await hit(() => Promise.resolve(0));
  assert.equal(over.headers['Retry-After'], '1');
});

test('API-28 a storage that fails hands its error on and does not pass the request as within the limit', async () => {
  const failure = new Error('storage down');
  const failed = await hit(() => Promise.reject(failure));
  assert.deepEqual(failed.passed, [[failure]]);
  assert.equal(failed.status, undefined);
});
