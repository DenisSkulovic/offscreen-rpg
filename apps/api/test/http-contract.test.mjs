import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { SubscriptionLimitReached } from '@offscreen/story-play';
import { createApp } from '../dist/src/app.js';
import { shutDownGracefully } from '../dist/src/bootstrap/process-lifecycle.js';
import { buildAppModule } from '../dist/src/app.module.js';
import { tlsPair } from './fixtures/tls-pair.mjs';

const { fetch } = globalThis;
const ORIGIN = 'http://localhost:3000';
const COOKIE = 'x.session_token=1';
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
async function withApi(run, options = {}) {
  const { database, auth } = testAuth();
  const app = await createApp(database, auth, ORIGIN, options);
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
  const { database, auth } = testAuth();
  function Root() {
    void 0;
  }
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

test('API-28 an ordinary authenticated route is limited per account', async () => {
  await withApi(async ({ call, signedIn }) => {
    const limited = await untilLimited(
      () => call('/api/me', { headers: signedIn }),
      2000,
    );
    assert.ok(limited, 'no 429 within 2000 reads');
  });
});

/** A Redis client double holding one set of counts, as a shared Redis would. */
function sharedRedis() {
  const keys = new Map();
  return {
    isReady: true,
    multi() {
      const steps = [];
      const chain = {
        incr: (key) => {
          steps.push(() => {
            const entry = keys.get(key) ?? { hits: 0, ttl: -1 };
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

/** Two API processes; `send` launches a quote through the one at `index`. */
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
              body: JSON.stringify({}),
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

test('API-30 a forwarded client address counts only through the trusted hops', async () => {
  // No trusted hop: every request is the socket's address, whatever it claims.
  await withApi(async ({ call }) => {
    const statuses = await signOuts(call, (n) => `198.51.100.${n}`, 31);
    assert.equal(statuses.at(-1), 429);
  });
  // One trusted hop: each forwarded address is its own caller, until one repeats.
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

test('API-65 work still running at the drain deadline is abandoned and reported as forced', async () => {
  const { database, auth } = testAuth();
  let reached;
  const held = new Promise((resolve) => (reached = resolve));
  auth.api.getSession = () => {
    reached();
    // A session lookup that never settles.
    return new Promise(() => undefined);
  };
  const app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  const client = new AbortController();
  const pending = fetch(`${await app.getUrl()}/api/me`, {
    headers: { cookie: COOKIE },
    signal: client.signal,
  }).catch(() => undefined);
  await held;
  assert.equal(await shutDownGracefully(app, 300), 'forced');
  // The process would exit here; the test releases what the abandoned work still holds.
  client.abort();
  await pending;
  app.getHttpServer().closeAllConnections();
});

// A raw HTTP/1.1 connection, so the test decides what each connection carries and when. Like a
// client that keeps its side open, it never closes the connection itself.
async function rawConnection(port, tls) {
  const socket = tls
    ? tlsConnect({ port, host: '127.0.0.1', rejectUnauthorized: false })
    : connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  await new Promise((resolve) =>
    socket.once(tls ? 'secureConnect' : 'connect', resolve),
  );
  let received = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => (received += chunk));
  // The server closed its side: a client that keeps its own side open sees only 'end'.
  const closed = new Promise((resolve) => {
    socket.once('end', resolve);
    socket.once('close', resolve);
  });
  return {
    send: (path) =>
      socket.write(
        `GET ${path} HTTP/1.1\r\nhost: 127.0.0.1\r\ncookie: ${COOKIE}\r\nconnection: keep-alive\r\n\r\n`,
      ),
    received: () => received,
    closed,
    destroy: () => socket.destroy(),
  };
}

async function eventually(condition) {
  while (!condition()) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const tlsDir = mkdtempSync(join(tmpdir(), 'api-drain-tls-'));
after(() => rmSync(tlsDir, { recursive: true, force: true }));

for (const tls of [false, true]) {
  test(
    `API-65 API-58 a kept-alive, an unused and a busy connection do not hold the drain past its deadline${tls ? ', over TLS' : ''}`,
    { timeout: 10_000 },
    async () => {
      const { database, auth } = testAuth();
      let lookups = 0;
      let reached;
      let release;
      const held = new Promise((resolve) => (reached = resolve));
      const released = new Promise((resolve) => (release = resolve));
      auth.api.getSession = async () => {
        lookups += 1;
        if (lookups === 2) {
          reached();
          await released;
        }
        return { user: USER, session: { id: 's-1' } };
      };
      const pair = tls && tlsPair(tlsDir, 'drain');
      const app = await createApp(database, auth, ORIGIN, {
        ...(pair && {
          httpsOptions: {
            key: readFileSync(pair.key),
            cert: readFileSync(pair.cert),
          },
        }),
      });
      await app.listen(0, '127.0.0.1');
      const server = app.getHttpServer();
      const { port } = server.address();
      const idle = await rawConnection(port, tls);
      idle.send('/api/me');
      await eventually(() => /\r\n\r\n[\s\S]*\}/u.test(idle.received()));
      const busy = await rawConnection(port, tls);
      busy.send('/api/me');
      await held;
      const unused = await rawConnection(port, tls);
      try {
        const draining = shutDownGracefully(app, 2_000);
        await eventually(() => !server.listening);
        release();
        assert.equal(await draining, 'drained');
        // The admitted request still completes, and its client is told not to reuse the connection.
        await busy.closed;
        assert.match(busy.received(), /^HTTP\/1\.1 200 /u);
        assert.match(busy.received(), /\r\nconnection: close\r\n/iu);
        await Promise.all([idle.closed, unused.closed]);
      } finally {
        // Only a failed run gets here with connections still open.
        for (const connection of [idle, busy, unused]) connection.destroy();
        server.closeAllConnections();
      }
    },
  );
}

test(
  'API-58 requests pipelined on one connection before the drain are all answered, and one sent during it does no harm',
  { timeout: 10_000 },
  async (t) => {
    const { database, auth } = testAuth();
    let lookups = 0;
    let release;
    const released = new Promise((resolve) => (release = resolve));
    auth.api.getSession = async () => {
      lookups += 1;
      await released;
      return { user: USER, session: { id: 's-1' } };
    };
    const app = await createApp(database, auth, ORIGIN);
    await app.listen(0, '127.0.0.1');
    const server = app.getHttpServer();
    const connection = await rawConnection(server.address().port, false);
    t.after(() => {
      connection.destroy();
      server.closeAllConnections();
    });
    connection.send('/api/me');
    connection.send('/api/me');
    await eventually(() => lookups === 2);
    const draining = shutDownGracefully(app, 2_000);
    await eventually(() => !server.listening);
    // Answered synchronously by the router, before any later request listener runs.
    const late = new Promise((resolve) => server.once('request', resolve));
    connection.send('/api/nope');
    await late;
    release();
    assert.equal(await draining, 'drained');
    await connection.closed;
    assert.equal(connection.received().match(/HTTP\/1\.1 200 /gu)?.length, 2);
  },
);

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

const FATAL = fileURLToPath(
  new URL('./fixtures/fatal-error.mjs', import.meta.url),
);

test('API-60 an unhandled rejection writes one fixed record and exits nonzero', () => {
  const child = spawnSync(process.execPath, [FATAL], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(child.status, 1);
  assert.ok(!(child.stdout + child.stderr).includes('SECRET-CANARY'));
  const records = child.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    records.map((record) => record.msg),
    ['api fatal error'],
  );
});
