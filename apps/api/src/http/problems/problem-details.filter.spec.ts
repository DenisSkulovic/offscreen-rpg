import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpException, type HttpServer } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import {
  incoming,
  recordingResponse,
} from '../../../test/fixtures/http-exchange.js';
import { stub } from '../../../test/fixtures/stub.js';
import { ProblemClient } from './problem.client.js';
import { ProblemDetailsFilter } from './problem-details.filter.js';
import { RefusalError } from './refusal.errors.js';

function caught(originalUrl: string, exception: unknown) {
  const native: unknown[][] = [];
  const server = stub<HttpServer>({
    isHeadersSent: () => false,
    reply: (...args: unknown[]) => void native.push(args),
  });
  const filter = new ProblemDetailsFilter(server, new ProblemClient());
  const { response, answer } = recordingResponse();
  filter.catch(
    exception,
    new ExecutionContextHost([incoming({ originalUrl }), response]),
  );
  return { native, response, answer };
}

test('API-41 an exception under /api is answered as Problem Details', () => {
  const { native, answer } = caught(
    '/api/stories',
    new RefusalError('forbidden'),
  );
  assert.equal(answer.status, 403);
  assert.equal(answer.type, 'application/problem+json');
  assert.partialDeepStrictEqual(answer.body, { code: 'forbidden' });
  assert.deepEqual(native, []);
});

test("API-41 a route outside /api keeps Nest's native body", () => {
  for (const url of ['/health/ready', '/apix']) {
    const exception = new HttpException({ status: 'error' }, 503);
    const { native, response, answer } = caught(url, exception);
    assert.deepEqual(native, [[response, { status: 'error' }, 503]], url);
    assert.deepEqual(answer, { headers: {} });
  }
});
