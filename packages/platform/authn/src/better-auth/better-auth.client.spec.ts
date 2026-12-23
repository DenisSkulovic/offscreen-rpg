import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import { config, refusal, unread } from '../../test/fixtures/instance.js';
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
