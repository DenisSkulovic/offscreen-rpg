// The API's own handling of authentication, over real Better Auth and PostgreSQL: its mount, the 503
// for an unavailable store, the sanitized 500 of the raw mount and the drain of a callback. What the
// authn instance itself guarantees is tested in packages/platform/authn. GitHub is a stand-in on the
// global fetch.
import { z } from 'zod';
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { createAuthnServices } from '@offscreen/authn';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createApp } from '../../src/app.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = 'native-auth-placeholder-secret-1234567890';
const SESSION_COOKIE = 'better-auth.session_token';
const SENTINEL = 'sentinel-c4e1-do-not-print';
const SILENT = { warn: () => undefined, error: () => undefined };

type Sql = ReturnType<typeof createDatabase>;
const connect = (url: string) =>
  createDatabase(readDatabaseConfig({ DATABASE_URL: url }), () => {
    void 0;
  });
const rows = async (db: Sql, query: string) =>
  (await db.db.execute(query)).rows;

let store: TestDatabase;
let inspect: Sql; // superuser, on the test database: faults and assertions
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let base = '';

// ---- GitHub stand-in and outbound traffic ----------------------------------------------------

interface Identity {
  id: number;
  email: string;
  /** Its token request is never answered. */
  stalls?: boolean;
}
const identities = new Map<string, Identity>(); // authorization code -> identity
/** The authorization code of every token request, in order. */
const providerCalls: string[] = [];
/** The stalled token requests that ended, and the stores that closed, in order. */
const endings: string[] = [];
const realFetch = globalThis.fetch;

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function github(url: URL, init: RequestInit | undefined): Promise<Response> {
  const tokenCall = url.pathname === '/login/oauth/access_token';
  const code = tokenCall
    ? (new URLSearchParams(
        typeof init?.body === 'string' || init?.body instanceof URLSearchParams
          ? init.body
          : '',
      ).get('code') ?? '')
    : String(new Headers(init?.headers).get('authorization')).replace(
        /^Bearer token-/,
        '',
      );
  if (tokenCall) {
    providerCalls.push(code);
  }
  const identity = identities.get(code);
  if (!identity) {
    return Promise.resolve(new Response(null, { status: 401 }));
  }
  if (tokenCall) {
    if (identity.stalls) {
      // Never answers; only the provider's own deadline signal can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          endings.push('stall ended');
          const reason: unknown = init.signal?.reason;
          reject(reason instanceof Error ? reason : new Error(String(reason)));
        });
      });
    }
    return Promise.resolve(
      json({ access_token: `token-${code}`, token_type: 'bearer' }),
    );
  }
  return Promise.resolve(
    url.pathname === '/user'
      ? json({
          id: identity.id,
          login: `u${String(identity.id)}`,
          name: `User ${String(identity.id)}`,
          email: identity.email,
          avatar_url: null,
        })
      : json([{ email: identity.email, primary: true, verified: true }]),
  );
}

// ---- HTTP helpers ----------------------------------------------------------------------------

/** Keeps the name=value pairs of every Set-Cookie seen; an expired cookie is removed. */
class Jar {
  private readonly cookies = new Map<string, string>();
  take(response: Response): string[] {
    const set = response.headers.getSetCookie();
    for (const line of set) {
      const [pair = ''] = line.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value === '' || /max-age=0/i.test(line)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return set;
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

const post = (
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  url = base,
) =>
  fetch(`${url}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

/** Native sign-in start: answers the GitHub authorization URL; nothing reaches GitHub. */
async function startSignIn(jar: Jar, body: Record<string, unknown> = {}) {
  const response = await post(
    '/api/auth/sign-in/social',
    { provider: 'github', callbackURL: '/library', ...body },
    { cookie: jar.header() },
  );
  jar.take(response);
  return response;
}

/** Starts a sign-in for `identity` and returns the callback URL GitHub would redirect to. */
async function authorize(identity: Identity, jar: Jar, url = base) {
  const code = randomBytes(6).toString('hex');
  identities.set(code, identity);
  const start = await startSignIn(jar);
  assert.equal(start.status, 200);
  const started: unknown = await start.json();
  assert.ok(typeof started === 'object' && started !== null);
  const authorization: unknown = Reflect.get(started, 'url');
  assert.ok(typeof authorization === 'string');
  const state = new URL(authorization).searchParams.get('state') ?? '';
  return {
    code,
    callbackUrl: `${url}/api/auth/callback/github?code=${code}&state=${encodeURIComponent(state)}`,
  };
}

const callback = (jar: Jar, callbackUrl: string, signal?: AbortSignal) =>
  fetch(callbackUrl, {
    redirect: 'manual',
    headers: { cookie: jar.header() },
    ...(signal ? { signal } : {}),
  });

async function signIn(identity: Identity, jar = new Jar()) {
  const { callbackUrl } = await authorize(identity, jar);
  const response = await callback(jar, callbackUrl);
  const setCookies = jar.take(response);
  return { jar, callback: response, setCookies };
}

const me = (jar: Jar) =>
  fetch(`${base}/api/me`, { headers: { cookie: jar.header() } });
/** As the page of the jar's session does: with the tag that `/api/me` gave it (API-100). */
const signOut = async (jar: Jar) => {
  const { ownerTag } = z
    .object({ ownerTag: z.string() })
    .parse(await (await me(jar)).json());
  return post(
    '/api/auth/sign-out',
    {},
    { cookie: jar.header(), 'x-offscreen-owner': ownerTag },
  );
};
const count = async (query: string) =>
  Number((await rows(inspect, query))[0]?.n);
const users = (email: string) =>
  count(`SELECT count(*)::int n FROM "user" WHERE email = '${email}'`);
const sessionCookieSet = (response: Response) =>
  response.headers
    .getSetCookie()
    .some((line) => line.startsWith(`${SESSION_COOKIE}=`));
/**
 * Records everything written to stdout/stderr while `run` executes; the writes still go out.
 * Vitest's own console goes past the process's streams, so a plain one stands in meanwhile.
 */
async function captureOutput<T>(run: () => Promise<T>) {
  const written: string[] = [];
  const streams = [process.stdout, process.stderr].map((stream) => ({
    stream,
    original: stream.write.bind(stream),
  }));
  streams.forEach(({ stream, original }) => {
    stream.write = (chunk: string | Uint8Array, ...rest: never[]) => {
      written.push(String(chunk));
      return original(chunk, ...rest);
    };
  });
  const runnerConsole = globalThis.console;
  globalThis.console = new Console(process.stdout, process.stderr);
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    globalThis.console = runnerConsole;
    streams.forEach(({ stream, original }) => (stream.write = original));
  }
}

/** Another API replica over the same database, with its own pool. */
async function replica() {
  const database = connect(store.urls.runtime);
  const close = database.close.bind(database);
  database.close = async () => {
    endings.push('db.close');
    await close();
  };
  const authn = createAuthnServices(
    database.db,
    {
      origin: ORIGIN,
      secret: SECRET,
      githubClientId: 'synthetic-client',
      githubClientSecret: 'synthetic-secret',
    },
    SILENT,
  );
  const instance = await createApp(database, authn, ORIGIN);
  await instance.listen(0, '127.0.0.1');
  return { instance, url: await instance.getUrl() };
}

// ---- Lifecycle -------------------------------------------------------------------------------

beforeAll(async () => {
  store = await createTestDatabase();
  inspect = store.openDatabase('admin');
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'github.com' || url.hostname === 'api.github.com') {
      return github(url, init);
    }
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      return Promise.reject(new Error(`refused external fetch: ${url.host}`));
    }
    return realFetch(input, init);
  };
  const database = connect(store.urls.runtime);
  const authn = createAuthnServices(
    database.db,
    {
      origin: ORIGIN,
      secret: SECRET,
      githubClientId: 'synthetic-client',
      githubClientSecret: 'synthetic-secret',
    },
    SILENT,
  );
  app = await createApp(database, authn, ORIGIN);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  // before() may fail part-way: `store` may still be unassigned.
  const made: { store?: TestDatabase } = { store };
  await made.store?.close();
});

test('API-10 API-18 API-22 through the API mount, sign-in gives /api/me the session user, and sign-out ends it', async () => {
  const { jar, callback: response } = await signIn({
    id: 101,
    email: 'a101@example.test',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/library');
  const signedIn = await me(jar);
  assert.equal(signedIn.status, 200);
  const profile: unknown = await signedIn.json();
  assert.ok(typeof profile === 'object' && profile !== null);
  assert.deepEqual(Object.keys(profile).sort(), [
    'accountTag',
    'email',
    'id',
    'name',
    'ownerTag',
  ]);
  const old = jar.header();
  const out = await signOut(jar);
  assert.equal(out.status, 200);
  assert.ok(sessionCookieSet(out));
  assert.equal(
    (await fetch(`${base}/api/me`, { headers: { cookie: old } })).status,
    401,
  );
  assert.equal(await users('a101@example.test'), 1);
});

test('API-131 API-132 a closed account is let in nowhere but to read its closure, restore and sign out', async () => {
  const identity = { id: 106, email: 'a106@example.test' };
  const before = await signIn(identity);
  await rows(
    inspect,
    `INSERT INTO account_closure (user_id) SELECT id FROM "user" WHERE email = '${identity.email}'`,
  );
  const { jar } = await signIn(identity);
  const get = (path: string, as = jar) =>
    fetch(`${base}${path}`, { headers: { cookie: as.header() } });
  const closure = async (as = jar) =>
    z
      .looseObject({ ownerTag: z.string(), email: z.string() })
      .parse(await (await get('/api/account/closure', as)).json());
  const send = (path: string, tag?: string, as = jar) =>
    post(
      path,
      {},
      {
        cookie: as.header(),
        ...(tag === undefined ? {} : { 'x-offscreen-owner': tag }),
      },
    );

  assert.equal((await me(jar)).status, 401);
  assert.equal((await get('/api/collections')).status, 401);
  const { ownerTag, email } = await closure();
  assert.equal(email, identity.email);
  assert.equal((await send('/api/account/restoration')).status, 428);

  // Signing out needs the tag that only this read gives.
  const leaving = await signIn(identity);
  const { ownerTag: leavingTag } = await closure(leaving.jar);
  const out = await send('/api/auth/sign-out', leavingTag, leaving.jar);
  assert.equal(out.status, 200);

  assert.equal((await send('/api/account/restoration', ownerTag)).status, 204);
  assert.equal((await me(jar)).status, 200);
  assert.equal((await me(before.jar)).status, 401);
  assert.equal((await get('/api/account/closure')).status, 404);
  assert.equal((await send('/api/account/restoration', ownerTag)).status, 204);
  assert.equal((await me(jar)).status, 200);
});

test('API-132 after its time a restore answers 409 restore_expired and the account stays closed', async () => {
  const identity = { id: 107, email: 'a107@example.test' };
  await signIn(identity);
  await rows(
    inspect,
    `INSERT INTO account_closure (user_id, closed_at) SELECT id, now() - interval '31 days' FROM "user" WHERE email = '${identity.email}'`,
  );
  const { jar } = await signIn(identity);
  const read = await fetch(`${base}/api/account/closure`, {
    headers: { cookie: jar.header() },
  });
  const { ownerTag } = z
    .looseObject({ ownerTag: z.string() })
    .parse(await read.json());
  const refused = await post(
    '/api/account/restoration',
    {},
    { cookie: jar.header(), 'x-offscreen-owner': ownerTag },
  );
  assert.equal(refused.status, 409);
  assert.match(await refused.text(), /restore_expired/);
  assert.equal((await me(jar)).status, 401);
});

test('API-18 an unreachable identity store answers 503, not unauthenticated', async () => {
  const { jar } = await signIn({ id: 105, email: 'a105@example.test' });
  const down = connect('postgresql://game_runtime:x@127.0.0.1:1/none');
  const downAuthn = createAuthnServices(
    down.db,
    {
      origin: ORIGIN,
      secret: SECRET,
      githubClientId: 'c',
      githubClientSecret: 's',
    },
    SILENT,
  );
  const downApp = await createApp(down, downAuthn, ORIGIN);
  try {
    await downApp.listen(0, '127.0.0.1');
    const response = await fetch(`${await downApp.getUrl()}/api/me`, {
      headers: { cookie: jar.header() },
    });
    assert.equal(response.status, 503);
  } finally {
    await downApp.close();
  }
});

test('API-41 API-42 an unexpected SDK failure on the raw mount is a sanitized Problem Details 500 with nothing printed', async () => {
  await rows(
    inspect,
    `CREATE FUNCTION fail_verification() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION '${SENTINEL}'; END $$`,
  );
  await rows(
    inspect,
    'CREATE TRIGGER fail BEFORE INSERT ON verification FOR EACH ROW EXECUTE FUNCTION fail_verification()',
  );
  try {
    const { result, output } = await captureOutput(async () => {
      const response = await post('/api/auth/sign-in/social', {
        provider: 'github',
        callbackURL: '/library',
      });
      return { response, text: await response.text() };
    });
    assert.equal(result.response.status, 500);
    assert.equal(
      result.response.headers.get('content-type'),
      'application/problem+json; charset=utf-8',
    );
    const id = /"requestId":"[0-9a-f-]{36}"/;
    assert.match(result.text, id);
    assert.deepEqual(JSON.parse(result.text.replace(id, '"requestId":""')), {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'internal_error',
      requestId: '',
    });
    assert.deepEqual(result.response.headers.getSetCookie(), []);
    assert.equal(result.response.headers.get('location'), null);
    assert.ok(
      !output.includes(SENTINEL) && !output.includes('SERVER_ERROR'),
      output,
    );
  } finally {
    await rows(inspect, 'DROP FUNCTION fail_verification CASCADE');
  }
});

test('AN-16 API-88 a store that cannot be read during the return leads the browser to the sign-in page', async () => {
  const jar = new Jar();
  const { callbackUrl } = await authorize(
    { id: 120, email: 'a120@example.test' },
    jar,
  );
  await rows(inspect, 'ALTER TABLE account RENAME TO account_gone');
  try {
    const { result, output } = await captureOutput(() =>
      callback(jar, callbackUrl),
    );
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('location'), '/sign-in?error=signin');
    assert.ok(!sessionCookieSet(result));
    assert.ok(!output.includes('account_gone'), output);
  } finally {
    await rows(inspect, 'ALTER TABLE account_gone RENAME TO account');
  }
});

test.each([
  { error: 'internal_server_error' },
  { error: 'unable_to_create_user' },
])(
  'AN-104 a stranger who sends `$error` to the callback is not answered with a failure of ours',
  async ({ error }) => {
    const jar = new Jar();
    const { callbackUrl } = await authorize(
      { id: 121, email: 'a121@example.test' },
      jar,
    );
    const forged = `${callbackUrl}&error=${error}&errorCallbackURL=https://evil.example`;

    const response = await callback(jar, forged);

    assert.equal(response.status, 302);
    assert.equal(
      response.headers.get('location'),
      `${ORIGIN}/sign-in?error=signin`,
    );
  },
);

test('AN-46 API-58 close waits for a callback GitHub leaves unanswered, also of a client that left, and gives no session', async () => {
  // The provider's own deadline, fifty times sooner.
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) =>
    timeout(ms / 50),
  );
  const second = await replica();
  const kept = new Jar();
  const dropped = new Jar();
  const tokenAsked = async (code: string) => {
    const deadline = Date.now() + 2_000;
    while (!providerCalls.includes(code)) {
      assert.ok(Date.now() < deadline, `no token call for ${code}`);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  const a = await authorize(
    { id: 109, email: 'a109@example.test', stalls: true },
    kept,
    second.url,
  );
  const b = await authorize(
    { id: 113, email: 'a113@example.test', stalls: true },
    dropped,
    second.url,
  );
  const keptResponse = callback(kept, a.callbackUrl);
  await tokenAsked(a.code);
  const leaving = new AbortController();
  const droppedResponse = callback(dropped, b.callbackUrl, leaving.signal);
  await tokenAsked(b.code);
  leaving.abort();
  await assert.rejects(droppedResponse, { name: 'AbortError' });
  await second.instance.close();
  // Each stalled call settled at its deadline before the store closed.
  assert.deepEqual(endings, ['stall ended', 'stall ended', 'db.close']);
  const response = await keptResponse;
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.ok(!sessionCookieSet(response));
  assert.equal(await users('a109@example.test'), 0);
  assert.equal(await users('a113@example.test'), 0);
});
