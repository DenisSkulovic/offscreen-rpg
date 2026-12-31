import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  Controller,
  Get,
  Module,
  type NestApplicationOptions,
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { RedisClient } from '@offscreen/cache';
import { buildAppModule } from '../../src/app.module.js';
import { createApp, type CreateAppOptions } from '../../src/app.js';
import { DRAIN_DEADLINE_MS } from '../../src/host/api-host.service.js';
import { apiHost } from '../fixtures/api-host.js';
import {
  authnOver,
  COOKIE,
  database,
  ORIGIN,
  SIGNED_IN,
  withApp,
  type Found,
  type Lookup,
} from '../fixtures/api-app.js';
import { bodyOf, inMemory, settle } from '../fixtures/in-memory.js';
import { mockTimeouts } from '../fixtures/mocked-time.js';
import { stub } from '../fixtures/stub.js';

const COOKIES = [
  COOKIE,
  ...[2, 3, 4].map((n) => `x.session_token=${String(n)}`),
];
const [, OTHER_COOKIE = ''] = COOKIES;

/** A session exists only when the request carries one of the test cookies. */
const lookup: Lookup = (headers) => {
  const index = COOKIES.indexOf(headers.get('cookie') ?? '');
  const account = String(index + 1);
  const found: Found = {
    user: { ...SIGNED_IN.user, id: `user-${account}` },
    session: { id: `s-${account}` },
  };
  return Promise.resolve(index < 0 ? null : found);
};

type Call = (path: string, init?: RequestInit) => Promise<Response>;
type Api = Readonly<{
  call: Call;
  signedIn: Readonly<{ cookie: string; 'x-offscreen-owner': string }>;
}>;

/** The real app, answered in memory; `call` adds nothing the caller did not ask for. */
const withApi = (
  run: (api: Api) => Promise<void>,
  options: CreateAppOptions = {},
) =>
  withApp({ ...options, lookup }, ({ fetch, url, owner }) =>
    run({
      call: (path, init) => fetch(`${url}${path}`, init),
      signedIn: { cookie: COOKIE, 'x-offscreen-owner': owner },
    }),
  );

test('API-10 no trailing-slash, letter-case or HEAD alias of a route exists', async () => {
  await withApi(async ({ call, signedIn }) => {
    assert.equal((await call('/api/me', { headers: signedIn })).status, 200);
    for (const path of ['/api/me/', '/api/ME', '/api/Me']) {
      const response = await call(path, { headers: signedIn });
      assert.equal(response.status, 404, path);
      assert.equal((await bodyOf(response)).code, 'not_available', path);
    }
    const head = await call('/api/me', { method: 'HEAD', headers: signedIn });
    assert.equal(head.status, 404);
  });
});

test('API-16 an anonymous request is refused for its session before its parameters are validated', async () => {
  await withApi(async ({ call }) => {
    const response = await call(
      '/api/collections/not-a-uuid/editions/x/documents',
    );
    assert.equal(response.status, 401);
    assert.equal((await bodyOf(response)).code, 'unauthenticated');
  });
});

test('API-35 API-36 API-93 API-101 an /api response is not stored and carries the security headers', async () => {
  await withApi(async ({ call, signedIn }) => {
    const response = await call('/api/me', { headers: signedIn });
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.match(
      response.headers.get('content-security-policy') ?? '',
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
      response.headers.get('content-type') ?? '',
      /^application\/problem\+json/,
    );
    const body = await bodyOf(response);
    assert.equal(body.code, 'invalid_origin');
    assert.equal(body.status, 403);
  });
});

test('API-16 a route declared neither public nor authenticated requires a session', async () => {
  @Controller('undeclared')
  class UndeclaredController {
    @Get()
    open() {
      return { reached: true };
    }
  }
  const over = database();
  @Module({
    imports: [
      buildAppModule({
        database: over,
        sessions: authnOver(over.db, lookup).sessions,
        closures: authnOver(over.db).closures,
      }),
    ],
    controllers: [UndeclaredController],
  })
  class Root {}
  const quiet: Pick<NestApplicationOptions, 'logger'> = { logger: false };
  const app = await NestFactory.create(Root, quiet);
  const { fetch, url } = await inMemory(app);
  try {
    const response = await fetch(`${url}/undeclared`);
    assert.equal(response.status, 401);
  } finally {
    await app.close();
  }
});

/** Asks for a story start, which is story work, as `cookie` through a proxy from `address`. */
const startStory = (call: Call, cookie: string, address?: string) =>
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
async function statusesOf(
  count: number,
  send: (index: number) => Promise<Response>,
) {
  const statuses: number[] = [];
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
        startStory(call, COOKIE, `203.0.113.${String(index + 1)}`),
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
      // 20 each of the first three accounts, then the first request of the fourth.
      const statuses = await statusesOf(61, (index) =>
        startStory(call, COOKIES[Math.floor(index / 20)] ?? ''),
      );
      assert.ok(!statuses.slice(0, 60).includes(429), String(statuses));
      assert.equal(statuses[60], 429);
    },
    { story: {} },
  );
});

/** The part of a Redis transaction the count uses. */
interface Transaction {
  incr(key: string): Transaction;
  pExpire(key: string, ms: number, mode: string): Transaction;
  pTTL(key: string): Transaction;
  exec(): Promise<number[]>;
}

/** A Redis client double holding one set of counts, each starting at `hits`, as a shared Redis would. */
function sharedRedis(hits = 0): RedisClient {
  const keys = new Map<string, { hits: number; ttl: number }>();
  const entryOf = (key: string) => {
    const entry = keys.get(key) ?? { hits, ttl: -1 };
    keys.set(key, entry);
    return entry;
  };
  const multi = () => {
    const steps: (() => number)[] = [];
    const chain: Transaction = {
      incr: (key) => {
        steps.push(() => (entryOf(key).hits += 1));
        return chain;
      },
      pExpire: (key, ms, mode) => {
        assert.equal(mode, 'NX');
        steps.push(() => {
          const entry = entryOf(key);
          if (entry.ttl >= 0) {
            return 0;
          }
          entry.ttl = ms;
          return 1;
        });
        return chain;
      },
      pTTL: (key) => {
        steps.push(() => entryOf(key).ttl);
        return chain;
      },
      exec: () => Promise.resolve(steps.map((step) => step())),
    };
    return chain;
  };
  const parts: Partial<RedisClient> = { isReady: true, isOpen: false };
  // The client's own `multi` type is a class; only the four members above are used of it.
  return stub<RedisClient>(Object.assign(parts, { multi }));
}

test('API-28 an ordinary authenticated route is limited per account', async () => {
  // The count store answers as if 299 of the 300 requests of the window were already made.
  await withApi(
    async ({ call, signedIn }) => {
      const read = async (headers: Record<string, string>) => {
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

test('API-28 a probe is never refused for its rate', async () => {
  await withApi(
    async ({ call, signedIn }) => {
      const used = await call('/api/me', { headers: signedIn });
      assert.equal(used.status, 429, 'the control: every count is used up');
      assert.equal((await call('/healthz/live')).status, 200);
    },
    { redis: sharedRedis(300) },
  );
});

test('API-64 the server closes slow headers and slow requests, and outlives the Gateway idle timeout', async () => {
  await withApp({}, ({ app }) => {
    const server = app.getHttpServer();
    assert.equal(server.headersTimeout, 10_000);
    assert.equal(server.requestTimeout, 30_000);
    assert.equal(server.keepAliveTimeout, 65_000);
    return Promise.resolve();
  });
});

/** Sends `count` sign-outs, each from the given forwarded address; returns the statuses. */
async function signOuts(
  call: Call,
  forwardedFor: (sent: number) => string,
  count: number,
) {
  const statuses: number[] = [];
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

test.each([
  { method: 'POST', path: '/api/auth/sign-in/social', status: 429 },
  // Refused with a redirect to the sign-in page (API-88).
  { method: 'GET', path: '/api/auth/callback/github', status: 302 },
  { method: 'POST', path: '/api/auth/sign-out', status: 429 },
])(
  'API-28 the 31st $method $path of a minute from one address is refused',
  async ({ method, path, status }) => {
    await withApi(async ({ call }) => {
      const statuses: number[] = [];
      const refused: boolean[] = [];
      for (let sent = 0; sent < 31; sent += 1) {
        const response = await call(path, {
          method,
          headers: { origin: ORIGIN, 'content-type': 'application/json' },
          ...(method === 'POST' && { body: '{}' }),
        });
        await response.arrayBuffer();
        statuses.push(response.status);
        refused.push(response.headers.has('retry-after'));
      }

      assert.ok(!refused.slice(0, 30).includes(true));
      assert.equal(refused.at(-1), true);
      assert.equal(statuses.at(-1), status);
    });
  },
);

test('API-30 without a trusted hop every request counts under the address of its connection', async () => {
  await withApi(async ({ call }) => {
    const statuses = await signOuts(call, (n) => `198.51.100.${String(n)}`, 31);
    assert.ok(!statuses.slice(0, 30).includes(429));
    assert.equal(statuses.at(-1), 429);
  });
});

test('API-30 with one trusted hop each forwarded address is its own caller', async () => {
  await withApi(
    async ({ call }) => {
      const distinct = await signOuts(
        call,
        (n) => `198.51.100.${String(n)}`,
        31,
      );
      assert.ok(!distinct.includes(429));
      const same = await signOuts(call, () => '203.0.113.7', 31);
      assert.equal(same.at(-1), 429);
    },
    { trustedProxyHops: 1 },
  );
});

test('API-85 a client that rotates through its IPv6 /64 network is refused, and the next network is not', async () => {
  await withApi(
    async ({ call }) => {
      const rotating = await signOuts(
        call,
        (n) => `2001:db8:1:2::${n.toString(16)}`,
        31,
      );
      assert.ok(!rotating.slice(0, 30).includes(429), String(rotating));
      assert.equal(rotating.at(-1), 429);
      const [next] = await signOuts(call, () => '2001:db8:1:3::1', 1);
      assert.notEqual(next, 429);
    },
    { trustedProxyHops: 1 },
  );
});

test('API-27 API-85 the 61st story work from one IPv6 /64 network is refused, whatever the account', async () => {
  await withApi(
    async ({ call }) => {
      const statuses = await statusesOf(61, (index) =>
        startStory(
          call,
          COOKIES[Math.floor(index / 20)] ?? '',
          `2001:db8:1:2::${index.toString(16)}`,
        ),
      );
      assert.ok(!statuses.slice(0, 60).includes(429), String(statuses));
      assert.equal(statuses[60], 429);
    },
    { story: {}, trustedProxyHops: 1 },
  );
});

test('API-65 work still running at the drain deadline is abandoned and reported as forced', async () => {
  let reach: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (reach = resolve));
  const over = database();
  const authn = authnOver(over.db, () => {
    reach();
    // A session lookup that never settles.
    return new Promise(() => undefined);
  });
  const app = await createApp(over, authn, ORIGIN);
  const { fetch, url } = await inMemory(app);
  const client = new AbortController();
  const pending = fetch(`${url}/api/me`, {
    headers: { cookie: COOKIE },
    signal: client.signal,
  }).catch(() => undefined);
  await reached;
  mockTimeouts();
  let result: string | undefined;
  const shutdown = apiHost()
    .shutDownGracefully(app)
    .then((how) => (result = how));
  await settle();
  vi.advanceTimersByTime(DRAIN_DEADLINE_MS - 1);
  await settle();
  assert.equal(result, undefined);
  vi.advanceTimersByTime(1);
  await shutdown;
  assert.equal(result, 'forced');
  // The process would exit here; the test releases what the abandoned work still holds.
  client.abort();
  await pending;
});
