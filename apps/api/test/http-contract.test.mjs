import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../dist/src/app.js';
import { buildAppModule } from '../dist/src/app.module.js';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const COOKIE = 'x.session_token=1';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A session exists only when the request carries the test cookie. */
function testAuth() {
  const database = { close: async () => {}, db: {} };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'http-contract-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async ({ headers }) =>
    headers.get('cookie')?.includes(COOKIE)
      ? { user: USER, session: { id: 's-1' } }
      : null;
  return { database, auth };
}

/** The real app on an ephemeral port; `call` adds nothing the caller did not ask for. */
async function withApi(run) {
  const { database, auth } = testAuth();
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  const owner = deriveOwnerTag(auth.ownerTagKey, USER.id, 's-1');
  const url = await app.getUrl();
  const call = (path, init = {}) => fetch(`${url}${path}`, init);
  const signedIn = { cookie: COOKIE, 'x-offscreen-owner': owner };
  try {
    await run({ app, call, signedIn });
  } finally {
    await app.close();
  }
}

test('API-10 no trailing-slash, letter-case or HEAD alias of a route exists', async () => {
  await withApi(async ({ call, signedIn }) => {
    assert.equal((await call('/api/me', { headers: signedIn })).status, 200);
    for (const path of ['/api/me/', '/api/ME', '/api/Me']) {
      const response = await call(path, { headers: signedIn });
      assert.equal(response.status, 404, path);
      assert.equal((await response.json()).code, 'not_available', path);
    }
    const head = await call('/api/me', { method: 'HEAD', headers: signedIn });
    assert.equal(head.status, 404);
  });
});

test('API-15 an anonymous request is refused for its session before its parameters are validated', async () => {
  await withApi(async ({ call }) => {
    const response = await call(
      '/api/collections/not-a-uuid/editions/x/documents',
    );
    assert.equal(response.status, 401);
    assert.equal((await response.json()).code, 'unauthenticated');
  });
});

test('API-35 API-36 an /api response is not stored and carries the security headers', async () => {
  await withApi(async ({ call, signedIn }) => {
    const response = await call('/api/me', { headers: signedIn });
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.match(
      response.headers.get('content-security-policy'),
      /frame-ancestors 'self'/,
    );
  });
});

test('API-37 no response carries CORS headers, including a preflight', async () => {
  await withApi(async ({ call, signedIn }) => {
    const foreign = 'https://elsewhere.example';
    const read = await call('/api/me', {
      headers: { ...signedIn, origin: foreign },
    });
    const preflight = await call('/api/me', {
      method: 'OPTIONS',
      headers: {
        origin: foreign,
        'access-control-request-method': 'GET',
      },
    });
    for (const response of [read, preflight]) {
      for (const [name] of response.headers) {
        assert.doesNotMatch(name, /^access-control-/);
      }
    }
  });
});

test(
  'API-11 API-41 an untrusted Origin on a mutation is a Problem Details 403',
  {
    todo: 'API-11 and API-41 are not built: the refusal body is not Problem Details',
  },
  async () => {
    await withApi(async ({ call, signedIn }) => {
      const response = await call('/api/collections', {
        method: 'POST',
        headers: { ...signedIn, origin: 'https://elsewhere.example' },
      });
      assert.equal(response.status, 403);
      assert.match(
        response.headers.get('content-type'),
        /^application\/problem\+json/,
      );
      const body = await response.json();
      assert.equal(body.code, 'invalid_origin');
      assert.equal(body.status, 403);
    });
  },
);

test(
  'API-47 API-42 every response has a server-generated request id, also in an error body',
  { todo: 'API-47 and the requestId of API-42 are not built' },
  async () => {
    await withApi(async ({ call, signedIn }) => {
      const ok = await call('/api/me', {
        headers: { ...signedIn, 'x-request-id': 'caller-chosen' },
      });
      const okId = ok.headers.get('x-request-id');
      assert.match(okId ?? '', UUID);
      const refused = await call('/api/me');
      const refusedId = refused.headers.get('x-request-id');
      assert.match(refusedId ?? '', UUID);
      assert.notEqual(refusedId, okId);
      assert.equal((await refused.json()).requestId, refusedId);
    });
  },
);

test(
  'API-16 a route declared neither public nor authenticated requires a session',
  { todo: 'API-16 is not built: guards are attached per controller' },
  async () => {
    class UndeclaredController {
      open() {
        return { reached: true };
      }
    }
    Reflect.decorate(
      [Get()],
      UndeclaredController.prototype,
      'open',
      Reflect.getOwnPropertyDescriptor(UndeclaredController.prototype, 'open'),
    );
    Reflect.decorate([Controller('undeclared')], UndeclaredController);
    const { database, auth } = testAuth();
    class Root {}
    Reflect.decorate(
      [
        Module({
          imports: [buildAppModule({ database, auth })],
          controllers: [UndeclaredController],
        }),
      ],
      Root,
    );
    const app = await NestFactory.create(Root, { logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await app.getUrl()}/undeclared`);
      assert.equal(response.status, 401);
    } finally {
      await app.close();
    }
  },
);

/** Sends until the first 429 or `max` requests. */
async function untilLimited(send, max) {
  for (let sent = 1; sent <= max; sent += 1) {
    const response = await send();
    if (response.status === 429) {
      return response;
    }
    await response.arrayBuffer();
  }
  return undefined;
}

test(
  'API-27 API-45 story creation is limited per account with Retry-After',
  { todo: 'API-27 and the 429 of API-45 are not built: no rate limit exists' },
  async () => {
    await withApi(async ({ call, signedIn }) => {
      const limited = await untilLimited(
        () =>
          call('/api/stories/launch-quotes', {
            method: 'POST',
            headers: {
              ...signedIn,
              origin: ORIGIN,
              'content-type': 'application/json',
            },
            body: JSON.stringify({ kind: 'prepared' }),
          }),
        1000,
      );
      assert.ok(limited, 'no 429 within 1000 launch quotes');
      assert.equal((await limited.json()).code, 'rate_limited');
      assert.match(limited.headers.get('retry-after') ?? '', /^\d+$/);
    });
  },
);

test(
  'API-28 an ordinary authenticated route is limited per account',
  { todo: 'API-28 is not built: no rate limit exists' },
  async () => {
    await withApi(async ({ call, signedIn }) => {
      const limited = await untilLimited(
        () => call('/api/me', { headers: signedIn }),
        2000,
      );
      assert.ok(limited, 'no 429 within 2000 reads');
    });
  },
);

test(
  'API-29 limits hold across processes and fall back to per-process limits without the shared store',
  { todo: 'API-29 is not built: no rate limit exists' },
  () => {
    assert.fail(
      'API-29: the conformance issue writes this test with the limiter and its store',
    );
  },
);

test(
  'API-30 a forwarded client address counts only through the trusted hops',
  { todo: 'API-30 is not built: no trusted-proxy setting exists' },
  () => {
    assert.fail(
      'API-30: the conformance issue writes this test with the trusted-proxy setting',
    );
  },
);

test(
  'API-31 a story launch carries the launch id minted inside its signed quote',
  { todo: 'API-31 is not built: the launch id is client-supplied' },
  () => {
    assert.fail('API-31: written with the Story Play launch-id change');
  },
);

test(
  'API-64 the server closes slow headers and slow requests, and outlives the Gateway idle timeout',
  { todo: 'API-64 and its policy values are not built: Node defaults apply' },
  async () => {
    await withApi(async ({ app }) => {
      const server = app.getHttpServer();
      assert.equal(server.headersTimeout, 10_000);
      assert.equal(server.requestTimeout, 30_000);
      assert.equal(server.keepAliveTimeout, 65_000);
    });
  },
);

test(
  'API-57 readiness turns not ready at once when shutdown begins, before the listener stops',
  { todo: 'API-57 is not built' },
  () => {
    assert.fail(
      'API-57: the conformance issue writes this test with the shutdown sequence',
    );
  },
);

test(
  'API-65 shutdown ends open streams and exits nonzero when work outlasts the drain deadline',
  { todo: 'API-65 is not built' },
  () => {
    assert.fail(
      'API-65: the conformance issue writes this test with the drain deadline',
    );
  },
);

test(
  'API-66 a stream beyond the per-process stream limit answers 429',
  { todo: 'API-66 is not built' },
  () => {
    assert.fail(
      'API-66: the conformance issue writes this test with the stream limit',
    );
  },
);

test(
  'API-60 an unhandled rejection writes one fixed record and exits nonzero',
  { todo: 'API-60 is not built: Node prints the error itself' },
  () => {
    assert.fail(
      'API-60: the conformance issue writes this test with the process handler',
    );
  },
);

test(
  'API-68 the session user changes their own display settings; an unknown one is 400',
  { todo: 'API-68 is not built: no display settings route exists' },
  () => {
    assert.fail(
      'API-68: written with the Authn display settings (AN-54 to AN-56), whose route is not designed yet',
    );
  },
);

test.todo(
  'API-69: in development, a durable execution started by a request carries its trace context',
);
test.todo(
  'API-70: a webhook delivery with a missing or invalid signature is refused and nothing is recorded',
);
test.todo(
  'API-71: a verified provider event is recorded once per event identity before success is answered',
);
