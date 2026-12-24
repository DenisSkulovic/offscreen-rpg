import assert from 'node:assert/strict';
import { test } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { AuthorityDenied } from '@offscreen/stories';
import { z } from 'zod';
import { RefusalError } from '../../src/http/problems/refusal.errors.js';
import { withApp } from '../fixtures/api-app.js';

type Answer = Readonly<{ status: number; type: string; text: string }>;

/** One probe route that throws whatever the case provides, through the real global filter. */
async function withThrowing(
  run: (
    get: (value: Error | undefined, path?: string) => Promise<Answer>,
  ) => Promise<void>,
): Promise<void> {
  let thrown: Error | undefined;
  await withApp(
    {
      prepare: (app) => {
        app
          .getHttpAdapter()
          .getInstance()
          .get('/api/probe', () => {
            throw thrown ?? new Error('the case gave nothing to throw');
          });
      },
    },
    async ({ fetch, url }) => {
      await run(async (value, path = '/api/probe') => {
        thrown = value;
        const response = await fetch(`${url}${path}`);
        return {
          status: response.status,
          type: response.headers.get('content-type') ?? '',
          text: await response.text(),
        };
      });
    },
  );
}

const problem = z.record(z.string(), z.unknown());

function assertProblem(response: Answer, status: number, code: string) {
  assert.equal(response.status, status, code);
  assert.match(response.type, /^application\/problem\+json/);
  const body = problem.parse(JSON.parse(response.text));
  assert.deepEqual(Object.keys(body), [
    'type',
    'title',
    'status',
    'code',
    'requestId',
  ]);
  assert.match(String(body.requestId), /^[0-9a-f-]{36}$/);
  assert.equal(body.status, status);
  assert.equal(body.code, code);
}

/** The body without its request id, which differs on every response. */
const concealedBody = ({ text }: Answer) =>
  text.replace(/"requestId":"[0-9a-f-]{36}"/, '"requestId":""');

test('API-21 denied authority and a missing resource are byte-identical apart from the request id', async () => {
  await withThrowing(async (get) => {
    const denied = new AuthorityDenied();
    const first = await get(denied);
    assertProblem(first, 404, 'not_available');
    for (const missing of [
      new RefusalError('not_available'),
      new NotFoundException('story secret-canary'),
    ]) {
      assert.equal(concealedBody(await get(missing)), concealedBody(first));
    }
    assert.equal(
      concealedBody(await get(undefined, '/api/nothing')),
      concealedBody(first),
    );
  });
});
