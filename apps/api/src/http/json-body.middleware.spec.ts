import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  incoming,
  recordingResponse,
} from '../../test/fixtures/http-exchange.js';
import { JsonBodyMiddleware } from './json-body.middleware.js';
import { BILLING_WEBHOOK_PATH } from './origin.middleware.js';
import { ProblemClient } from './problems/problem.client.js';

const json = new JsonBodyMiddleware(new ProblemClient());

function pass(
  path: string,
  type: string | false,
  headers: Record<string, string>,
) {
  const { response, answer } = recordingResponse();
  const request = incoming({
    path,
    headers,
    // Express answers the asked type when the body is of it.
    is: () => type,
  });
  let passed = false;
  json.use(request, response, () => (passed = true));
  return { passed, ...answer };
}

test('API-12 a body of another type answers 415, whether its length is declared or chunked', () => {
  for (const headers of [
    { 'content-length': '2' },
    { 'transfer-encoding': 'chunked' },
  ]) {
    const refused = pass('/stories', false, headers);
    assert.equal(refused.passed, false);
    assert.equal(refused.status, 415);
    assert.partialDeepStrictEqual(refused.body, {
      code: 'unsupported_media_type',
    });
  }
});

test('API-12 no body and a JSON body pass', () => {
  assert.equal(pass('/stories', false, {}).passed, true);
  // What a browser sends for no body.
  assert.equal(pass('/stories', false, { 'content-length': '0' }).passed, true);
  assert.equal(
    pass('/stories', 'application/json', { 'content-length': '2' }).passed,
    true,
  );
});

test('API-12 the authentication routes and the raw webhook keep their own parsers', () => {
  for (const path of ['/auth/sign-out', BILLING_WEBHOOK_PATH]) {
    assert.equal(
      pass(path, false, { 'content-length': '2' }).passed,
      true,
      path,
    );
  }
});
