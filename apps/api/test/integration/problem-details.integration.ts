import assert from 'node:assert/strict';
import { test } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { AuthorityDenied } from '@offscreen/stories';
import { z } from 'zod';
import { RefusalError } from '../../src/http/problems/refusal.errors.js';
import {
  COOKIE,
  ORIGIN,
  signedIn,
  withApp,
  type Served,
} from '../fixtures/api-app.js';
import { capturedLog } from '../fixtures/observation-log.js';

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

/** Sends a command to the authentication mount as a browser with a session would. */
const authCommand =
  ({ fetch, url, owner }: Served) =>
  async (path: string, body: object, origin = ORIGIN): Promise<Answer> => {
    const response = await fetch(`${url}/api/auth/${path}`, {
      method: 'POST',
      headers: {
        origin,
        cookie: COOKIE,
        'x-offscreen-owner': owner,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      type: response.headers.get('content-type') ?? '',
      text: await response.text(),
    };
  };

test('API-41 API-42 a refusal by the authentication mount is Problem Details without the code of the SDK', async () => {
  await withApp({}, async (client) => {
    const send = authCommand(client);
    const parameters = { provider: 'github', scopes: ['repo'] };
    assertProblem(
      await send('sign-in/social', parameters),
      400,
      'invalid_request',
    );
    assertProblem(
      await send('sign-out', {}, 'http://evil.example'),
      403,
      'forbidden',
    );
  });
});

test('API-41 API-43 a sign-out that cannot be confirmed is Problem Details and one log record', async () => {
  const { lines, logger } = capturedLog();
  // The session is found, and the stub database cannot delete it (AN-28).
  await withApp({ lookup: signedIn, logger }, async (client) => {
    const failed = await authCommand(client)('sign-out', {});
    assertProblem(failed, 503, 'unavailable');
    const { requestId } = problem.parse(JSON.parse(failed.text));
    assert.deepEqual(
      lines
        .filter(({ msg }) => msg === 'request exception')
        .map((line) => [line.code, line.status, line.requestId]),
      [['unavailable', 503, requestId]],
    );
  });
});
