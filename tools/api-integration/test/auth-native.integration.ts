// The real API, the real Better Auth SDK and real PostgreSQL. Needs ONE disposable PostgreSQL
// superuser URL in DB_TEST_ADMIN_URL. The suite refuses an instance that already has the exact
// game_migrate/game_runtime roles, creates them and one uniquely named database, applies the full
// migration history, and on exit drops only what this run created, also after a partial setup.
// AUTH_NATIVE_FAILPOINT=after-database stops setup on purpose to prove that cleanup.
// GitHub is replaced in-process by a stand-in on global fetch; no request leaves the machine.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { betterAuth } from 'better-auth';
import { createApp } from '@offscreen/api/app';
import { authOptions, createAuth } from '@offscreen/authn';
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
const SENTINEL = 'sentinel-c4e1-do-not-print';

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

/** Only what this run created; cleanup never touches anything else. */
const created = { roles: [] as string[], database: false };
let admin: Sql | undefined; // superuser, on the server's maintenance database
let inspect: Sql; // superuser, on the test database: faults and assertions
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let auth: ReturnType<typeof createAuth>;
let base = '';

// ---- GitHub stand-in and outbound traffic ----------------------------------------------------

type Failure = 'stall' | 'token-error' | 'user-invalid' | 'user-500';
type Identity = { id: number; email: string; fail?: Failure };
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
    ? (new URLSearchParams(String(init?.body ?? '')).get('code') ?? '')
    : String(new Headers(init?.headers).get('authorization')).replace(
        /^Bearer token-/,
        '',
      );
  providerCalls.push({ path: url.pathname, code, at: performance.now() });
  const identity = identities.get(code);
  if (!identity) return Promise.resolve(new Response(null, { status: 401 }));
  if (tokenCall) {
    if (identity.fail === 'stall') {
      // Never answers; only the provider's own deadline signal can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        );
      });
    }
    return Promise.resolve(
      identity.fail === 'token-error'
        ? json({ error: 'bad_verification_code', error_description: SENTINEL })
        : json({ access_token: `token-${code}`, token_type: 'bearer' }),
    );
  }
  if (identity.fail === 'user-invalid') {
    return Promise.resolve(
      new Response(`{"id": ${SENTINEL}`, {
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (identity.fail === 'user-500') {
    return Promise.resolve(json({ message: SENTINEL }, 500));
  }
  return Promise.resolve(
    url.pathname === '/user'
      ? json({
          id: identity.id,
          login: `u${identity.id}`,
          name: `User ${identity.id}`,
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
  static with(token: string) {
    const jar = new Jar();
    jar.cookies.set(SESSION_COOKIE, token);
    return jar;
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
  const { url: authorization } = (await start.json()) as { url: string };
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
const meId = async (jar: Jar) =>
  ((await (await me(jar)).json()) as { id: string }).id;
const signOut = (jar: Jar, headers: Record<string, string> = {}) =>
  post('/api/auth/sign-out', {}, { cookie: jar.header(), ...headers });
const tokenOf = (jar: Jar) =>
  decodeURIComponent(jar.get(SESSION_COOKIE) ?? '').split('.')[0] ?? '';
const count = async (query: string) =>
  Number((await rows<{ n: number }>(inspect, query))[0]?.n);
const users = (email: string) =>
  count(`SELECT count(*)::int n FROM "user" WHERE email = '${email}'`);
const sessions = (token: string) =>
  count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`);
const sessionCookieSet = (response: Response) =>
  response.headers
    .getSetCookie()
    .some((line) => line.startsWith(`${SESSION_COOKIE}=`));
/** A failed callback: the native error redirect, or the API's sanitized 500 for an unexpected error. */
function assertFailedCallback(
  response: Response,
  text: string,
  expected: 302 | 500,
) {
  assert.equal(response.status, expected);
  assert.ok(!sessionCookieSet(response));
  if (expected === 302) {
    assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  } else {
    assert.deepEqual(JSON.parse(text), {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'internal_error',
    });
  }
}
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
  const streams = [process.stdout, process.stderr];
  const originals = streams.map((stream) => stream.write.bind(stream));
  streams.forEach((stream, i) => {
    stream.write = ((chunk: unknown, ...rest: never[]) => {
      written.push(String(chunk));
      return originals[i]!(chunk as string, ...rest);
    }) as typeof stream.write;
  });
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    streams.forEach((stream, i) => (stream.write = originals[i]!));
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
  const replicaAuth = createAuth(database.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  const instance = await createApp(database, replicaAuth, ORIGIN);
  await instance.listen(0, '127.0.0.1');
  return { instance, url: await instance.getUrl(), events };
}

/** A raw request from a chosen loopback source address, which the API takes as the client address. */
function fromAddress(
  url: string,
  path: string,
  localAddress: string,
  body: unknown,
) {
  return new Promise<number>((done, fail) => {
    const payload = JSON.stringify(body);
    const outgoing = httpRequest(
      `${url}${path}`,
      {
        method: 'POST',
        localAddress,
        agent: false,
        headers: {
          origin: ORIGIN,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload),
        },
      },
      (response) => {
        response.resume();
        response.on('end', () => done(response.statusCode ?? 0));
      },
    );
    outgoing.on('error', fail);
    outgoing.end(payload);
  });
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
  await applyMigrations(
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
      'account',
      'INSERT',
      `IF NEW.account_id = '9001' THEN RAISE EXCEPTION 'injected-account-failure'; END IF;`,
    ],
    [
      'session',
      'INSERT',
      `IF ${on('session-insert')} THEN RAISE EXCEPTION 'injected-session-failure'; END IF;`,
    ],
    [
      'session',
      'DELETE',
      `IF OLD.user_agent = 'block-revocation' THEN RAISE EXCEPTION 'injected-revocation-failure'; END IF;
       IF OLD.user_agent = 'suppress-revocation' THEN RETURN NULL; END IF;`,
    ],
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
  auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: SECRET,
    githubClientId: 'synthetic-client',
    githubClientSecret: 'synthetic-secret',
  });
  app = await createApp(database, auth, ORIGIN);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

after(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  await inspect?.close();
  if (created.database) {
    await rows(admin!, `DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  }
  for (const role of created.roles.reverse()) {
    await rows(admin!, `DROP ROLE IF EXISTS ${role}`);
  }
  await admin?.close();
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
  assert.equal(await users('a101@example.test'), 1);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE account_id = '101' AND provider_id = 'github'`,
    ),
    1,
  );
  assert.equal(await sessions(tokenOf(jar)), 1);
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

test('a later sign-in with the same GitHub identity reaches the same user under a new owner tag', async () => {
  const first = await signIn({ id: 102, email: 'a102@example.test' });
  const second = await signIn({ id: 102, email: 'a102@example.test' });
  assert.equal(await meId(first.jar), await meId(second.jar));
  assert.notEqual(tokenOf(first.jar), tokenOf(second.jar));
  // Session incarnation: the tag is stable within a session and changes on re-login.
  const tag = async (jar: Jar) =>
    ((await (await me(jar)).json()) as { ownerTag: string }).ownerTag;
  assert.equal(await tag(first.jar), await tag(first.jar));
  assert.notEqual(await tag(first.jar), await tag(second.jar));
  assert.equal(await users('a102@example.test'), 1);
});

test('concurrent first sign-ins of one GitHub identity leave one user and one account, and at least one is authenticated', async () => {
  // The starts are sequential (each clears this client's limit); the callbacks race.
  const flows = [];
  for (let i = 0; i < 4; i += 1) {
    const jar = new Jar();
    const { callbackUrl } = await authorize(
      { id: 103, email: 'a103@example.test' },
      jar,
    );
    flows.push({ jar, callbackUrl });
  }
  await Promise.all(
    flows.map(async ({ jar, callbackUrl }) =>
      jar.take(await callback(jar, callbackUrl)),
    ),
  );
  assert.equal(await users('a103@example.test'), 1);
  assert.equal(
    await count(`SELECT count(*)::int n FROM account WHERE account_id = '103'`),
    1,
  );
  const ids = new Set<string>();
  for (const { jar } of flows) {
    const response = await me(jar);
    if (response.status === 200)
      ids.add(((await response.json()) as { id: string }).id);
    else assert.equal(response.status, 401);
  }
  assert.equal(ids.size, 1);
});

test('a failure while provisioning leaves no partial user and no authenticated success', async () => {
  const { jar, callback } = await signIn({
    id: 9001,
    email: 'a9001@example.test',
  });
  assert.equal(callback.status, 302);
  assert.match(callback.headers.get('location') ?? '', /[?&]error=/);
  assert.equal(jar.get(SESSION_COOKIE), undefined);
  assert.equal(await users('a9001@example.test'), 0);
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE account_id = '9001'`,
    ),
    0,
  );
});

test('a session failure after provisioning gives no authenticated success; the identity stays and a later sign-in reaches it', async () => {
  await setFault('session-insert', true);
  try {
    const { result, output } = await captureOutput(() =>
      signIn({ id: 110, email: 'a110@example.test' }),
    );
    // The session insert is not a typed SDK error, so it reaches the sanitized boundary.
    assertFailedCallback(result.callback, await result.callback.text(), 500);
    assert.equal(result.jar.get(SESSION_COOKIE), undefined);
    assert.ok(!output.includes('injected-session-failure'), output);
  } finally {
    await setFault('session-insert', false);
  }
  const [{ id } = { id: '' }] = await rows<{ id: string }>(
    inspect,
    `SELECT u.id FROM "user" u JOIN account a ON a.user_id = u.id
      WHERE u.email = 'a110@example.test' AND a.account_id = '110'`,
  );
  assert.ok(id, 'the provisioned identity remains');
  const { jar } = await signIn({ id: 110, email: 'a110@example.test' });
  assert.equal(await meId(jar), id);
  assert.equal(await users('a110@example.test'), 1);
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
  const unsafe = await startSignIn(new Jar(), {
    callbackURL: '/library\u2028x',
  });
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
  // GitHub is asked for exactly the fixed scopes: the provider's defaults and the configured one.
  const ok = await startSignIn(new Jar());
  const { url } = (await ok.json()) as { url: string };
  assert.deepEqual(
    new Set(new URL(url).searchParams.get('scope')?.split(' ')),
    new Set(['read:user', 'user:email']),
  );
});

test('native provider failures and invalid responses end in an error redirect with nothing echoed or printed', async () => {
  // A provider error answer is a native error redirect; an unparseable profile is an
  // unexpected error and reaches the sanitized 500.
  for (const [fail, expected] of [
    ['token-error', 302],
    ['user-invalid', 500],
    ['user-500', 302],
  ] as const) {
    const { result, output } = await captureOutput(async () => {
      const { jar, callback } = await signIn({
        id: 111,
        email: 'a111@example.test',
        fail,
      });
      return { jar, callback, text: await callback.text() };
    });
    const { jar, callback, text } = result;
    assertFailedCallback(callback, text, expected);
    const location = callback.headers.get('location') ?? '';
    for (const surface of [location, text, output]) {
      assert.ok(!surface.includes(SENTINEL), `${fail}: ${surface}`);
    }
    assert.equal(jar.get(SESSION_COOKIE), undefined, fail);
  }
  assert.equal(await users('a111@example.test'), 0);
});

// ---- Rate limits across replicas -------------------------------------------------------------

test('native rate limits hold across two replicas: 3 per 10 s for sign-in, 60 per 60 s otherwise', async () => {
  const second = await replica();
  try {
    const urls = [base, second.url];
    const burst = async (
      path: string,
      address: string,
      n: number,
      body: unknown,
    ) => {
      const statuses = await Promise.all(
        Array.from({ length: n }, (_, i) =>
          fromAddress(urls[i % 2]!, path, address, body),
        ),
      );
      const counts: Record<number, number> = {};
      for (const status of statuses) counts[status] = (counts[status] ?? 0) + 1;
      return counts;
    };
    const signInBurst = await burst(
      '/api/auth/sign-in/social',
      '127.0.0.2',
      8,
      {
        provider: 'github',
        callbackURL: '/library',
      },
    );
    assert.deepEqual(signInBurst, { 200: 3, 429: 5 });
    const signOutBurst = await burst('/api/auth/sign-out', '127.0.0.3', 70, {});
    assert.deepEqual(signOutBurst, { 200: 60, 429: 10 });
    // Scopes are per address and path: neither burst limited the other or this client.
    assert.deepEqual(await burst('/api/auth/sign-out', '127.0.0.2', 1, {}), {
      200: 1,
    });
    assert.equal((await signOut(new Jar())).status, 200);
  } finally {
    await second.instance.close();
  }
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
  const expiry = async () =>
    (
      await rows<{ e: string }>(
        inspect,
        `SELECT expires_at::text e FROM session WHERE token = '${token}'`,
      )
    )[0]?.e;
  const was = await expiry();
  for (let i = 0; i < 3; i += 1) assert.equal((await me(jar)).status, 200);
  // A native read without the per-call flag is not renewed either: the instance disables it.
  assert.ok(
    await auth.api.getSession({
      headers: new Headers({ cookie: jar.header() }),
    }),
  );
  assert.equal(await expiry(), was);
  await rows(
    inspect,
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
  );
  assert.equal((await me(jar)).status, 401);
  assert.equal((await me(Jar.with(`${token}.forgedsignature`))).status, 401);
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
    const response = await fetch(`${await downApp.getUrl()}/api/me`, {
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
  assert.equal(await sessions(token), 0);
  assert.equal(
    (await fetch(`${base}/api/me`, { headers: { cookie: old } })).status,
    401,
  );
});

test('sign-out with no or a stale session succeeds and clears the stale cookie', async () => {
  assert.equal((await signOut(new Jar())).status, 200);
  const response = await signOut(Jar.with('unknown.signature'));
  assert.equal(response.status, 200);
  assert.ok(sessionCookieSet(response));
});

test('an unconfirmed revocation answers 503 and keeps the cookie and the session; a retry succeeds', async () => {
  // A raised deletion, a deletion silently suppressed, and a lookup that fails.
  const faults = [
    {
      name: 'deletion raises',
      on: (token: string) =>
        `UPDATE session SET user_agent = 'block-revocation' WHERE token = '${token}'`,
      off: (token: string) =>
        `UPDATE session SET user_agent = NULL WHERE token = '${token}'`,
    },
    {
      name: 'deletion suppressed',
      on: (token: string) =>
        `UPDATE session SET user_agent = 'suppress-revocation' WHERE token = '${token}'`,
      off: (token: string) =>
        `UPDATE session SET user_agent = NULL WHERE token = '${token}'`,
    },
    {
      name: 'lookup fails',
      on: () => 'REVOKE SELECT ON session FROM game_runtime',
      off: () => 'GRANT SELECT ON session TO game_runtime',
    },
  ];
  for (const [i, fault] of faults.entries()) {
    const { jar } = await signIn({ id: 107, email: 'a107@example.test' });
    const token = tokenOf(jar);
    await rows(inspect, fault.on(token));
    try {
      const { result: failed, output } = await captureOutput(() =>
        signOut(jar),
      );
      assert.equal(failed.status, 503, fault.name);
      assert.equal(
        ((await failed.json()) as { code: string }).code,
        'SIGN_OUT_UNAVAILABLE',
      );
      assert.deepEqual(failed.headers.getSetCookie(), [], fault.name);
      assert.ok(!output.includes('injected-revocation-failure'));
    } finally {
      await rows(inspect, fault.off(token));
    }
    assert.equal(await sessions(token), 1, fault.name);
    assert.equal((await me(jar)).status, 200, fault.name);
    assert.equal((await signOut(jar)).status, 200, `${fault.name} retry ${i}`);
    assert.equal(await sessions(token), 0);
  }
});

test('repeated and concurrent sign-out revoke only the current session; another session of the user stays valid', async () => {
  const current = await signIn({ id: 112, email: 'a112@example.test' });
  const other = await signIn({ id: 112, email: 'a112@example.test' });
  const token = tokenOf(current.jar);
  const responses = await Promise.all(
    Array.from({ length: 3 }, () => signOut(current.jar)),
  );
  for (const response of responses) {
    assert.ok([200, 503].includes(response.status), String(response.status));
    if (response.status === 503) assert.ok(!sessionCookieSet(response));
  }
  assert.ok(responses.some((response) => response.status === 200));
  assert.equal(await sessions(token), 0);
  const again = await signOut(current.jar);
  assert.equal(again.status, 200);
  assert.equal((await me(other.jar)).status, 200);
  assert.equal(await sessions(tokenOf(other.jar)), 1);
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
  assert.equal(await sessions(token), 1);
  assert.equal((await me(jar)).status, 200);
});

// ---- Raw mount privacy, telemetry, provider settlement and shutdown --------------------------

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
    assert.deepEqual(JSON.parse(result.text), {
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      code: 'internal_error',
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

test('the SDK sends no telemetry, though a configured endpoint would receive it if it were enabled', async () => {
  const received: string[] = [];
  const sink = createServer((request, response) => {
    received.push(request.url ?? '');
    response.end();
  });
  await new Promise<void>((done) => sink.listen(0, '127.0.0.1', done));
  const previous = process.env.BETTER_AUTH_TELEMETRY_ENDPOINT;
  process.env.BETTER_AUTH_TELEMETRY_ENDPOINT = `http://127.0.0.1:${(sink.address() as AddressInfo).port}/t`;
  const waitForTraffic = () => new Promise((r) => setTimeout(r, 500));
  try {
    const database = connect(urlFor('game_runtime'));
    const config = {
      origin: ORIGIN,
      secret: SECRET,
      githubClientId: 'c',
      githubClientSecret: 's',
    };
    try {
      const product = createAuth(database.db, config);
      await (product as unknown as { $context: Promise<unknown> }).$context;
      await product.api.getSession({ headers: new Headers() });
      await waitForTraffic();
      assert.deepEqual(received, []);
      // Positive control: the same options with telemetry on do reach the endpoint.
      const control = betterAuth({
        ...authOptions(database.db, config),
        telemetry: { enabled: true },
      });
      await control.$context;
      await waitForTraffic();
      assert.ok(received.length > 0, 'the telemetry probe is live');
    } finally {
      await database.close();
    }
  } finally {
    if (previous === undefined)
      delete process.env.BETTER_AUTH_TELEMETRY_ENDPOINT;
    else process.env.BETTER_AUTH_TELEMETRY_ENDPOINT = previous;
    await new Promise((done) => sink.close(done));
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
    return tokenCallOf(code)!.at;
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
  assert.ok(settled >= 4_900 && settled < 7_500, `${settled} ms`);
  // The disconnected callback still held shutdown until its own deadline.
  assert.ok(
    closedAt - droppedTokenAt >= 4_900,
    `${closedAt - droppedTokenAt} ms`,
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
