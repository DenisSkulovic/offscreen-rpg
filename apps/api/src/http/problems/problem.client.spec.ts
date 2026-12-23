import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Logger as NestCommonLogger } from '@nestjs/common';
import { createLogger } from '@offscreen/observability';
import {
  incoming,
  recordingResponse,
} from '../../../test/fixtures/http-exchange.js';
import { ProblemClient } from './problem.client.js';
import { RefusalError } from './refusal.errors.js';
import { REFUSAL_STATUS, isRefusalCode } from './refusal.rules.js';

const ID = '3f2b8c1e-9a4d-4c6f-8e2a-1b7d5f9c0a3e';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function record(value: unknown): Record<string, unknown> {
  assert.ok(isRecord(value));
  return value;
}

function sent(
  thrown: unknown,
  {
    id = ID,
    headersSent = false,
    headers = {},
  }: {
    id?: string | number;
    headersSent?: boolean;
    headers?: Record<string, string>;
  } = {},
  client = new ProblemClient(),
) {
  const { response, answer } = recordingResponse(headersSent, { ...headers });
  client.send(thrown, incoming({ id }), response);
  return answer;
}

function recording() {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    {
      write: (line: string) => lines.push(record(JSON.parse(line))),
    },
  );
  return { lines, client: new ProblemClient(logger) };
}

test('API-41 API-45 every table code is answered as Problem Details with its status, thrown here or by a package', () => {
  const waits: Partial<Record<string, string>> = {
    content_busy: '1',
    rate_limited: '5',
    retry_later: '5',
  };
  for (const code of Object.keys(REFUSAL_STATUS)) {
    assert.ok(isRefusalCode(code));
    const status = REFUSAL_STATUS[code];
    // A package refusal is the same value without the class.
    for (const thrown of [new RefusalError(code), { code }]) {
      const answer = sent(thrown);
      assert.equal(answer.status, status, code);
      assert.equal(answer.type, 'application/problem+json');
      const body = record(answer.body);
      assert.deepEqual(Object.keys(body), [
        'type',
        'title',
        'status',
        'code',
        'requestId',
      ]);
      assert.equal(body.type, 'about:blank');
      assert.equal(body.requestId, ID);
      assert.equal(body.status, status);
      assert.equal(body.code, code);
      assert.equal(answer.headers['Retry-After'], waits[code], code);
    }
  }
});

test('API-45 the exact wait a limiter has set is kept', () => {
  const answer = sent(new RefusalError('rate_limited'), {
    headers: { 'Retry-After': '42' },
  });
  assert.equal(answer.headers['Retry-After'], '42');
});

test('API-42 nothing from an error reaches the body', () => {
  const error = Object.assign(new Error('secret-canary'), {
    code: '23505',
    detail: 'secret-canary',
  });
  assert.deepEqual(sent(error).body, {
    type: 'about:blank',
    title: 'Internal Server Error',
    status: 500,
    code: 'internal_error',
    requestId: ID,
  });
});

test('API-42 the maximum a refusal carries is the one other field', () => {
  const answer = sent(new RefusalError('maximum_changed', { maximum: '12' }));
  assert.partialDeepStrictEqual(answer.body, { maximum: '12' });
});

test('API-42 API-47 a request id that is not of the generated form is neither sent nor logged', () => {
  for (const id of ['', 7, 'secret-canary', ID.toUpperCase()]) {
    const { lines, client } = recording();
    const answer = sent(new Error('x'), { id }, client);
    assert.equal('requestId' in record(answer.body), false, String(id));
    assert.equal(lines.length, 1);
    assert.equal('requestId' in record(lines[0]), false, String(id));
  }
});

test('API-43 a 5xx writes one record of its code, status and request id only', () => {
  const { lines, client } = recording();
  const unknown = Object.assign(new Error('secret-message'), {
    name: 'secret-name',
    stack: 'secret-stack',
    code: 'secret-code',
    cause: new Error('secret-cause'),
    detail: 'secret-property',
  });
  sent(unknown, {}, client);
  assert.equal(lines.length, 1);
  const [record = {}] = lines;
  assert.deepEqual(Object.keys(record).sort(), [
    'code',
    'level',
    'msg',
    'requestId',
    'service',
    'status',
    'time',
  ]);
  assert.partialDeepStrictEqual(record, {
    level: 'error',
    msg: 'request exception',
    code: 'internal_error',
    status: 500,
    requestId: ID,
  });
  assert.ok(!JSON.stringify(lines).includes('secret-'));
});

test('API-43 a refusal below 500 writes no record', () => {
  const { lines, client } = recording();
  sent(new RefusalError('not_available'), {}, client);
  assert.deepEqual(lines, []);
});

test('API-43 without a logger only an unclassified failure is reported, as fixed text', (t: TestContext) => {
  const reported = t.mock.method(
    NestCommonLogger.prototype,
    'error',
    () => undefined,
  );
  sent(new RefusalError('unavailable'));
  sent(new Error('secret-canary'));
  assert.deepEqual(
    reported.mock.calls.map((call) => call.arguments),
    [['unhandled request error']],
  );
});

test('API-44 a failure after the response started ends it with no diagnostic payload', () => {
  const { lines, client } = recording();
  const answer = sent(
    new RefusalError('content_busy'),
    { headersSent: true },
    client,
  );
  assert.deepEqual(answer, { headers: {}, ended: true });
  assert.equal(lines.length, 1);
});
