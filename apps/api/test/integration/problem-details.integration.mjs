import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { createAuthnServices } from '@offscreen/authn';
import { AuthorityDenied } from '@offscreen/stories';
import { createApp } from '../../dist/src/app.js';
import { RefusalError } from '../../dist/src/http/problems/refusal.errors.js';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';

/** One probe route that throws whatever the case provides, through the real global filter. */
async function withThrowing(run) {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'problem-details-only-placeholder-secret',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  let thrown;
  app
    .getHttpAdapter()
    .getInstance()
    .get('/api/probe', () => {
      throw thrown;
    });
  const { fetch, url } = await inMemory(app);
  try {
    return await run(async (value, path = '/api/probe') => {
      thrown = value;
      const response = await fetch(`${url}${path}`);
      return {
        status: response.status,
        type: response.headers.get('content-type'),
        text: await response.text(),
      };
    });
  } finally {
    await app.close();
  }
}

function assertProblem(response, status, code) {
  assert.equal(response.status, status, code);
  assert.match(response.type, /^application\/problem\+json/);
  const body = JSON.parse(response.text);
  assert.deepEqual(Object.keys(body), [
    'type',
    'title',
    'status',
    'code',
    'requestId',
  ]);
  assert.match(body.requestId, /^[0-9a-f-]{36}$/);
  assert.equal(body.status, status);
  assert.equal(body.code, code);
}

/** The body without its request id, which differs on every response. */
const concealedBody = ({ text }) =>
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
