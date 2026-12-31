// The real Better Auth instance over real PostgreSQL, called through its own handler (no API host).
// Needs DB_TEST_ADMIN_URL. GitHub is a stand-in on global fetch; no request leaves the machine.
import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { z } from 'zod';
import type { Database } from '@offscreen/db';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { AuthConfig } from '../../src/index.js';
import { createAuthnServices } from '../../src/index.js';
import type { Identity } from '../fixtures/github.js';
import { answerAsGitHub, authorizationCode } from '../fixtures/github.js';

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
export const CONFIG: AuthConfig = {
  origin: ORIGIN,
  secret: SECRET,
  githubClientId: 'synthetic-client',
  githubClientSecret: 'synthetic-secret',
};

/** Anything that was neither GitHub nor loopback; refused. */
const foreignCalls: string[] = [];
const realFetch = globalThis.fetch;

/** The instance with the session service the host asks who is asking. */
export type Instance = ReturnType<typeof instance>;

/**
 * Holds the deadlines a call asks for until the case lets one pass, so that a deadline passes when
 * the stalled request is known to have arrived and never because the machine was slow.
 */
export function holdDeadlines() {
  /** Those asked for, in ms. */
  const asked: number[] = [];
  const held = new Map<AbortSignal, AbortController>();
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    asked.push(ms);
    const controller = new AbortController();
    held.set(controller.signal, controller);
    return controller.signal;
  });
  return {
    asked,
    /** The deadline that gave a request its signal passes now, as the platform's own would. */
    pass: (signal: AbortSignal | null | undefined): void => {
      const deadline = signal ? held.get(signal) : undefined;
      assert.ok(deadline, 'the request carries no deadline');
      deadline.abort(new DOMException('the deadline passed', 'TimeoutError'));
    },
  };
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
    const code = authorizationCode(identity);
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

  /** As the page of the jar's session does: with its owner tag, where it has a session (AN-94). */
  const signOut = async (jar: Jar, headers: Record<string, string> = {}) => {
    const cookie = jar.header();
    const read = await auth.sessions.resolveSession(new Headers({ cookie }));
    const tag: Record<string, string> =
      read.kind === 'authenticated'
        ? { 'x-offscreen-owner': read.user.ownerTag }
        : {};
    return await post('/sign-out', {}, { cookie, ...tag, ...headers });
  };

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
export async function count(query: string): Promise<number> {
  return Number((await rowsOf(query, countRow))[0]?.n);
}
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
export async function users(email: string): Promise<number> {
  return await count(
    `SELECT count(*)::int AS n FROM "user" WHERE email = '${email}'`,
  );
}
export async function sessions(token: string): Promise<number> {
  return await count(
    `SELECT count(*)::int AS n FROM session WHERE token = '${token}'`,
  );
}
/** The session token inside a signed cookie value. */
export function tokenOf(jar: Jar, name = SESSION_COOKIE): string {
  return decodeURIComponent(jar.get(name) ?? '').split('.')[0] ?? '';
}
export function sessionCookieSet(
  response: Response,
  name = SESSION_COOKIE,
): boolean {
  return response.headers
    .getSetCookie()
    .some((line) => line.startsWith(`${name}=`));
}

/** The test database itself, for a race. */
export function testStore(): TestDatabase {
  return must(database, 'the test database');
}

/** A runtime-role store, as an application process holds it. Closed by the fixture. */
export function runtimeStore(): Database {
  return testStore().openDatabase('runtime');
}

/** A further instance over its own pool of the same database, as another replica. */
export function instance(
  logger: Warns = { warn: () => undefined, error: () => undefined },
) {
  return instanceOver(runtimeStore().db, CONFIG, logger);
}

type Warns = Parameters<typeof createAuthnServices>[2];

function instanceOver(db: Database['db'], config: AuthConfig, logger: Warns) {
  const { auth, sessions, closures } = createAuthnServices(db, config, logger);
  return Object.assign(auth, { sessions, closures });
}

/**
 * Registers provisioning and cleanup for the calling test file; `ready` runs once the store is up.
 * A file whose cases change the schema takes a store for each case.
 */
export function useNativeStore(
  ready: () => void,
  { forEach = 'file' }: { forEach?: 'file' | 'case' } = {},
) {
  const [open, close] =
    forEach === 'case' ? [beforeEach, afterEach] : [beforeAll, afterAll];
  open(async () => {
    database = await createTestDatabase();
    inspect = database.openDatabase('admin').db;

    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname === 'github.com' || url.hostname === 'api.github.com') {
        return answerAsGitHub(url, init);
      }
      if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
        foreignCalls.push(url.href);
        return Promise.reject(new Error(`refused external fetch: ${url.host}`));
      }
      return realFetch(input, init);
    };
    ready();
  });

  close(async () => {
    globalThis.fetch = realFetch;
    assert.deepEqual(foreignCalls, [], 'a request left for a foreign host');
    await database?.close();
  });
}
