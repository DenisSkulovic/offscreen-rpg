import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createAuthnServices, deriveOwnerTag } from '@offscreen/authn';
import { SubscriptionLimitReached } from '@offscreen/story-play';
import { createApp } from '../../dist/src/app.js';
import { DRAIN_DEADLINE_MS } from '../../dist/src/host/api-host.service.js';
import { apiHost } from '../fixtures/api-host.mjs';
import { buildAppModule } from '../../dist/src/app.module.js';
import { inMemory, settle } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
const COOKIE = 'x.session_token=1';
const OTHER_COOKIE = 'x.session_token=2';
const MORE_COOKIES = ['x.session_token=3', 'x.session_token=4'];
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A session exists only when the request carries the test cookie. */
function testAuth() {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'http-contract-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const accounts = new Map(
    [COOKIE, OTHER_COOKIE, ...MORE_COOKIES].map((cookie, index) => [
      cookie,
      {
        user: { ...USER, id: `user-${index + 1}` },
        session: { id: `s-${index + 1}` },
      },
    ]),
  );
  auth.api.getSession = async ({ headers }) =>
    accounts.get(headers.get('cookie')) ?? null;
  return { database, auth, sessions };
}

/** The real app, answered in memory; `call` adds nothing the caller did not ask for. */
async function withApi(run, options = {}) {
  const { database, auth, sessions } = testAuth();
  const app = await createApp(database, { auth, sessions }, ORIGIN, options);
  const { fetch, url } = await inMemory(app);
  const owner = deriveOwnerTag(auth.ownerTagKey, USER.id, 's-1');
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

test('API-11 API-41 an untrusted Origin on a mutation is a Problem Details 403', async () => {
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
});

test('API-47 API-42 every response has a server-generated request id, also in an error body', async () => {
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
});

test('API-16 a route declared neither public nor authenticated requires a session', async () => {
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
  const { database, sessions } = testAuth();
  function Root() {
    void 0;
  }
  Reflect.decorate(
    [
      Module({
        imports: [buildAppModule({ database, sessions })],
        controllers: [UndeclaredController],
      }),
    ],
    Root,
  );
  const app = await NestFactory.create(Root, { logger: false });
  const { fetch, url } = await inMemory(app);
  try {
    const response = await fetch(`${url}/undeclared`);
    assert.equal(response.status, 401);
  } finally {
    await app.close();
  }
});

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

test('API-27 API-45 story creation is limited per account with Retry-After', async () => {
  await withApi(
    async ({ call, signedIn }) => {
      const quote = () =>
        call('/api/stories', {
          method: 'POST',
          headers: {
            ...signedIn,
            origin: ORIGIN,
            'content-type': 'application/json',
          },
          body: JSON.stringify({}),
        });
      // No story settings here: the route answers unavailable, but every call is counted,
      // and the story-work limit is far below the per-route one.
      const limited = await untilLimited(quote, 100);
      assert.ok(limited, 'no 429 within 100 starts');
      assert.equal((await limited.json()).code, 'rate_limited');
      assert.match(limited.headers.get('retry-after') ?? '', /^\d+$/);
    },
    { story: {} },
  );
});

/** Asks for a story start, which is story work, as `cookie` through a proxy from `address`. */
const startStory = (call, cookie, address) =>
  call('/api/stories', {
    method: 'POST',
    headers: {
      cookie,
      origin: ORIGIN,
      'content-type': 'application/json',
      ...(address && { 'x-forwarded-for': address }),
    },
    body: '{}',
  });

/** The statuses of `count` requests, sent one after another. */
async function statusesOf(count, send) {
  const statuses = [];
  for (let index = 0; index < count; index += 1) {
    const response = await send(index);
    await response.arrayBuffer();
    statuses.push(response.status);
  }
  return statuses;
}

test('API-27 the 21st story work of one account is refused, from whatever address', async () => {
  await withApi(
    async ({ call }) => {
      const statuses = await statusesOf(21, (index) =>
        startStory(call, COOKIE, `203.0.113.${index + 1}`),
      );
      assert.ok(!statuses.slice(0, 20).includes(429), String(statuses));
      assert.equal(statuses[20], 429);
    },
    { story: {}, trustedProxyHops: 1 },
  );
});

test('API-27 the 61st story work from one address is refused, whatever the account', async () => {
  await withApi(
    async ({ call }) => {
      const cookies = [COOKIE, OTHER_COOKIE, ...MORE_COOKIES];
      // 20 each of the first three accounts, then the first request of the fourth.
      const statuses = await statusesOf(61, (index) =>
        startStory(call, cookies[Math.floor(index / 20)]),
      );
      assert.ok(!statuses.slice(0, 60).includes(429), String(statuses));
      assert.equal(statuses[60], 429);
    },
    { story: {} },
  );
});

test('API-27 API-28 ordinary routes are not counted towards the story-work limits', async () => {
  await withApi(
    async ({ call }) => {
      // More than either story-work limit, from one account and one address.
      const reads = await statusesOf(61, () =>
        call('/api/me', { headers: { cookie: COOKIE } }),
      );
      assert.deepEqual([...new Set(reads)], [200]);
      const starts = await statusesOf(20, () => startStory(call, COOKIE));
      assert.ok(!starts.includes(429), String(starts));
    },
    { story: {} },
  );
});

/** A Redis client double holding one set of counts, each starting at `hits`, as a shared Redis would. */
function sharedRedis(hits = 0) {
  const keys = new Map();
  return {
    isReady: true,
    multi() {
      const steps = [];
      const chain = {
        incr: (key) => {
          steps.push(() => {
            const entry = keys.get(key) ?? { hits, ttl: -1 };
            entry.hits += 1;
            keys.set(key, entry);
            return entry.hits;
          });
          return chain;
        },
        pExpire: (key, ms, mode) => {
          assert.equal(mode, 'NX');
          steps.push(() => {
            const entry = keys.get(key);
            if (entry.ttl >= 0) return 0;
            entry.ttl = ms;
            return 1;
          });
          return chain;
        },
        pTTL: (key) => {
          steps.push(() => keys.get(key).ttl);
          return chain;
        },
        exec: () => Promise.resolve(steps.map((step) => step())),
      };
      return chain;
    },
  };
}

test('API-28 an ordinary authenticated route is limited per account', async () => {
  // The count store answers as if 299 of the 300 requests of the window were already made.
  await withApi(
    async ({ call, signedIn }) => {
      const read = async (headers) => {
        const response = await call('/api/me', { headers });
        await response.arrayBuffer();
        return response.status;
      };
      assert.equal(await read(signedIn), 200);
      assert.equal(await read(signedIn), 429);
      assert.equal(await read({ cookie: OTHER_COOKIE }), 200, 'its own count');
      assert.equal(await read({ cookie: OTHER_COOKIE }), 429);
    },
    { redis: sharedRedis(299) },
  );
});

/** Two API processes; `quote` starts a story through the one at `index`. */
async function withTwoApis(redis, run) {
  await withApi(
    async (first) => {
      await withApi(
        async (second) => {
          const apis = [first, second];
          const quote = (index) =>
            apis[index].call('/api/stories', {
              method: 'POST',
              headers: {
                ...apis[index].signedIn,
                origin: ORIGIN,
                'content-type': 'application/json',
              },
              body: JSON.stringify({
                clientKey: 'k1',
                mode: 'live',
                maximum: '5',
                prompt: 'Begin.',
              }),
            });
          await run(quote);
        },
        { story: {}, redis },
      );
    },
    { story: {}, redis },
  );
}

test('API-29 a limit reached through one API process holds in the others', async () => {
  await withTwoApis(sharedRedis(), async (quote) => {
    assert.ok(await untilLimited(() => quote(0), 100), 'no 429 within 100');
    const elsewhere = await quote(1);
    assert.equal(elsewhere.status, 429);
    assert.equal((await elsewhere.json()).code, 'rate_limited');
    assert.match(elsewhere.headers.get('retry-after') ?? '', /^\d+$/);
  });
});

test('API-29 while the shared store fails, each process enforces the same limits alone', async () => {
  for (const redis of [
    { isReady: false, multi: () => assert.fail('not connected') },
    {
      isReady: true,
      multi() {
        const chain = {
          incr: () => chain,
          pExpire: () => chain,
          pTTL: () => chain,
          exec: () => Promise.reject(new Error('deadline')),
        };
        return chain;
      },
    },
  ]) {
    await withTwoApis(redis, async (quote) => {
      assert.ok(await untilLimited(() => quote(0), 100), 'no 429 within 100');
      // The other process has its own count: unavailable, not limited.
      const elsewhere = await quote(1);
      await elsewhere.arrayBuffer();
      assert.equal(elsewhere.status, 503);
    });
  }
});

test('API-64 the server closes slow headers and slow requests, and outlives the Gateway idle timeout', async () => {
  await withApi(async ({ app }) => {
    const server = app.getHttpServer();
    assert.equal(server.headersTimeout, 10_000);
    assert.equal(server.requestTimeout, 30_000);
    assert.equal(server.keepAliveTimeout, 65_000);
  });
});

test(
  'API-68 the session user changes their own display settings; an unknown one is 400',
  { todo: 'API-68 is not built: no display settings route exists' },
  () => {
    assert.fail(
      'API-68: written with the Authn display settings (AN-54 to AN-56), whose route is not designed yet',
    );
  },
);

/** Sends `count` sign-outs, each from the given forwarded address; returns the statuses. */
async function signOuts(call, forwardedFor, count) {
  const statuses = [];
  for (let sent = 0; sent < count; sent += 1) {
    const response = await call('/api/auth/sign-out', {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'x-forwarded-for': forwardedFor(sent),
      },
      body: '{}',
    });
    await response.arrayBuffer();
    statuses.push(response.status);
  }
  return statuses;
}

test('API-30 without a trusted hop every request counts under the address of its connection', async () => {
  await withApi(async ({ call }) => {
    const statuses = await signOuts(call, (n) => `198.51.100.${n}`, 31);
    assert.ok(!statuses.slice(0, 30).includes(429));
    assert.equal(statuses.at(-1), 429);
  });
});

test('API-30 with one trusted hop each forwarded address is its own caller', async () => {
  await withApi(
    async ({ call }) => {
      const distinct = await signOuts(call, (n) => `198.51.100.${n}`, 31);
      assert.ok(!distinct.includes(429));
      const same = await signOuts(call, () => '203.0.113.7', 31);
      assert.equal(same.at(-1), 429);
    },
    { trustedProxyHops: 1 },
  );
});

test('API-65 work still running at the drain deadline is abandoned and reported as forced', async (t) => {
  const { database, auth, sessions } = testAuth();
  let reached;
  const held = new Promise((resolve) => (reached = resolve));
  auth.api.getSession = () => {
    reached();
    // A session lookup that never settles.
    return new Promise(() => undefined);
  };
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const { fetch, url } = await inMemory(app);
  const client = new AbortController();
  const pending = fetch(`${url}/api/me`, {
    headers: { cookie: COOKIE },
    signal: client.signal,
  }).catch(() => undefined);
  await held;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let result;
  const shutdown = apiHost()
    .shutDownGracefully(app)
    .then((how) => (result = how));
  await settle();
  t.mock.timers.tick(DRAIN_DEADLINE_MS - 1);
  await settle();
  assert.equal(result, undefined);
  t.mock.timers.tick(1);
  await shutdown;
  assert.equal(result, 'forced');
  // The process would exit here; the test releases what the abandoned work still holds.
  client.abort();
  await pending;
});

test("API-66 API-45 a stream refused at Story Play's stream limit is a 429 with Retry-After", async () => {
  await withApi(
    async ({ call, signedIn }) => {
      const response = await call(
        '/api/collections?usableAsStoryReference=true&scope=mine',
        {
          headers: signedIn,
        },
      );
      assert.equal(response.status, 429);
      assert.equal((await response.json()).code, 'rate_limited');
      assert.match(response.headers.get('retry-after') ?? '', /^\d+$/);
    },
    {
      collectionOperations: {
        listCollections: async () => {
          throw new SubscriptionLimitReached();
        },
      },
    },
  );
});
