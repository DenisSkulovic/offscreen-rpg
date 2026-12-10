// The real API, the real Better Auth SDK and real PostgreSQL. Needs ONE disposable PostgreSQL
// superuser URL in DB_TEST_ADMIN_URL: the suite creates the exact game_migrate/game_runtime roles
// and one uniquely named database, applies the full migration history and drops all of it.
// GitHub is replaced in-process by a stand-in on global fetch; no request leaves the machine.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createApp } from '@offscreen/api/app';
import { createAuth } from '@offscreen/authn';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';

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
const ROLES = ['game_migrate', 'game_runtime'] as const;

type Sql = ReturnType<typeof createDatabase>;
const connect = (url: string) =>
  createDatabase(readDatabaseConfig({ DATABASE_URL: url }), () => {});
const rows = async <T>(db: Sql, query: string): Promise<T[]> =>
  (await db.db.execute(query)).rows as T[];

const dbName = `authn_${randomBytes(4).toString('hex')}`;
const password = randomBytes(12).toString('hex');
const urlFor = (user: string) => {
  const url = new URL(ADMIN_URL);
  url.username = user;
  url.password = user === 'postgres' ? new URL(ADMIN_URL).password : password;
  url.pathname = `/${dbName}`;
  return url.toString();
};

let admin: Sql; // superuser, on the server's maintenance database
let inspect: Sql; // superuser, on the test database: triggers and assertions
let runtime: Sql; // what the API uses: the ordinary runtime role
let app: Awaited<ReturnType<typeof createApp>>;
let auth: ReturnType<typeof createAuth>;
let base = '';

// ---- GitHub stand-in -------------------------------------------------------------------------

type Identity = { id: number; email: string; stall?: 'token' };
const identities = new Map<string, Identity>(); // authorization code -> identity
const providerCalls: string[] = [];
const realFetch = globalThis.fetch;

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    headers: { 'content-type': 'application/json' },
  });
}

function github(url: URL, init: RequestInit | undefined): Promise<Response> {
  providerCalls.push(url.pathname);
  if (url.pathname === '/login/oauth/access_token') {
    const code =
      new URLSearchParams(String(init?.body ?? '')).get('code') ?? '';
    const identity = identities.get(code);
    if (identity?.stall === 'token') {
      // Never answers; only the provider's own deadline signal can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        );
      });
    }
    return Promise.resolve(
      json({
        access_token: `token-${code}`,
        token_type: 'bearer',
        scope: 'user:email',
      }),
    );
  }
  const code = String(new Headers(init?.headers).get('authorization')).replace(
    /^Bearer token-/,
    '',
  );
  const identity = identities.get(code);
  if (!identity) return Promise.resolve(new Response(null, { status: 401 }));
  if (url.pathname === '/user') {
    return Promise.resolve(
      json({
        id: identity.id,
        login: `u${identity.id}`,
        name: `User ${identity.id}`,
        email: identity.email,
        avatar_url: null,
      }),
    );
  }
  return Promise.resolve(
    json([{ email: identity.email, primary: true, verified: true }]),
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
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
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
) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

async function clearRateLimit() {
  await rows(inspect, 'DELETE FROM rate_limit');
}

/** Native sign-in start: answers the GitHub authorization URL; nothing reaches GitHub. */
async function startSignIn(jar: Jar, body: Record<string, unknown> = {}) {
  await clearRateLimit();
  const response = await post(
    '/api/auth/sign-in/social',
    { provider: 'github', callbackURL: '/library', ...body },
    { cookie: jar.header() },
  );
  jar.take(response);
  return response;
}

async function signIn(identity: Identity, jar = new Jar()) {
  const code = randomBytes(6).toString('hex');
  identities.set(code, identity);
  const start = await startSignIn(jar);
  assert.equal(start.status, 200);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const callback = await fetch(
    `${base}/api/auth/callback/github?code=${code}&state=${encodeURIComponent(state)}`,
    { redirect: 'manual', headers: { cookie: jar.header() } },
  );
  const setCookies = jar.take(callback);
  return { jar, callback, setCookies };
}

const me = (jar: Jar) =>
  fetch(`${base}/api/me`, { headers: { cookie: jar.header() } });
const signOut = (jar: Jar, headers: Record<string, string> = {}) =>
  post('/api/auth/sign-out', {}, { cookie: jar.header(), ...headers });
const tokenOf = (jar: Jar) =>
  decodeURIComponent(jar.get(SESSION_COOKIE) ?? '').split('.')[0] ?? '';
const count = async (query: string) =>
  Number((await rows<{ n: number }>(inspect, query))[0]?.n);

/** Captures everything written to stdout/stderr while `run` executes. */
async function captureOutput<T>(run: () => Promise<T>) {
  const written: string[] = [];
  const out = process.stdout.write.bind(process.stdout);
  const err = process.stderr.write.bind(process.stderr);
  const record = (chunk: unknown) => {
    written.push(String(chunk));
    return true;
  };
  process.stdout.write = record as typeof process.stdout.write;
  process.stderr.write = record as typeof process.stderr.write;
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    process.stdout.write = out;
    process.stderr.write = err;
  }
}

// ---- Lifecycle -------------------------------------------------------------------------------

before(async () => {
  admin = connect(ADMIN_URL);
  const taken = await rows<{ rolname: string }>(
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
  for (const role of ROLES) {
    await rows(admin, `CREATE ROLE ${role} ${ordinary} PASSWORD '${password}'`);
  }
  await rows(admin, `CREATE DATABASE ${dbName}`);
  await rows(
    admin,
    `REVOKE CONNECT, TEMPORARY ON DATABASE ${dbName} FROM PUBLIC`,
  );
  await rows(
    admin,
    `GRANT CONNECT, CREATE ON DATABASE ${dbName} TO game_migrate`,
  );
  await rows(admin, `GRANT CONNECT ON DATABASE ${dbName} TO game_runtime`);
  inspect = connect(urlFor('postgres'));
  for (const statement of [
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC',
    'ALTER SCHEMA public OWNER TO game_migrate',
    'GRANT USAGE ON SCHEMA public TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO game_runtime',
    'ALTER DEFAULT PRIVILEGES FOR ROLE game_migrate IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO game_runtime',
  ]) {
    await rows(inspect, statement);
  }
  await applyMigrations(
    {
      connectionString: urlFor('game_migrate'),
      expectedDatabase: dbName,
      expectedRole: 'game_migrate',
    },
    MIGRATIONS,
  );
  // Failure injection, owned by this disposable database only.
  for (const [table, timing, condition, message] of [
    [
      'account',
      'INSERT',
      `NEW.account_id = '9001'`,
      'injected-account-failure',
    ],
    [
      'session',
      'DELETE',
      `OLD.user_agent = 'block-revocation'`,
      'injected-revocation-failure',
    ],
    [
      'verification',
      'INSERT',
      `current_setting('offscreen.fail_verification', true) = 'on'`,
      'sensitive-marker-7f3a',
    ],
  ] as const) {
    await rows(
      inspect,
      `CREATE FUNCTION fail_${table}() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN
         IF ${condition} THEN RAISE EXCEPTION '${message}'; END IF;
         RETURN COALESCE(NEW, OLD);
       END $$`,
    );
    await rows(
      inspect,
      `CREATE TRIGGER fail_${table} BEFORE ${timing} ON ${table} FOR EACH ROW EXECUTE FUNCTION fail_${table}()`,
    );
  }

  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return url.hostname === 'github.com' || url.hostname === 'api.github.com'
      ? github(url, init)
      : realFetch(input, init);
  };
  runtime = connect(urlFor('game_runtime'));
  auth = createAuth(runtime.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  app = await createApp(runtime, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  await inspect?.close();
  await rows(admin, `DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  for (const role of ROLES) await rows(admin, `DROP ROLE IF EXISTS ${role}`);
  await admin.close();
});

// ---- Sign-in ---------------------------------------------------------------------------------

test('first sign-in provisions one user and one account, then a database session in an HttpOnly cookie', async () => {
  const { jar, callback, setCookies } = await signIn({
    id: 101,
    email: 'a101@example.test',
  });
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('location'), '/library');
  const session = setCookies.find((line) =>
    line.startsWith(`${SESSION_COOKIE}=`),
  );
  assert.ok(
    session && /HttpOnly/i.test(session) && /SameSite=Lax/i.test(session),
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM "user" WHERE email = 'a101@example.test'`,
    ),
    1,
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE account_id = '101' AND provider_id = 'github'`,
    ),
    1,
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM session WHERE token = '${tokenOf(jar)}'`,
    ),
    1,
  );
  // Stored provider tokens are encrypted, never the raw value.
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE access_token LIKE 'token-%'`,
    ),
    0,
  );
  const body = (await (await me(jar)).json()) as object;
  assert.deepEqual(Object.keys(body).sort(), [
    'email',
    'id',
    'name',
    'ownerTag',
  ]);
  assert.ok(!JSON.stringify(body).includes(tokenOf(jar)));
});

test('a later sign-in with the same GitHub identity reaches the same user', async () => {
  const first = await signIn({ id: 102, email: 'a102@example.test' });
  const second = await signIn({ id: 102, email: 'a102@example.test' });
  const a = (await (await me(first.jar)).json()) as { id: string };
  const b = (await (await me(second.jar)).json()) as { id: string };
  assert.equal(a.id, b.id);
  assert.notEqual(tokenOf(first.jar), tokenOf(second.jar));
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM "user" WHERE email = 'a102@example.test'`,
    ),
    1,
  );
});

test('concurrent first sign-ins of one GitHub identity leave exactly one user and one account', async () => {
  // Concurrent starts would trip the native sign-in rate limit; the callbacks race.
  const starts = [];
  for (let i = 0; i < 4; i += 1) {
    const jar = new Jar();
    const code = randomBytes(6).toString('hex');
    identities.set(code, { id: 103, email: 'a103@example.test' });
    const start = await startSignIn(jar);
    const { url } = (await start.json()) as { url: string };
    starts.push({
      jar,
      code,
      state: new URL(url).searchParams.get('state') ?? '',
    });
  }
  await Promise.all(
    starts.map(async ({ jar, code, state }) =>
      jar.take(
        await fetch(
          `${base}/api/auth/callback/github?code=${code}&state=${state}`,
          {
            redirect: 'manual',
            headers: { cookie: jar.header() },
          },
        ),
      ),
    ),
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM "user" WHERE email = 'a103@example.test'`,
    ),
    1,
  );
  assert.equal(
    await count(`SELECT count(*)::int n FROM account WHERE account_id = '103'`),
    1,
  );
  const ids = new Set<string>();
  for (const { jar } of starts) {
    const response = await me(jar);
    if (response.status === 200)
      ids.add(((await response.json()) as { id: string }).id);
    else assert.equal(response.status, 401);
  }
  assert.ok(ids.size <= 1);
});

test('a failure while provisioning leaves no partial user and no authenticated success', async () => {
  const { jar, callback } = await signIn({
    id: 9001,
    email: 'a9001@example.test',
  });
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get('location') ?? '', /[?&]error=/);
  assert.equal(jar.get(SESSION_COOKIE), undefined);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM "user" WHERE email = 'a9001@example.test'`,
    ),
    0,
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE account_id = '9001'`,
    ),
    0,
  );
});

test('caller OAuth parameters are refused with a typed 400 before any OAuth state or provider call', async () => {
  const before = await count('SELECT count(*)::int n FROM verification');
  const calls = providerCalls.length;
  for (const extra of [
    { scopes: ['repo'] },
    { additionalParams: { prompt: 'none' } },
    { loginHint: 'x' },
    { idToken: { token: 'x' } },
    { additionalData: { x: 1 } },
  ]) {
    const response = await startSignIn(new Jar(), extra);
    assert.equal(response.status, 400, JSON.stringify(extra));
    assert.equal(
      ((await response.json()) as { code: string }).code,
      'SIGN_IN_PARAMETER_REFUSED',
    );
  }
  const unsafe = await startSignIn(new Jar(), { callbackURL: '/library x' });
  assert.equal(unsafe.status, 400);
  assert.equal(
    ((await unsafe.json()) as { code: string }).code,
    'INVALID_REDIRECT_URL',
  );
  const foreign = await startSignIn(new Jar(), {
    callbackURL: 'https://evil.example/',
  });
  assert.equal(foreign.status, 403);
  assert.equal(await count('SELECT count(*)::int n FROM verification'), before);
  assert.equal(providerCalls.length, calls);
  // The accepted request asks GitHub for exactly the fixed scopes: the provider's defaults and the configured one.
  const ok = await startSignIn(new Jar());
  const { url } = (await ok.json()) as { url: string };
  assert.deepEqual(
    new Set(new URL(url).searchParams.get('scope')?.split(' ')),
    new Set(['read:user', 'user:email']),
  );
});

// ---- Session read ----------------------------------------------------------------------------

test('session reads verify the database: revoked, expired and forged sessions are unauthenticated, none is renewed', async () => {
  const { jar } = await signIn({ id: 104, email: 'a104@example.test' });
  const token = tokenOf(jar);
  // Inside the native renewal window: a refreshing read would extend it.
  await rows(
    inspect,
    `UPDATE session SET expires_at = now() + interval '1 hour', updated_at = now() - interval '2 days' WHERE token = '${token}'`,
  );
  const [{ expires_at: was } = { expires_at: '' }] = await rows<{
    expires_at: string;
  }>(inspect, `SELECT expires_at::text FROM session WHERE token = '${token}'`);
  for (let i = 0; i < 3; i += 1) assert.equal((await me(jar)).status, 200);
  // A native read without the per-call flag is not renewed either: the instance disables it.
  assert.ok(
    await auth.api.getSession({
      headers: new Headers({ cookie: jar.header() }),
    }),
  );
  const [{ expires_at: is } = { expires_at: '' }] = await rows<{
    expires_at: string;
  }>(inspect, `SELECT expires_at::text FROM session WHERE token = '${token}'`);
  assert.equal(is, was);
  await rows(
    inspect,
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
  );
  assert.equal((await me(jar)).status, 401);
  const forged = new Jar();
  forged.take(
    new Response(null, {
      headers: { 'set-cookie': `${SESSION_COOKIE}=${token}.forgedsignature` },
    }),
  );
  assert.equal((await me(forged)).status, 401);
});

test('an unreachable identity store answers 503, not unauthenticated', async () => {
  const { jar } = await signIn({ id: 105, email: 'a105@example.test' });
  const down = connect('postgresql://game_runtime:x@127.0.0.1:1/none');
  const downAuth = createAuth(down.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'c',
    githubClientSecret: 's',
  });
  const downApp = await createApp(down, downAuth, ORIGIN);
  try {
    await downApp.listen(0, '127.0.0.1');
    const url = await downApp.getUrl();
    const response = await fetch(`${url}/api/me`, {
      headers: { cookie: jar.header() },
    });
    assert.equal(response.status, 503);
  } finally {
    await downApp.close();
  }
});

// ---- Sign-out --------------------------------------------------------------------------------

test('sign-out revokes the current session row, clears the cookie, and the old cookie no longer authenticates', async () => {
  const { jar } = await signIn({ id: 106, email: 'a106@example.test' });
  const token = tokenOf(jar);
  const old = jar.header();
  const response = await signOut(jar);
  assert.equal(response.status, 200);
  const cleared = response.headers
    .getSetCookie()
    .find((l) => l.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(cleared && /Max-Age=0/i.test(cleared));
  assert.equal(
    await count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`),
    0,
  );
  assert.equal(
    (await fetch(`${base}/api/me`, { headers: { cookie: old } })).status,
    401,
  );
});

test('sign-out with no or a stale session succeeds and clears the stale cookie', async () => {
  assert.equal((await signOut(new Jar())).status, 200);
  const stale = new Jar();
  stale.take(
    new Response(null, {
      headers: { 'set-cookie': `${SESSION_COOKIE}=unknown.signature` },
    }),
  );
  const response = await signOut(stale);
  assert.equal(response.status, 200);
  assert.ok(
    response.headers
      .getSetCookie()
      .some((l) => l.startsWith(`${SESSION_COOKIE}=`)),
  );
});

test('a failed revocation answers 503, keeps the cookie and the session, and a retry succeeds', async () => {
  const { jar } = await signIn({ id: 107, email: 'a107@example.test' });
  const token = tokenOf(jar);
  await rows(
    inspect,
    `UPDATE session SET user_agent = 'block-revocation' WHERE token = '${token}'`,
  );
  const { result: failed, output } = await captureOutput(() => signOut(jar));
  assert.equal(failed.status, 503);
  assert.equal(
    ((await failed.json()) as { code: string }).code,
    'SIGN_OUT_UNAVAILABLE',
  );
  assert.deepEqual(failed.headers.getSetCookie(), []);
  assert.ok(!output.includes('injected-revocation-failure'));
  assert.equal(
    await count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`),
    1,
  );
  assert.equal((await me(jar)).status, 200);
  await rows(
    inspect,
    `UPDATE session SET user_agent = NULL WHERE token = '${token}'`,
  );
  assert.equal((await signOut(jar)).status, 200);
  assert.equal(
    await count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`),
    0,
  );
});

test('cookie-authenticated sign-out from an untrusted or missing origin is refused before any revocation', async () => {
  const { jar } = await signIn({ id: 108, email: 'a108@example.test' });
  const token = tokenOf(jar);
  for (const origin of ['https://evil.example', 'null']) {
    const response = await signOut(jar, { origin });
    assert.equal(response.status, 403, origin);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
  const noOrigin = await fetch(`${base}/api/auth/sign-out`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar.header() },
    body: '{}',
  });
  assert.equal(noOrigin.status, 403);
  assert.equal(
    await count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`),
    1,
  );
  assert.equal((await me(jar)).status, 200);
});

// ---- Raw mount privacy, provider settlement and shutdown -------------------------------------

test('an unexpected SDK failure on the raw mount is a sanitized Problem Details 500 with nothing printed', async () => {
  await rows(
    inspect,
    `ALTER DATABASE ${dbName} SET offscreen.fail_verification = 'on'`,
  );
  // Pool connections read the setting when they open; a fresh app gets fresh connections.
  const fresh = connect(urlFor('game_runtime'));
  const freshAuth = createAuth(fresh.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'c',
    githubClientSecret: 's',
  });
  const freshApp = await createApp(fresh, freshAuth, ORIGIN);
  try {
    await freshApp.listen(0, '127.0.0.1');
    const url = await freshApp.getUrl();
    await clearRateLimit();
    const { result, output } = await captureOutput(async () => {
      const response = await fetch(`${url}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'github', callbackURL: '/library' }),
      });
      return { response, text: await response.text() };
    });
    assert.equal(result.response.status, 500);
    assert.equal(
      result.response.headers.get('content-type'),
      'application/problem+json; charset=utf-8',
    );
    assert.deepEqual(JSON.parse(result.text), {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'internal_error',
    });
    assert.deepEqual(result.response.headers.getSetCookie(), []);
    assert.equal(result.response.headers.get('location'), null);
    assert.ok(
      !output.includes('sensitive-marker-7f3a') &&
        !output.includes('SERVER_ERROR'),
      output,
    );
  } finally {
    await rows(
      inspect,
      `ALTER DATABASE ${dbName} RESET offscreen.fail_verification`,
    );
    await freshApp.close();
  }
});

test('a stalled GitHub call settles at its deadline without a session, and close waits for it', async () => {
  const jar = new Jar();
  const code = randomBytes(6).toString('hex');
  identities.set(code, { id: 109, email: 'a109@example.test', stall: 'token' });
  const start = await startSignIn(jar);
  const { url } = (await start.json()) as { url: string };
  const state = new URL(url).searchParams.get('state') ?? '';
  const fresh = connect(urlFor('game_runtime'));
  const freshAuth = createAuth(fresh.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  const events: string[] = [];
  const close = fresh.close.bind(fresh);
  fresh.close = async () => {
    events.push('db.close');
    await close();
  };
  const freshApp = await createApp(fresh, freshAuth, ORIGIN);
  await freshApp.listen(0, '127.0.0.1');
  const freshUrl = await freshApp.getUrl();
  const callsBefore = providerCalls.length;
  const started = performance.now();
  let settledAt = 0;
  const callback = fetch(
    `${freshUrl}/api/auth/callback/github?code=${code}&state=${state}`,
    {
      redirect: 'manual',
      headers: { cookie: jar.header() },
    },
  ).then((response) => {
    events.push('callback.settled');
    settledAt = performance.now();
    return response;
  });
  // Close only once the callback is actually waiting on GitHub.
  while (
    providerCalls.length === callsBefore &&
    performance.now() - started < 2_000
  ) {
    await new Promise((r) => setTimeout(r, 10));
  }
  await freshApp.close();
  const response = await callback;
  const elapsed = settledAt - started;
  assert.ok(elapsed >= 4_900 && elapsed < 7_500, `${elapsed} ms`);
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.ok(
    !response.headers
      .getSetCookie()
      .some((l) => l.startsWith(`${SESSION_COOKIE}=`)),
  );
  assert.deepEqual(events, ['callback.settled', 'db.close']);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM "user" WHERE email = 'a109@example.test'`,
    ),
    0,
  );
});
