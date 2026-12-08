import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpException, NotFoundException } from '@nestjs/common';
import { createAuth } from '@offscreen/authn';
import { AuthorityDenied } from '@offscreen/stories';
import { createApp } from '../dist/src/app.js';
import { readStoryConfig } from '../dist/src/config/env.schema.js';
import {
  REFUSAL_STATUS,
  RefusalError,
  contentRefusal,
} from '../dist/src/http/refusal-codes.js';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';

/** One probe route that throws whatever the case provides, through the real global filter. */
async function withThrowing(run) {
  const database = { close: async () => {}, db: {} };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'problem-details-only-placeholder-secret',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, auth, ORIGIN);
  let thrown;
  app
    .getHttpAdapter()
    .getInstance()
    .get('/api/probe', () => {
      throw thrown;
    });
  await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl();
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
  assert.deepEqual(Object.keys(body), ['type', 'title', 'status', 'code']);
  assert.equal(body.status, status);
  assert.equal(body.code, code);
}

test('every table code maps to its status', async () => {
  await withThrowing(async (get) => {
    for (const [code, status] of Object.entries(REFUSAL_STATUS)) {
      const response = await get(new RefusalError(code));
      assertProblem(response, status, code);
      assert.equal(response.retryAfter, code === 'content_busy' ? '1' : null);
      // A package refusal is the same value without the class.
      assertProblem(await get({ code }), status, code);
    }
  });
});

test('unknown outcomes and content outcomes are sanitized 503s', async () => {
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

test('denied authority and a missing resource are byte-identical', async () => {
  await withThrowing(async (get) => {
    const denied = new AuthorityDenied();
    const first = await get(denied);
    assertProblem(first, 404, 'not_available');
    for (const missing of [
      new RefusalError('not_available'),
      new NotFoundException('story secret-canary'),
    ]) {
      assert.equal((await get(missing)).text, first.text);
    }
    assert.equal((await get(undefined, '/api/nothing')).text, first.text);
  });
});

test('nothing from an error reaches the body', async () => {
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

const STORY_ENV = {
  STORY_QUOTE_KEYS: JSON.stringify({
    current: { kid: 'k1', key: Buffer.alloc(32, 7).toString('base64url') },
    previous: [],
  }),
  REDIS_URL: 'redis://user:placeholder@127.0.0.1:6379',
  STARTER_CONTENT_DIR: '/srv/starter',
  TEMPORAL_ADDRESS: '127.0.0.1:7233',
  TEMPORAL_NAMESPACE: 'default',
  TEMPORAL_TASK_QUEUE: 'story',
  PAYLOAD_CODEC_KEYS: JSON.stringify({
    current: { id: 'k1', key: Buffer.alloc(32, 8).toString('base64url') },
  }),
  MODELS_TRANSPORT: 'scripted',
  WRITER_ROUTE: JSON.stringify({
    transport: 'scripted',
    routeId: 'r',
    routeVersion: '1',
    providerId: 'p',
    modelId: 'm',
    issuer: 'i',
    billingNamespace: 'b',
    endpoint: 'https://provider.invalid/v1/chat/completions',
    priceVersion: '1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '1',
      outputMicrousdPerMillionTokens: '1',
    },
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 65536,
    capMicrousd: { initialization: '1', opening: '1', continuation: '1' },
  }),
  OBJECT_STORAGE_BUCKET: 'bucket',
  OBJECT_STORAGE_REGION: 'region',
};

test('story configuration parses, bounds the quote lifetime and reports names only', () => {
  const config = readStoryConfig(STORY_ENV);
  assert.equal(config.quoteTtlSeconds, 600);
  assert.equal(config.quoteKeys.current.kid, 'k1');
  assert.deepEqual(config.quoteKeys.current.key, Buffer.alloc(32, 7));
  assert.throws(
    () => readStoryConfig({ ...STORY_ENV, STORY_QUOTE_TTL: '601' }),
    /STORY_QUOTE_TTL/,
  );
  for (const STORY_QUOTE_KEYS of [
    undefined,
    '{"secret-canary',
    JSON.stringify({ current: { kid: 'k1', key: 'secret-canary' } }),
  ]) {
    assert.throws(
      () => readStoryConfig({ ...STORY_ENV, STORY_QUOTE_KEYS }),
      (error) =>
        error.message.includes('STORY_QUOTE_KEYS') &&
        !error.message.includes('secret-canary'),
    );
  }
});
