import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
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

// Written out, not read from the source table: a changed status there must fail here.
const CODES_BY_STATUS = {
  400: [
    'invalid_request',
    'web_owner_malformed',
    'invalid_signature',
    'livemode_refused',
  ],
  401: ['unauthenticated'],
  402: ['allowance_used_up'],
  403: ['forbidden', 'invalid_origin'],
  404: ['not_available', 'not_found'],
  409: [
    'restore_expired',
    'already_subscribed',
    'no_customer',
    'membership_ending',
    'allowance_revision_mismatch',
    'allowance_command_conflict',
    'allowance_unavailable',
    'freeze_revision_mismatch',
    'freeze_command_conflict',
    'start_conflict',
    'already_chosen',
    'out_of_date',
    'not_retryable',
    'being_written',
    'decision_open',
    'setup_too_large',
    'steps_running',
    'pictures_running',
    'web_owner_changed',
  ],
  413: ['body_too_large'],
  415: ['unsupported_media_type'],
  422: [
    'profile_unavailable',
    'mode_unavailable',
    'inspection_unavailable',
    'not_offered',
    'starter_unavailable',
  ],
  428: ['web_owner_required'],
  429: ['rate_limited'],
  500: ['internal_error'],
  502: ['billing_failed'],
  503: [
    'retry_later',
    'writing_unavailable',
    'writing_paused',
    'unavailable',
    'outcome_unknown',
    'content_busy',
  ],
};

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
  const expected = Object.entries(CODES_BY_STATUS).flatMap(([status, codes]) =>
    codes.map((code) => ({ code, status: Number(status) })),
  );
  assert.deepEqual(
    expected.map(({ code }) => code).sort(),
    Object.keys(REFUSAL_STATUS).sort(),
  );
  for (const { code, status } of expected) {
    assert.ok(isRefusalCode(code));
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

test('API-43 without a logger only an unclassified failure is reported, as fixed text', () => {
  const reported = vi
    .spyOn(NestCommonLogger.prototype, 'error')
    .mockImplementation(() => undefined);
  sent(new RefusalError('unavailable'));
  sent(new Error('secret-canary'));
  assert.deepEqual(reported.mock.calls, [['unhandled request error']]);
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

/** GitHub's return to the sign-in callback, the one navigation a person sees the answer of. */
const CALLBACK = { method: 'GET', path: '/api/auth/callback/github' };

test.each([
  { failure: 'a refusal', thrown: new RefusalError('invalid_request') },
  { failure: 'the limit', thrown: new RefusalError('rate_limited') },
  { failure: 'a draining process', thrown: new RefusalError('unavailable') },
  { failure: 'an unexpected failure', thrown: new Error('secret-canary') },
])(
  'API-88 $failure of the sign-in callback leads to the sign-in page instead of an error body',
  ({ thrown }) => {
    const { response, answer } = recordingResponse();

    new ProblemClient().send(thrown, incoming(CALLBACK), response);

    assert.deepEqual(answer, {
      headers: {},
      status: 302,
      location: '/sign-in?error=signin',
    });
  },
);

test('API-43 API-88 a 5xx that the redirect replaces still writes its one record', () => {
  const { lines, client } = recording();
  const { response } = recordingResponse();

  client.send(new Error('secret-canary'), incoming(CALLBACK), response);

  assert.equal(lines.length, 1);
  assert.partialDeepStrictEqual(lines[0], {
    msg: 'request exception',
    code: 'internal_error',
    status: 500,
  });
});

test.each([
  { method: 'POST', path: '/api/auth/sign-in/social' },
  { method: 'POST', path: '/api/auth/sign-out' },
  { method: 'HEAD', path: '/api/auth/callback/github' },
  { method: 'GET', path: '/api/me' },
])(
  'API-41 API-88 a failure of $method $path keeps its problem body',
  (request) => {
    const { response, answer } = recordingResponse();

    new ProblemClient().send(
      new RefusalError('unavailable'),
      incoming(request),
      response,
    );

    assert.equal(answer.status, 503);
    assert.equal(answer.type, 'application/problem+json');
    assert.equal(answer.location, undefined);
  },
);

test('API-130 too many at once is answered 409 with its own code', () => {
  for (const code of ['steps_running', 'pictures_running']) {
    const answer = sent({ code });
    assert.equal(answer.status, 409, code);
    assert.equal(record(answer.body).code, code);
  }
});
