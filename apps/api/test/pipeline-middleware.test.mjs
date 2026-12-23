import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JsonBodyMiddleware } from '../dist/src/http/json-body.middleware.js';
import { OriginMiddleware } from '../dist/src/http/origin.middleware.js';
import { SessionCookieMiddleware } from '../dist/src/http/session-cookie.middleware.js';
import { AuthRateLimitMiddleware } from '../dist/src/http/limits/auth-rate-limit.middleware.js';
import { ProblemClient } from '../dist/src/http/problems/problem.client.js';

const ORIGIN = 'https://web.test';

function answer() {
  const sent = { headers: {} };
  const response = {
    headersSent: false,
    setHeader: (name, value) => (sent.headers[name] = value),
    hasHeader: (name) => name in sent.headers,
    status(status) {
      sent.status = status;
      return response;
    },
    type: () => response,
    send(body) {
      sent.body = JSON.parse(body);
    },
    end() {
      sent.ended = true;
    },
  };
  return { sent, response };
}

const pass = (middleware, request) => {
  const { sent, response } = answer();
  let passed = false;
  middleware.use(request, response, () => (passed = true));
  return { passed, ...sent };
};

test('API-10 API-11 API-35 the origin middleware refuses HEAD and a foreign change, and marks the rest', () => {
  const origin = new OriginMiddleware(ORIGIN, new ProblemClient());
  assert.deepEqual(pass(origin, { method: 'HEAD', path: '/me' }), {
    passed: false,
    headers: {},
    status: 404,
    ended: true,
  });
  const foreign = pass(origin, { method: 'POST', path: '/x', headers: {} });
  assert.equal(foreign.body.code, 'invalid_origin');
  assert.equal(foreign.passed, false);
  for (const path of ['/auth/sign-out', '/billing/webhook']) {
    assert.equal(
      pass(origin, { method: 'POST', path, headers: {} }).passed,
      true,
    );
  }
  const request = { method: 'GET', path: '/me', headers: {} };
  const read = pass(origin, request);
  assert.equal(read.passed, true);
  assert.equal(read.headers['Cache-Control'], 'no-store');
  assert.equal(request.headers['x-offscreen-client-ip'], '127.0.0.1');
});

test('API-13 the session cookie middleware passes only a request that presents the cookie', () => {
  const cookie = new SessionCookieMiddleware(new ProblemClient());
  assert.equal(
    pass(cookie, { headers: { cookie: 'a.session_token=1' } }).passed,
    true,
  );
  assert.equal(pass(cookie, { headers: {} }).body.code, 'unauthenticated');
});

test('API-12 the JSON body middleware refuses a body of another type', () => {
  const json = new JsonBodyMiddleware(new ProblemClient());
  const request = (path, type, length) => ({
    path,
    headers: { 'content-length': length },
    is: () => type,
  });
  assert.equal(
    pass(json, request('/stories', 'text/plain', '2')).body.code,
    'unsupported_media_type',
  );
  for (const admitted of [
    request('/stories', 'text/plain', '0'),
    request('/stories', 'application/json', '2'),
    request('/auth/sign-out', 'text/plain', '2'),
    request('/billing/webhook', 'text/plain', '2'),
  ]) {
    assert.equal(pass(json, admitted).passed, true);
  }
});

test('API-28 the authentication limit counts per operation and address', async () => {
  const keys = [];
  const storage = {
    async increment(key) {
      keys.push(key);
      return { isBlocked: keys.length > 1, timeToBlockExpire: 7 };
    },
  };
  const limit = new AuthRateLimitMiddleware(storage, new ProblemClient());
  const request = { path: '/api/auth/sign-out', ip: '10.0.0.1' };
  const first = answer();
  await new Promise((done) => limit.use(request, first.response, done));
  const second = answer();
  limit.use(request, second.response, () => assert.fail('blocked'));
  await new Promise((done) => setImmediate(done));
  assert.equal(second.sent.status, 429);
  assert.equal(second.sent.headers['Retry-After'], '7');
  assert.equal(keys[0], 'auth:/api/auth/sign-out:address:10.0.0.1');
});
