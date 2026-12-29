import { scriptedDatabase } from '@offscreen/db/testing';
import { createAuthMiddleware } from 'better-auth/api';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { captureOutput } from '../../test/fixtures/captured-output.js';
import type { Failure } from '../../test/fixtures/github.js';
import {
  answerAsGitHub,
  authorizationCode,
  SENTINEL,
} from '../../test/fixtures/github.js';
import {
  CONFIG,
  makeKeptState,
  makeRequests,
  makeSessionCookie,
  makeUnknownState,
} from '../../test/fixtures/instance.js';
import { deriveAccountTagKey } from '../session/account-tag.rules.js';
import { deriveOwnerTagKey } from '../session/owner-tag.rules.js';
import { BetterAuthClient } from './better-auth.client.js';

const EVIL = 'https://evil.example';
const START = { provider: 'github', callbackURL: '/library' };
const MOMENT = new Date('2026-12-01T00:00:00Z');
const ACCOUNT = {
  id: 'account-1',
  providerId: 'github',
  accountId: '7',
  userId: 'user-1',
  createdAt: MOMENT,
  updatedAt: MOMENT,
};
const TOKENS = {
  accessToken: 'access',
  refreshToken: 'refresh',
  idToken: 'id',
  accessTokenExpiresAt: MOMENT,
  refreshTokenExpiresAt: MOMENT,
};
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/** A client over a store that answers nothing, and what its hooks asked of the session service. */
function setup(changes: { origin?: string; cookiePrefix?: string } = {}) {
  const asked: unknown[] = [];
  const client = new BetterAuthClient(
    scriptedDatabase().db,
    { ...CONFIG, ...changes },
    {
      revokeCurrentSession: async (headers) => {
        asked.push(['revoke', headers?.get('origin')]);
        await Promise.resolve();
      },
      removeExpired: async () => {
        asked.push(['remove']);
        await Promise.resolve();
      },
    },
    {
      createHook: () =>
        createAuthMiddleware(async () => {
          await Promise.resolve();
        }),
    },
  );
  return { client, asked };
}

/** The line that clears the session cookie at a sign-out. */
async function readSessionCookie(
  changes: Parameters<typeof setup>[0],
): Promise<string | undefined> {
  const response = await setup(changes)
    .client.createInstance()
    .api.signOut({
      headers: new Headers({ origin: CONFIG.origin }),
      asResponse: true,
    });
  return response.headers.getSetCookie()[0];
}

/** Starts a sign-in that fails at GitHub this way, and returns the callback that completes it. */
async function startFailingSignIn(fail: Failure) {
  vi.stubGlobal(
    'fetch',
    async (input: string | URL, init?: RequestInit) =>
      await answerAsGitHub(new URL(input), init),
  );
  const { get, post } = makeRequests(makeKeptState());
  const start = await post('/sign-in/social', START);
  const { url } = z.object({ url: z.string() }).parse(await start.json());
  const query = new URLSearchParams({
    code: authorizationCode({ id: 1, email: 'a@example.test', fail }),
    state: new URL(url).searchParams.get('state') ?? '',
  });
  const cookie = start.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  return async () =>
    await get(`/callback/github?${query.toString()}`, { cookie });
}

test('AN-7 AN-65 a started sign-in answers the GitHub URL with a state, a PKCE challenge and the two read scopes', async () => {
  const storesState = makeKeptState().slice(0, 1);
  const { post } = makeRequests(storesState);

  const response = await post('/sign-in/social', START);

  const { url } = z.object({ url: z.url() }).parse(await response.json());
  const { origin, searchParams } = new URL(url);
  // The SDK's default scopes already hold `user:email`, so the URL names it twice.
  const scopes = new Set(searchParams.get('scope')?.split(' '));
  expect(origin).toBe('https://github.com');
  expect(Object.fromEntries(searchParams)).toMatchObject({
    client_id: 'client-id',
    redirect_uri: 'http://localhost:3000/api/auth/callback/github',
    code_challenge_method: 'S256',
  });
  expect(searchParams.get('state')).toMatch(/.{32}/);
  expect(searchParams.get('code_challenge')).toMatch(/.{43}/);
  expect([...scopes].sort()).toStrictEqual(['read:user', 'user:email']);
});

test('AN-8 a refused OAuth input stores no state', async () => {
  const { asked, post } = makeRequests();

  const response = await post('/sign-in/social', {
    ...START,
    scopes: ['repo'],
  });

  expect(response.status).toBe(400);
  expect(asked()).toStrictEqual([]);
});

test('AN-66 a redirect URL that no header can carry stores no state', async () => {
  const { asked, post } = makeRequests();

  const response = await post('/sign-in/social', {
    ...START,
    callbackURL: `${CONFIG.origin}/library\r\nX: 1`,
  });

  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ code: 'INVALID_REDIRECT_URL' });
  expect(asked()).toStrictEqual([]);
});

test.each([
  { field: 'callbackURL' },
  { field: 'newUserCallbackURL' },
  { field: 'errorCallbackURL' },
])(
  'AN-9 a $field outside the trusted origin is refused and stores no state',
  async ({ field }) => {
    const { asked, post } = makeRequests();

    const response = await post('/sign-in/social', { ...START, [field]: EVIL });

    expect(response.status).toBe(403);
    expect(asked()).toStrictEqual([]);
  },
);

test.each([
  { way: 'a registration by email', path: '/sign-up/email', status: 400 },
  { way: 'an email', path: '/sign-in/email', status: 400 },
  { way: 'no identity', path: '/sign-in/anonymous', status: 404 },
  { way: 'another provider', path: '/sign-in/social', status: 404 },
])(
  'AN-6 a sign-in with $way is refused without a cookie',
  async ({ path, status }) => {
    const { asked, post } = makeRequests();

    const response = await post(path, {
      email: 'nobody@example.test',
      password: 'a-password-value-1234',
      name: 'n',
      provider: 'google',
    });

    expect(response.status).toBe(status);
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    expect(asked()).toStrictEqual([]);
  },
);

test.each([
  { state: 'no', query: 'code=x' },
  { state: 'an unknown', query: 'code=x&state=unknown' },
])(
  'AN-13 a callback with $state state redirects with an error and no cookie',
  async ({ query }) => {
    const { get } = makeRequests(
      makeUnknownState('unknown').map((expected) => ({
        ...expected,
        optional: true,
      })),
    );

    const response = await get(`/callback/github?${query}`);

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toMatch(/[?&]error=/);
    expect(response.headers.getSetCookie()).toStrictEqual([]);
  },
);

test('AN-13 AN-44 AN-80 an error of GitHub redirects with a code, without its text, a session or output', async () => {
  const complete = await startFailingSignIn('user-500');

  const { result, output } = await captureOutput(complete);

  const cookies = result.headers.getSetCookie().join('\n');
  const answer = `${result.headers.get('location') ?? ''} ${await result.text()}`;
  expect(result.status).toBe(302);
  expect(answer).toMatch(/[?&]error=/);
  expect(answer).not.toContain(SENTINEL);
  expect(cookies).not.toMatch(/session_token=./);
  expect(output).toBe('');
});

test('AN-16 AN-44 a GitHub profile that cannot be read rejects, without output', async () => {
  const complete = await startFailingSignIn('user-invalid');

  const { result, output } = await captureOutput(
    async () => await Promise.allSettled([complete()]),
  );

  expect(result).toMatchObject([
    { status: 'rejected', reason: { name: 'TypeError' } },
  ]);
  expect(output).toBe('');
});

test('AN-16 AN-44 a store that fails at the start of a sign-in rejects, without output', async () => {
  const lost = new Error(SENTINEL);
  const { post } = makeRequests([
    { statement: 'insert into "verification"', answer: lost },
  ]);

  const { result, output } = await captureOutput(
    async () => await Promise.allSettled([post('/sign-in/social', START)]),
  );

  expect(result).toMatchObject([
    { status: 'rejected', reason: { cause: lost } },
  ]);
  expect(output).toBe('');
});

test.each([
  { origin: 'an untrusted origin', headers: { origin: EVIL } },
  { origin: 'the origin null', headers: { origin: 'null' } },
  { origin: 'no origin', headers: {} },
])(
  'AN-30 a sign-out with a cookie from $origin is refused before the store is asked',
  async ({ headers }) => {
    const { asked, post } = makeRequests();

    const response = await post(
      '/sign-out',
      {},
      { cookie: makeSessionCookie(), ...headers },
    );

    expect(response.status).toBe(403);
    expect(response.headers.getSetCookie()).toStrictEqual([]);
    expect(asked()).toStrictEqual([]);
  },
);

test('AN-26 a sign-out has its session ended first, with the headers of the request', async () => {
  const { client, asked } = setup();

  await client
    .createInstance()
    .api.signOut({ headers: new Headers({ origin: CONFIG.origin }) });

  expect(asked).toStrictEqual([['revoke', CONFIG.origin]]);
});

test('AN-42 AN-81 over HTTP the session cookie is HttpOnly and SameSite=Lax, and not Secure', async () => {
  const cookie = await readSessionCookie({});

  expect(cookie).toMatch(/^better-auth\.session_token=;/);
  expect(cookie).toMatch(/; HttpOnly/);
  expect(cookie).toMatch(/; SameSite=Lax/);
  expect(cookie).not.toMatch(/Secure/);
});

test('AN-81 over HTTPS the session cookie is Secure', async () => {
  const cookie = await readSessionCookie({ origin: 'https://example.com' });

  expect(cookie).toMatch(/^__Secure-better-auth\.session_token=;/);
  expect(cookie).toMatch(/; Secure/);
});

test('AN-82 the name of the session cookie begins with the configured prefix', async () => {
  const cookie = await readSessionCookie({ cookiePrefix: 'slot-2' });

  expect(cookie).toMatch(/^slot-2\.session_token=;/);
});

test('AN-23 AN-111 the instance carries both tag keys of the configured secret', () => {
  const { client } = setup();

  const { ownerTagKey, accountTagKey } = client.createInstance();

  expect(ownerTagKey).toStrictEqual(deriveOwnerTagKey(CONFIG.secret));
  expect(accountTagKey).toStrictEqual(deriveAccountTagKey(CONFIG.secret));
});

test('AN-6 AN-12 GitHub is the only way in, and no email links two identities', () => {
  const options = setup().client.options();

  expect(options.socialProviders).toStrictEqual({
    github: {
      clientId: 'client-id',
      clientSecret: 'client-secret',
      scope: ['user:email'],
    },
  });
  expect(options).not.toHaveProperty('emailAndPassword');
  expect(options).not.toHaveProperty('plugins');
  expect(options.account).toStrictEqual({ accountLinking: { enabled: false } });
});

test.each([{ write: 'create' }, { write: 'update' }] as const)(
  'AN-50 the $write of an account stores no GitHub token',
  async ({ write }) => {
    const hook = setup().client.options().databaseHooks?.account?.[write];

    const stored = await hook?.before?.({ ...ACCOUNT, ...TOKENS }, null);

    expect(stored).toStrictEqual({ data: { ...ACCOUNT, ...NO_TOKENS } });
  },
);

test('AN-51 AN-52 a new session has what expired removed', async () => {
  const { client, asked } = setup();
  const hook = client.options().databaseHooks?.session?.create;

  await hook?.after?.(
    {
      id: 'session-1',
      token: 'token',
      userId: 'user-1',
      expiresAt: MOMENT,
      createdAt: MOMENT,
      updatedAt: MOMENT,
    },
    null,
  );

  expect(asked).toStrictEqual([['remove']]);
});

test('AN-21 AN-47 a session lasts seven days, is never extended and never read from a cache', () => {
  const options = setup().client.options();

  expect(options.session).toStrictEqual({
    expiresIn: 604_800,
    disableSessionRefresh: true,
    cookieCache: { enabled: false },
  });
});

test('AN-90 the limiter of the SDK, which is on by itself in production, is off', () => {
  const options = setup().client.options();

  expect(options.rateLimit).toStrictEqual({ enabled: false });
});

test('AN-91 the client address is read from the header the host sets', () => {
  const options = setup().client.options();

  expect(options.advanced?.ipAddress).toStrictEqual({
    ipAddressHeaders: ['x-offscreen-client-ip'],
  });
});

test('AN-16 AN-44 AN-45 the instance prints nothing, sends no telemetry and hands failures to its host', () => {
  const options = setup().client.options();

  expect(options).toMatchObject({
    logger: { disabled: true },
    telemetry: { enabled: false },
    onAPIError: { throw: true },
  });
});
