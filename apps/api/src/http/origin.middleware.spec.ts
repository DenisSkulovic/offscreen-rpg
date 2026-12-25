import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Request } from 'express';
import {
  incoming,
  recordingResponse,
} from '../../test/fixtures/http-exchange.js';
import { BILLING_WEBHOOK_PATH, OriginMiddleware } from './origin.middleware.js';
import { ProblemClient } from './problems/problem.client.js';

const ORIGIN = 'https://web.test';
const origin = new OriginMiddleware(ORIGIN, new ProblemClient());

function pass(parts: Partial<Request>) {
  const { response, answer } = recordingResponse();
  const request = incoming(parts);
  let passed = false;
  origin.use(request, response, () => (passed = true));
  return { passed, request, ...answer };
}

test('API-10 HEAD answers 404 without reaching a route', () => {
  const head = pass({ method: 'HEAD', path: '/me' });
  assert.equal(head.passed, false);
  assert.equal(head.status, 404);
  assert.equal(head.ended, true);
  assert.deepEqual(head.headers, {});
});

test('API-11 API-35 a change from a foreign or absent origin answers 403 invalid_origin, uncached', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    for (const headers of [{}, { origin: 'https://evil.test' }]) {
      const foreign = pass({ method, path: '/x', headers, ip: '10.0.0.1' });
      assert.equal(foreign.passed, false, method);
      assert.equal(foreign.status, 403);
      assert.partialDeepStrictEqual(foreign.body, { code: 'invalid_origin' });
      assert.equal(foreign.headers['Cache-Control'], 'no-store');
    }
  }
});

test('API-11 a change from the Web origin passes', () => {
  const own = pass({
    method: 'POST',
    path: '/x',
    headers: { origin: ORIGIN },
    ip: '10.0.0.1',
  });
  assert.equal(own.passed, true);
  assert.equal(own.status, undefined);
});

test('API-11 API-77 the authentication routes and the billing webhook pass without an origin', () => {
  for (const path of ['/auth/sign-out', BILLING_WEBHOOK_PATH]) {
    const exempt = pass({ method: 'POST', path, headers: {}, ip: '10.0.0.1' });
    assert.equal(exempt.passed, true, path);
  }
});

test('API-30 API-35 API-84 a read passes, uncached and marked with the address Express trusts, not the one the caller sent', () => {
  const read = pass({
    method: 'GET',
    path: '/me',
    headers: { 'x-offscreen-client-ip': '6.6.6.6' },
    ip: '10.0.0.1',
  });
  assert.equal(read.passed, true);
  assert.equal(read.headers['Cache-Control'], 'no-store');
  assert.equal(read.request.headers['x-offscreen-client-ip'], '10.0.0.1');
});

test('API-30 a request whose socket is gone is marked with the loopback address', () => {
  const read = pass({
    method: 'GET',
    path: '/me',
    headers: {},
    ip: undefined,
  });
  assert.equal(read.passed, true);
  assert.equal(read.request.headers['x-offscreen-client-ip'], '127.0.0.1');
});
