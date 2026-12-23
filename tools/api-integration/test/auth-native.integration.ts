// The API's own handling of authentication: the real API, the real Better Auth SDK and real
// PostgreSQL. What the authn instance guarantees is specified and tested in
// packages/platform/authn (test/integration); this suite keeps what the API host adds: its mount, the
// 503 for an unavailable store, the sanitized 500 of the raw mount and draining at shutdown. Needs ONE disposable PostgreSQL
// superuser URL in DB_TEST_ADMIN_URL. The suite refuses an instance that already has the exact
// game_migrate/game_runtime roles, creates them and one uniquely named database, applies the full
// migration history, and on exit drops only what this run created, also after a partial setup.
// AUTH_NATIVE_FAILPOINT=after-database stops setup on purpose to prove that cleanup.
// GitHub is replaced in-process by a stand-in on global fetch; no request leaves the machine.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createApp } from '@offscreen/api/app';
import { createAuthnServices } from '@offscreen/authn';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { createMigrationService } from '@offscreen/db/migrate';

const ADMIN_URL = process.env.DB_TEST_ADMIN_URL;
assert.ok(
  ADMIN_URL,
  'DB_TEST_ADMIN_URL is required (disposable instance only)',
);
const MIGRATIONS = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../packages/foundation/db/migrations',
);
const ORIGIN = 'http://localhost:3000';
const SECRET = 'native-auth-placeholder-secret-1234567890';
const SESSION_COOKIE = 'better-auth.session_token';
const SENTINEL = 'sentinel-c4e1-do-not-print';

type Sql = ReturnType<typeof createDatabase>;
const connect = (url: string) =>
  createDatabase(readDatabaseConfig({ DATABASE_URL: url }), () => {
    void 0;
  });
const rows = async (db: Sql, query: string) =>
  (await db.db.execute(query)).rows;

const dbName = `authn_${randomBytes(4).toString('hex')}`;
const password = randomBytes(12).toString('hex');
const urlFor = (user: string) => {
  const url = new URL(ADMIN_URL);
  url.username = user;
  url.password = user === 'postgres' ? new URL(ADMIN_URL).password : password;
  url.pathname = `/${dbName}`;
  return url.toString();
};

/** Only what this run created; cleanup never touches anything else. */
const created = { roles: [] as string[], database: false };
let admin: Sql | undefined; // superuser, on the server's maintenance database
let inspect: Sql; // superuser, on the test database: faults and assertions
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let base = '';

// ---- GitHub stand-in and outbound traffic ----------------------------------------------------

type Failure = 'stall';
interface Identity {
  id: number;
  email: string;
  fail?: Failure;
}
const identities = new Map<string, Identity>(); // authorization code -> identity
const providerCalls: { path: string; code: string; at: number }[] = [];
const foreignCalls: string[] = []; // refused: anything that is neither GitHub nor loopback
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
  providerCalls.push({ path: url.pathname, code, at: performance.now() });
  const identity = identities.get(code);
  if (!identity) {
    return Promise.resolve(new Response(null, { status: 401 }));
  }
  if (tokenCall) {
    if (identity.fail === 'stall') {
      // Never answers; only the provider's own deadline signal can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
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
  get(name: string) {
    return this.cookies.get(name);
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

/** Lifts the native sign-in limit for this test client's own address only. */
const clearOwnRateLimit = () =>
  rows(inspect, `DELETE FROM rate_limit WHERE key LIKE '127.0.0.1|%'`);

/** Native sign-in start: answers the GitHub authorization URL; nothing reaches GitHub. */
async function startSignIn(jar: Jar, body: Record<string, unknown> = {}) {
  await clearOwnRateLimit();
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
const signOut = (jar: Jar, headers: Record<string, string> = {}) =>
  post('/api/auth/sign-out', {}, { cookie: jar.header(), ...headers });
const count = async (query: string) =>
  Number((await rows(inspect, query))[0]?.n);
const users = (email: string) =>
  count(`SELECT count(*)::int n FROM "user" WHERE email = '${email}'`);
const sessionCookieSet = (response: Response) =>
  response.headers
    .getSetCookie()
    .some((line) => line.startsWith(`${SESSION_COOKIE}=`));
const setFault = (name: string, on: boolean) =>
  rows(
    inspect,
    on
      ? `INSERT INTO fault VALUES ('${name}') ON CONFLICT DO NOTHING`
      : `DELETE FROM fault WHERE name = '${name}'`,
  );

/** Records everything written to stdout/stderr while `run` executes; the writes still go out. */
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
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    streams.forEach(({ stream, original }) => (stream.write = original));
  }
}

/** Another API replica over the same database, with its own pool. */
async function replica() {
  const database = connect(urlFor('game_runtime'));
  const events: string[] = [];
  const close = database.close.bind(database);
  database.close = async () => {
    events.push('db.close');
    await close();
  };
  const replica = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  const instance = await createApp(database, replica, ORIGIN);
  await instance.listen(0, '127.0.0.1');
  return { instance, url: await instance.getUrl(), events };
}

// ---- Lifecycle -------------------------------------------------------------------------------

before(async () => {
  admin = connect(ADMIN_URL);
  const taken = await rows(
    admin,
    `SELECT rolname FROM pg_roles WHERE rolname IN ('game_migrate','game_runtime')`,
  );
  assert.equal(
    taken.length,
    0,
    'refusing an instance that already has the exact roles',
  );
  const ordinary =
    'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  for (const role of ['game_migrate', 'game_runtime']) {
    await rows(admin, `CREATE ROLE ${role} ${ordinary} PASSWORD '${password}'`);
    created.roles.push(role);
  }
  await rows(admin, `CREATE DATABASE ${dbName}`);
  created.database = true;
  if (process.env.AUTH_NATIVE_FAILPOINT === 'after-database') {
    throw new Error('AUTH_NATIVE_FAILPOINT: setup stopped after the database');
  }
  inspect = connect(urlFor('postgres'));
  for (const statement of [
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${dbName} FROM PUBLIC`,
    `GRANT CONNECT, CREATE ON DATABASE ${dbName} TO game_migrate`,
    `GRANT CONNECT ON DATABASE ${dbName} TO game_runtime`,
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
    'ALTER SCHEMA public OWNER TO game_migrate',
    'GRANT USAGE ON SCHEMA public TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime',
  ]) {
    await rows(inspect, statement);
  }
  await createMigrationService().applyMigrations(
    {
      connectionString: urlFor('game_migrate'),
      expectedDatabase: dbName,
      expectedRole: 'game_migrate',
    },
    MIGRATIONS,
  );
  // Failure injection, in this disposable database only. A named fault is on while its row exists.
  await rows(inspect, 'CREATE TABLE fault (name text PRIMARY KEY)');
  await rows(inspect, 'GRANT SELECT ON fault TO game_runtime');
  const on = (name: string) =>
    `EXISTS (SELECT 1 FROM fault WHERE name = '${name}')`;
  for (const [table, timing, body] of [
    [
      'verification',
      'INSERT',
      `IF ${on('verification')} THEN RAISE EXCEPTION '${SENTINEL}'; END IF;`,
    ],
  ] as const) {
    const name = `fail_${table}_${timing.toLowerCase()}`;
    await rows(
      inspect,
      `CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN ${body} RETURN COALESCE(NEW, OLD); END $$`,
    );
    await rows(
      inspect,
      `CREATE TRIGGER ${name} BEFORE ${timing} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}()`,
    );
  }

  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname === 'github.com' || url.hostname === 'api.github.com') {
      return github(url, init);
    }
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      foreignCalls.push(url.href);
      return Promise.reject(new Error(`refused external fetch: ${url.host}`));
    }
    return realFetch(input, init);
  };
  const database = connect(urlFor('game_runtime'));
  const authn = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  app = await createApp(database, authn, ORIGIN);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  // before() may fail part-way: `inspect` may still be unassigned.
  const made: { inspect?: Sql } = { inspect };
  await made.inspect?.close();
  if (admin) {
    if (created.database) {
      await rows(admin, `DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    }
    for (const role of created.roles.reverse()) {
      await rows(admin, `DROP ROLE IF EXISTS ${role}`);
    }
  }
  await admin?.close();
});

test('through the API mount, sign-in gives /api/me the session user, and sign-out ends it', async () => {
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

test('an unreachable identity store answers 503, not unauthenticated', async () => {
  const { jar } = await signIn({ id: 105, email: 'a105@example.test' });
  const down = connect('postgresql://game_runtime:x@127.0.0.1:1/none');
  const downAuthn = createAuthnServices(down.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'c',
    githubClientSecret: 's',
  });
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

test('an unexpected SDK failure on the raw mount is a sanitized Problem Details 500 with nothing printed', async () => {
  await setFault('verification', true);
  try {
    await clearOwnRateLimit();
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
    await setFault('verification', false);
  }
});

test('stalled GitHub calls settle at their deadline without a session, and close waits even for a disconnected client', async () => {
  const second = await replica();
  const kept = new Jar();
  const dropped = new Jar();
  const tokenCallOf = (code: string) =>
    providerCalls.find(
      (call) => call.code === code && call.path === '/login/oauth/access_token',
    );
  const waitFor = async (code: string) => {
    const started = performance.now();
    while (!tokenCallOf(code) && performance.now() - started < 2_000) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const call = tokenCallOf(code);
    if (!call) {
      throw new Error(`no token call for ${code}`);
    }
    return call.at;
  };
  const a = await authorize(
    { id: 109, email: 'a109@example.test', fail: 'stall' },
    kept,
    second.url,
  );
  const b = await authorize(
    { id: 113, email: 'a113@example.test', fail: 'stall' },
    dropped,
    second.url,
  );
  let keptSettledAt = 0;
  const keptResponse = callback(kept, a.callbackUrl).then((response) => {
    second.events.push('callback.settled');
    keptSettledAt = performance.now();
    return response;
  });
  const keptTokenAt = await waitFor(a.code);
  await new Promise((r) => setTimeout(r, 300));
  const abort = new AbortController();
  const droppedResponse = callback(dropped, b.callbackUrl, abort.signal).catch(
    () => 'disconnected',
  );
  const droppedTokenAt = await waitFor(b.code);
  abort.abort();
  assert.equal(await droppedResponse, 'disconnected');
  await second.instance.close();
  const closedAt = performance.now();
  const response = await keptResponse;
  const settled = keptSettledAt - keptTokenAt;
  assert.ok(settled >= 4_900 && settled < 7_500, `${String(settled)} ms`);
  // The disconnected callback still held shutdown until its own deadline.
  assert.ok(
    closedAt - droppedTokenAt >= 4_900,
    `${String(closedAt - droppedTokenAt)} ms`,
  );
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.ok(!sessionCookieSet(response));
  assert.deepEqual(second.events, ['callback.settled', 'db.close']);
  assert.equal(await users('a109@example.test'), 0);
  assert.equal(await users('a113@example.test'), 0);
});

test('no request left for anything but the GitHub stand-in and loopback', () => {
  assert.deepEqual(foreignCalls, []);
});
