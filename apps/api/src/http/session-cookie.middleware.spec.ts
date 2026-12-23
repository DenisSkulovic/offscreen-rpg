import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  incoming,
  recordingResponse,
} from '../../test/fixtures/http-exchange.js';
import { ProblemClient } from './problems/problem.client.js';
import { SessionCookieMiddleware } from './session-cookie.middleware.js';

const cookie = new SessionCookieMiddleware(new ProblemClient());

function pass(headers: Record<string, string>) {
  const { response, answer } = recordingResponse();
  let passed = false;
  cookie.use(incoming({ headers }), response, () => (passed = true));
  return { passed, ...answer };
}

test('API-13 a request that presents the session cookie passes', () => {
  const presented = pass({ cookie: 'a.session_token=1' });
  assert.equal(presented.passed, true);
  assert.equal(presented.status, undefined);
});

test('API-13 a request without the session cookie answers 401', () => {
  for (const headers of [{}, { cookie: 'theme=dark; csrf_token=1' }]) {
    const refused = pass(headers);
    assert.equal(refused.passed, false);
    assert.equal(refused.status, 401);
    assert.partialDeepStrictEqual(refused.body, { code: 'unauthenticated' });
  }
});
