import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HttpException, NotFoundException } from '@nestjs/common';
import { createAuthnServices } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { AuthorityDenied } from '@offscreen/stories';
import { createApp } from '../dist/src/app.js';
import { readConfig, readStoryConfig } from '../dist/src/config/env.schema.js';
import { REFUSAL_STATUS } from '../dist/src/http/problems/refusal.rules.js';
import { RefusalError } from '../dist/src/http/problems/refusal.errors.js';
import { inMemory } from './fixtures/in-memory.mjs';

/** A stored body that could not be read, as a handler refuses it. */
const contentRefusal = (outcome) =>
  new RefusalError(outcome === 'busy' ? 'content_busy' : 'content_unavailable');

const scriptedRoute = JSON.parse(
  readFileSync(
    new URL('../../../infra/development/scripted-route.json', import.meta.url),
    'utf8',
  ),
);
const ORIGIN = 'http://localhost:3000';

/** One probe route that throws whatever the case provides, through the real global filter. */
async function withThrowing(run, { logger } = {}) {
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
  const app = await createApp(database, { auth, sessions }, ORIGIN, { logger });
  let thrown;
  app
    .getHttpAdapter()
    .getInstance()
    .get('/api/probe', (request, response) => {
      if (request.query.stream) response.write('partial');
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
        retryAfter: response.headers.get('retry-after'),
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

test('API-41 every table code maps to its status', async () => {
  await withThrowing(async (get) => {
    for (const [code, status] of Object.entries(REFUSAL_STATUS)) {
      const response = await get(new RefusalError(code));
      assertProblem(response, status, code);
      assert.equal(
        response.retryAfter,
        {
          content_busy: '1',
          rate_limited: '5',
          retry_later: '5',
        }[code] ?? null,
      );
      // A package refusal is the same value without the class.
      assertProblem(await get({ code }), status, code);
    }
  });
});

test('API-42 API-46 unknown outcomes and content outcomes are sanitized 503s', async () => {
  await withThrowing(async (get) => {
    assertProblem(
      await get({ status: 'commitUnknown' }),
      503,
      'outcome_unknown',
    );
    for (const outcome of ['erased', 'corrupt']) {
      assertProblem(
        await get(contentRefusal(outcome)),
        503,
        'content_unavailable',
      );
    }
    const busy = await get(contentRefusal('busy'));
    assertProblem(busy, 503, 'content_busy');
    assert.equal(busy.retryAfter, '1');
  });
});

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

test('API-42 nothing from an error reaches the body', async () => {
  await withThrowing(async (get) => {
    const sql = Object.assign(new Error('select secret-canary'), {
      code: '23505',
      status: 409,
    });
    for (const value of [
      sql,
      new Error('secret-canary'),
      'secret-canary',
      { code: 'toString', message: 'secret-canary' },
    ]) {
      const response = await get(value);
      assertProblem(response, 500, 'internal_error');
      assert.ok(!response.text.includes('secret-canary'));
    }
    const framework = await get(
      new HttpException({ code: 'secret-canary', detail: 'x' }, 409),
    );
    assertProblem(framework, 409, 'invalid_request');
    assert.ok(!framework.text.includes('secret-canary'));
  });
});

test('API-43 each 5xx writes one diagnostic of its classification and request id only', async () => {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  const unknown = Object.assign(new Error('secret-message'), {
    name: 'secret-name',
    stack: 'secret-stack',
    code: 'secret-code',
    cause: new Error('secret-cause'),
    detail: 'secret-property',
  });
  const cases = [
    { thrown: unknown, status: 500, code: 'internal_error' },
    {
      thrown: { status: 'commitUnknown' },
      status: 503,
      code: 'outcome_unknown',
    },
    { thrown: contentRefusal('busy'), status: 503, code: 'content_busy' },
    { thrown: new AuthorityDenied(), status: 404, code: 'not_available' },
    {
      thrown: new HttpException({ code: 'secret-code' }, 409),
      status: 409,
      code: 'invalid_request',
    },
    // The headers are already out as 200 when this one fails.
    { thrown: unknown, status: 500, code: 'internal_error', stream: true },
  ];
  await withThrowing(
    async (get) => {
      for (const { thrown, status, code, stream } of cases) {
        const query = `token=secret-url${stream ? '&stream=1' : ''}`;
        const response = await get(thrown, `/api/probe?${query}`);
        if (stream) {
          assert.equal(response.status, 200);
          assert.equal(response.text, 'partial');
        } else {
          assertProblem(response, status, code);
        }
      }
    },
    { logger },
  );

  const completions = lines.filter((line) =>
    ['request completed', 'request failed'].includes(line.msg),
  );
  assert.equal(completions.length, cases.length);
  const expected = cases.flatMap(({ status, code }, index) =>
    status >= 500
      ? [{ code, status, requestId: completions[index].requestId }]
      : [],
  );
  const diagnostics = lines.filter((line) => line.msg === 'request exception');
  assert.deepEqual(
    diagnostics.map(({ code, status, requestId }) => ({
      code,
      status,
      requestId,
    })),
    expected,
  );
  for (const record of diagnostics) {
    assert.equal(record.level, 'error');
    assert.match(record.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(Object.keys(record).sort(), [
      'code',
      'level',
      'msg',
      'requestId',
      'service',
      'status',
      'time',
    ]);
  }
  assert.ok(!JSON.stringify(lines).includes('secret-'));
});

test('API-5 API-6 configuration rejects invalid ports without echoing supplied values', () => {
  for (const port of ['', '0', '-1', '65536', '3.5', 'secret-value']) {
    assert.throws(() => readConfig({ API_PORT: port }), {
      message: 'Invalid API configuration: API_PORT',
    });
  }
  const { host, port } = readConfig({});
  assert.deepEqual({ host, port }, { host: '127.0.0.1', port: 3001 });
  assert.equal(readConfig({ API_PORT: '4000' }).port, 4000);
});

test('API-6 API-7 story configuration is absent or complete and reports names only', () => {
  assert.equal(readStoryConfig({}), undefined);
  for (const payloadCodecKeys of ['{"secret-canary', 'secret-canary']) {
    assert.throws(
      () =>
        readStoryConfig({
          STARTER_CONTENT_DIR: '/srv/starter',
          PAYLOAD_CODEC_KEYS: payloadCodecKeys,
        }),
      (error) =>
        error.message.includes('Invalid API configuration') &&
        !error.message.includes('secret-canary'),
    );
  }
});

test('API-7 SP-122 a scripted writer route is accepted only in the development deployment', () => {
  const env = {
    STARTER_CONTENT_DIR: '/srv/starter',
    TEMPORAL_ADDRESS: '127.0.0.1:7233',
    TEMPORAL_NAMESPACE: 'default',
    TEMPORAL_TASK_QUEUE: 'story',
    PAYLOAD_CODEC_KEYS: JSON.stringify({
      current: { id: 'k', key: Buffer.alloc(32, 1).toString('base64url') },
      previous: [],
    }),
    WRITER_ROUTES: JSON.stringify({ scripted: scriptedRoute }),
    REDIS_URL: 'redis://cache:secret-canary@127.0.0.1:6379',
    OBJECT_STORAGE_BUCKET: 'bucket',
    OBJECT_STORAGE_REGION: 'us-east-1',
    OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:9',
    OBJECT_STORAGE_ACCESS_KEY_ID: 'a',
    OBJECT_STORAGE_SECRET_ACCESS_KEY: 'b',
  };
  assert.ok(
    readStoryConfig({ ...env, OFFSCREEN_DEPLOYMENT: 'development-poc' }),
  );
  for (const deployment of [undefined, 'staging', 'production']) {
    assert.throws(
      () => readStoryConfig({ ...env, OFFSCREEN_DEPLOYMENT: deployment }),
      /Invalid API configuration: WRITER_ROUTES, OFFSCREEN_DEPLOYMENT/,
    );
  }
});
