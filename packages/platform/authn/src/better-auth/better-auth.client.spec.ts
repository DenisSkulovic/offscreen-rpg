import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { z } from 'zod';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import { captureOutput } from '../../test/fixtures/captured-output.js';
import {
  answerAsGitHub,
  authorizationCode,
  SENTINEL,
  type Failure,
} from '../../test/fixtures/github.js';
import {
  config,
  keptState,
  noState,
  refusal,
  requests,
  signedCookie,
  unread,
} from '../../test/fixtures/instance.js';
import { deriveOwnerTagKey } from '../session/owner-tag.rules.js';
import { BetterAuthClient } from './better-auth.client.js';

/** What the hooks asked of the session service, in order. */
function recorder(removal: () => Promise<void> = () => Promise.resolve()) {
  const asked: unknown[] = [];
  return {
    asked,
    sessions: {
      revokeCurrentSession: (headers: Headers | undefined) => {
        asked.push(['revoke', headers?.get('origin')]);
        return Promise.resolve();
      },
      removeExpiredSessions: () => {
        asked.push(['remove']);
        return removal();
      },
    },
  };
}
const client = (
  changed: Partial<typeof config> & { cookiePrefix?: string } = {},
  sessions = recorder().sessions,
  db = scriptedDatabase().db,
) => new BetterAuthClient(db, { ...config, ...changed }, sessions);

/** A store that takes the one row of OAuth state a sign-in start writes. */
const takesState = () =>
  scriptedDatabase([
    {
      statement: 'insert into "verification"',
      answer: storedRows([
        {
          id: 'v1',
          identifier: 'state',
          value: '{}',
          expires_at: '2030-01-01 00:00:00',
          created_at: '2026-01-01 00:00:00',
          updated_at: '2026-01-01 00:00:00',
        },
      ]),
    },
  ]).db;

const signOutCookie = async (
  changed: Parameters<typeof client>[0],
): Promise<string> => {
  const response = await client(changed)
    .createInstance()
    .api.signOut({
      headers: new Headers({ origin: config.origin }),
      asResponse: true,
    });
  assert.equal(response.status, 200);
  const [line] = response.headers.getSetCookie();
  assert.ok(line);
  return line;
};

test('AN-7 starting a GitHub sign-in answers the authorization URL with a state, a PKCE challenge and the two read scopes', async () => {
  const { url } = await client({}, recorder().sessions, takesState())
    .createInstance()
    .api.signInSocial({
      body: { provider: 'github', callbackURL: '/library' },
      headers: new Headers({ origin: config.origin }),
    });
  assert.ok(url);
  const asked = new URL(url);
  assert.equal(asked.origin, 'https://github.com');
  assert.equal(asked.searchParams.get('client_id'), 'client-id');
  assert.equal(
    asked.searchParams.get('redirect_uri'),
    'http://localhost:3000/api/auth/callback/github',
  );
  assert.ok(asked.searchParams.get('state'));
  assert.ok(asked.searchParams.get('code_challenge'));
  assert.equal(asked.searchParams.get('code_challenge_method'), 'S256');
  // The SDK's default scopes already hold `user:email`, so the URL names it twice.
  assert.deepEqual(
    [...new Set(asked.searchParams.get('scope')?.split(' '))].sort(),
    ['read:user', 'user:email'],
  );
});

test('AN-8 a start request with caller-chosen OAuth inputs is refused with 400 before any store read', async () => {
  for (const field of [
    'scopes',
    'additionalParams',
    'loginHint',
    'idToken',
    'additionalData',
  ]) {
    const error = await refusal(
      unread().auth.api.signInSocial({
        body: { provider: 'github', [field]: 'x' },
        headers: new Headers({ origin: config.origin }),
      }),
    );
    assert.equal(error.statusCode, 400);
    assert.equal(error.body?.code, 'SIGN_IN_PARAMETER_REFUSED');
  }
});

test('AN-9 a callback URL that cannot be sent as a Location header is refused with 400 INVALID_REDIRECT_URL', async () => {
  for (const field of [
    'callbackURL',
    'newUserCallbackURL',
    'errorCallbackURL',
  ]) {
    const error = await refusal(
      unread().auth.api.signInSocial({
        body: {
          provider: 'github',
          [field]: '/ok\r\nSet-Cookie: x=1',
        },
        headers: new Headers({ origin: config.origin }),
      }),
    );
    assert.equal(error.statusCode, 400);
    assert.equal(error.body?.code, 'INVALID_REDIRECT_URL');
  }
});

test('AN-9 a redirect URL outside the trusted origin is refused with 403, in each of the three fields, and no state is stored', async () => {
  const { asked, post } = requests();
  for (const field of [
    'callbackURL',
    'newUserCallbackURL',
    'errorCallbackURL',
  ]) {
    const response = await post('/sign-in/social', {
      provider: 'github',
      [field]: 'https://evil.example/',
    });
    assert.equal(response.status, 403, field);
  }
  assert.deepEqual(asked(), []);
});

test('AN-6 a request to sign in or up with an email, anonymously or with another provider is refused without a cookie', async () => {
  const { asked, post } = requests();
  const person = {
    email: 'nobody@example.test',
    password: 'a-password-value-1234',
    name: 'n',
  };
  for (const [path, body, status] of [
    ['/sign-up/email', person, 400],
    ['/sign-in/email', person, 400],
    ['/sign-in/anonymous', {}, 404],
    ['/sign-in/social', { provider: 'google', callbackURL: '/library' }, 404],
  ] as const) {
    const response = await post(path, body);
    assert.equal(response.status, status, path);
    assert.deepEqual(response.headers.getSetCookie(), [], path);
  }
  assert.deepEqual(asked(), []);
});

test('AN-13 a callback whose state is missing or unknown redirects with an error and no cookie', async () => {
  const { get } = requests(noState('unknown'));
  for (const query of ['code=x', 'code=x&state=unknown']) {
    const response = await get(`/callback/github?${query}`);
    assert.equal(response.status, 302, query);
    assert.match(response.headers.get('location') ?? '', /[?&]error=/, query);
    assert.deepEqual(response.headers.getSetCookie(), [], query);
  }
});

/** What the callback comes to when GitHub fails this way, and what was printed meanwhile. */
function callBack(fail: Failure) {
  vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) =>
    answerAsGitHub(new URL(input), init),
  );
  return captureOutput(async () => {
    const { get, post } = requests(keptState());
    const start = await post('/sign-in/social', {
      provider: 'github',
      callbackURL: '/library',
    });
    const { url } = z.object({ url: z.string() }).parse(await start.json());
    const code = authorizationCode({ id: 1, email: 'a@example.test', fail });
    const state = new URL(url).searchParams.get('state') ?? '';
    const cookie = start.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
    return get(
      `/callback/github?code=${code}&state=${encodeURIComponent(state)}`,
      { cookie },
    ).catch((error: unknown) => ({ rejected: error }));
  });
}

test('AN-13 AN-44 a GitHub error at the profile redirects with an error code, without its text and without a session', async () => {
  const { result, output } = await callBack('user-500');
  assert.ok(result instanceof Response);
  assert.equal(result.status, 302);
  const location = result.headers.get('location') ?? '';
  assert.match(location, /[?&]error=/);
  assert.ok(!`${location}${await result.text()}`.includes(SENTINEL));
  assert.equal(output, '');
  assert.ok(
    !result.headers.getSetCookie().some((line) => /session_token=./.test(line)),
  );
});

test('AN-16 AN-44 a GitHub profile that cannot be parsed rejects, and nothing is printed', async () => {
  const { result, output } = await callBack('user-invalid');
  assert.ok('rejected' in result);
  assert.equal(output, '');
});

test('AN-16 AN-44 a store failure at the start of a sign-in rejects, and nothing is printed', async () => {
  const { post } = requests([
    { statement: 'insert into "verification"', answer: new Error(SENTINEL) },
  ]);
  const { output } = await captureOutput(() =>
    assert.rejects(
      post('/sign-in/social', {
        provider: 'github',
        callbackURL: '/library',
      }),
    ),
  );
  assert.equal(output, '');
});

test('AN-30 a sign-out with a cookie from an untrusted origin, or from none, is refused with 403 before the store is asked', async () => {
  const { asked, post } = requests();
  const cookie = signedCookie();
  for (const headers of [
    { cookie, origin: 'https://evil.example' },
    { cookie, origin: 'null' },
    { cookie },
  ]) {
    const response = await post('/sign-out', {}, headers);
    assert.equal(response.status, 403);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
  assert.deepEqual(asked(), []);
});

test('AN-26 a sign-out asks for the current session to be revoked, with the request headers', async () => {
  const { asked, sessions } = recorder();
  await client({}, sessions)
    .createInstance()
    .api.signOut({ headers: new Headers({ origin: config.origin }) });
  assert.deepEqual(asked, [['revoke', config.origin]]);
});

test('AN-42 the session cookie is HttpOnly and SameSite=Lax, Secure over HTTPS only, and carries the prefix', async () => {
  const plain = await signOutCookie({});
  assert.match(plain, /^better-auth\.session_token=;/);
  assert.match(plain, /HttpOnly/);
  assert.match(plain, /SameSite=Lax/);
  assert.doesNotMatch(plain, /Secure/);
  const secure = await signOutCookie({ origin: 'https://example.com' });
  assert.match(secure, /^__Secure-better-auth\.session_token=;/);
  assert.match(secure, /; Secure/);
  assert.match(
    await signOutCookie({ cookiePrefix: 'slot-2' }),
    /^slot-2\.session_token=;/,
  );
});

test('AN-23 AN-42 the instance carries the tag key of the configured secret', () => {
  assert.deepEqual(
    client().createInstance().ownerTagKey,
    deriveOwnerTagKey(config.secret),
  );
});

test('AN-6 AN-12 GitHub is the only way to sign in, no email links two identities and the origin is the only trusted one', () => {
  const options = client().options();
  assert.deepEqual(Object.keys(options.socialProviders), ['github']);
  assert.equal(options.socialProviders.github.clientSecret, 'client-secret');
  assert.equal('emailAndPassword' in options, false);
  assert.equal('plugins' in options, false);
  assert.equal(options.account.accountLinking.enabled, false);
  assert.deepEqual(options.trustedOrigins, ['http://localhost:3000']);
  assert.equal(options.baseURL, 'http://localhost:3000');
  assert.equal(options.basePath, '/api/auth');
  assert.equal(options.secret, config.secret);
});

test('AN-10 AN-14 the store adapter provisions in one transaction', () => {
  const adapter = client().options().database(client().options());
  assert.ok(adapter.options?.adapterConfig.transaction);
});

test('AN-50 no GitHub token is written, on the first write of an account or a later one', async () => {
  const { create, update } = client().options().databaseHooks.account;
  const written = {
    id: 'a1',
    providerId: 'github',
    accountId: '7',
    userId: 'u1',
    accessToken: 'access',
    refreshToken: 'refresh',
    idToken: 'id',
    accessTokenExpiresAt: new Date(),
    refreshTokenExpiresAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  for (const hook of [create, update]) {
    assert.deepEqual((await hook.before(written)).data, {
      ...written,
      accessToken: null,
      refreshToken: null,
      idToken: null,
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
    });
  }
});

test('AN-51 a new session removes the expired ones, and a failed removal fails nothing', async () => {
  const { asked, sessions } = recorder(() =>
    Promise.reject(new Error('the store cannot answer')),
  );
  const { after } = client({}, sessions).options().databaseHooks.session.create;
  await assert.doesNotReject(after());
  assert.deepEqual(asked, [['remove']]);
});

test('AN-21 AN-47 a session lasts seven days from issue, is never extended and is never read from a cache', () => {
  assert.deepEqual(client().options().session, {
    expiresIn: 604_800,
    disableSessionRefresh: true,
    cookieCache: { enabled: false },
  });
});

test('AN-48 requests are counted in the store per the client address the host supplies, 60 a minute', () => {
  const options = client().options();
  assert.deepEqual(options.rateLimit, {
    enabled: true,
    storage: 'database',
    window: 60,
    max: 60,
  });
  assert.deepEqual(options.advanced.ipAddress, {
    ipAddressHeaders: ['x-offscreen-client-ip'],
  });
});

test('AN-16 AN-44 AN-45 the instance prints nothing, sends no telemetry and hands unexpected failures to the host', () => {
  const options = client().options();
  assert.deepEqual(options.logger, { disabled: true });
  assert.deepEqual(options.telemetry, { enabled: false });
  assert.deepEqual(options.onAPIError, { throw: true });
});
