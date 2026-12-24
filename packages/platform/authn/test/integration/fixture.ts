// The real Better Auth instance over real PostgreSQL, called through its own handler (no API host).
// Needs DB_TEST_ADMIN_URL. GitHub is a stand-in on global fetch; no request leaves the machine.
import assert from 'node:assert/strict';
import { Console } from 'node:console';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, vi } from 'vitest';
import { z } from 'zod';
import type { Database } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createAuthnServices, type AuthConfig } from '../../src/index.js';

/** The value, or a descriptive failure when a test premise does not hold. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

export const ORIGIN = 'http://localhost:3000';
export const SECRET = 'native-auth-placeholder-secret-1234567890';
export const SESSION_COOKIE = 'better-auth.session_token';
/** Text that GitHub or the store produces in a failure; it must never come out. */
export const SENTINEL = 'sentinel-c4e1-do-not-print';
export const CONFIG: AuthConfig = {
  origin: ORIGIN,
  secret: SECRET,
  githubClientId: 'synthetic-client',
  githubClientSecret: 'synthetic-secret',
};

/** The instance with the session service the host asks who is asking. */
export type Instance = ReturnType<typeof instance>;

// ---- GitHub stand-in --------------------------------------------------------------------------

export type Failure = 'stall' | 'token-error' | 'user-invalid' | 'user-500';
export interface Identity {
  id: number;
  email: string;
  fail?: Failure;
}
const identities = new Map<string, Identity>(); // authorization code -> identity
/** Every call the stand-in received. */
export const providerCalls: { path: string; code: string; at: number }[] = [];
/** Anything that was neither GitHub nor loopback; refused. */
export const foreignCalls: string[] = [];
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
        init?.body instanceof URLSearchParams || typeof init?.body === 'string'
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
      // Never answers; only the provider's own deadline can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason;
          reject(reason instanceof Error ? reason : new Error(String(reason)));
        });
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
          login: `u${String(identity.id)}`,
          name: `User ${String(identity.id)}`,
          email: identity.email,
          avatar_url: null,
        })
      : json([{ email: identity.email, primary: true, verified: true }]),
  );
}

/** Makes the deadlines a call asks for pass fifty times sooner; returns those asked for, in ms. */
export function hurryDeadlines(): number[] {
  const asked: number[] = [];
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    asked.push(ms);
    return timeout(ms / 50);
  });
  return asked;
}

// ---- Requests through the instance's own handler ----------------------------------------------

/** Keeps the name=value pairs of every Set-Cookie seen; an expired cookie is removed. */
export class Jar {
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
  static with(token: string, name = SESSION_COOKIE) {
    const jar = new Jar();
    jar.cookies.set(name, token);
    return jar;
  }
}

export type Client = ReturnType<typeof client>;

/** Requests to one instance, from one client address, as its host would pass them. */
export function client(
  auth: Instance,
  { origin = ORIGIN, address = '127.0.0.1' } = {},
) {
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('x-offscreen-client-ip', address);
    return auth.handler(
      new Request(`${origin}/api/auth${path}`, {
        ...init,
        headers,
        redirect: 'manual',
      }),
    );
  };
  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    call(path, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });

  async function startSignIn(jar: Jar, body: Record<string, unknown> = {}) {
    await clearRateLimit(address);
    const response = await post(
      '/sign-in/social',
      { provider: 'github', callbackURL: '/library', ...body },
      { cookie: jar.header() },
    );
    jar.take(response);
    return response;
  }

  /** Starts a sign-in for `identity`; returns the callback path GitHub would redirect to. */
  async function authorize(identity: Identity, jar: Jar) {
    const code = randomBytes(6).toString('hex');
    identities.set(code, identity);
    const start = await startSignIn(jar);
    assert.equal(start.status, 200);
    const url = await urlOf(start);
    const state = new URL(url).searchParams.get('state') ?? '';
    return {
      code,
      callbackPath: `/callback/github?code=${code}&state=${encodeURIComponent(state)}`,
    };
  }

  const callback = (jar: Jar, callbackPath: string) =>
    call(callbackPath, { headers: { cookie: jar.header() } });

  async function signIn(identity: Identity, jar = new Jar()) {
    const { callbackPath } = await authorize(identity, jar);
    const response = await callback(jar, callbackPath);
    const setCookies = jar.take(response);
    return { jar, response, setCookies, callbackPath };
  }

  const signOut = (jar: Jar, headers: Record<string, string> = {}) =>
    post('/sign-out', {}, { cookie: jar.header(), ...headers });

  return { call, post, startSignIn, authorize, callback, signIn, signOut };
}

// ---- Store access for setup, faults and assertions -------------------------------------------

let database: TestDatabase | undefined;
let inspect: Database['db'] | undefined; // superuser on the test database

export async function sql(query: string) {
  assert.ok(inspect, 'the fixture is not provisioned');
  return (await inspect.execute(query)).rows;
}
/** Runs `query` and parses every row with `row`, so a column of the wrong shape fails here. */
export async function rowsOf<S extends z.ZodType>(query: string, row: S) {
  return (await sql(query)).map((value) => row.parse(value));
}
const countRow = z.object({ n: z.coerce.number() });
export const count = async (query: string) =>
  Number((await rowsOf(query, countRow))[0]?.n);
const urlBody = z.object({ url: z.string() });
const codeBody = z.object({ code: z.string() });
/** The `url` of a sign-in start response. */
export async function urlOf(response: Response) {
  return urlBody.parse(await response.json()).url;
}
/** The refusal `code` of a response body. */
export async function codeOf(response: Response) {
  return codeBody.parse(await response.json()).code;
}
export const users = (email: string) =>
  count(`SELECT count(*)::int n FROM "user" WHERE email = '${email}'`);
export const sessions = (token: string) =>
  count(`SELECT count(*)::int n FROM session WHERE token = '${token}'`);
export const clearRateLimit = (address: string) =>
  sql(`DELETE FROM rate_limit WHERE key LIKE '${address}|%'`);
/** The session token inside a signed cookie value. */
export const tokenOf = (jar: Jar, name = SESSION_COOKIE) =>
  decodeURIComponent(jar.get(name) ?? '').split('.')[0] ?? '';
export const sessionCookieSet = (response: Response, name = SESSION_COOKIE) =>
  response.headers.getSetCookie().some((line) => line.startsWith(`${name}=`));

/** The test database itself, for a race. */
export const testStore = () => must(database, 'the test database');

/** A runtime-role store, as an application process holds it. Closed by the fixture. */
export function runtimeStore(): Database {
  return testStore().openDatabase('runtime');
}

/** A further instance over its own pool of the same database, as another replica. */
export function instance(config: Partial<AuthConfig> = {}) {
  return instanceOver(runtimeStore().db, { ...CONFIG, ...config });
}

export function instanceOver(db: Database['db'], config: AuthConfig) {
  const { auth, sessions } = createAuthnServices(db, config);
  return Object.assign(auth, { sessions });
}

/** Everything written to stdout and stderr while `run` executes; the writes still go out. */
export async function captureOutput<T>(run: () => Promise<T>) {
  const written: string[] = [];
  const streams = [process.stdout, process.stderr];
  const originals = streams.map((stream) => ({
    stream,
    write: stream.write.bind(stream),
  }));
  originals.forEach(({ stream, write }) => {
    stream.write = (chunk: string | Uint8Array, ...rest: never[]) => {
      written.push(String(chunk));
      return write(chunk, ...rest);
    };
  });
  // Vitest's own console bypasses the streams; this one writes to them, as in an application.
  const runnerConsole = globalThis.console;
  globalThis.console = new Console(process.stdout, process.stderr);
  try {
    return { result: await run(), output: written.join('') };
  } finally {
    globalThis.console = runnerConsole;
    originals.forEach(({ stream, write }) => (stream.write = write));
  }
}

/** Registers provisioning and cleanup for the calling test file; `ready` runs once the store is up. */
export function useNativeStore(ready: () => void) {
  beforeAll(async () => {
    database = await createTestDatabase();
    inspect = database.openDatabase('admin').db;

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
    ready();
  });

  afterAll(async () => {
    globalThis.fetch = realFetch;
    assert.deepEqual(foreignCalls, [], 'a request left for a foreign host');
    await database?.close();
  });
}
