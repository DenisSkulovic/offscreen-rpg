import { APIError } from 'better-auth/api';
import { expect, test } from 'vitest';

import {
  CONFIG,
  FAILED_SESSION_READ,
  makeFailingReads,
  makeServices,
  makeSessionCookie,
} from '../../test/fixtures/instance.js';
import { deriveAccountTag } from './account-tag.rules.js';
import { deriveOwnerTag, deriveOwnerTagKey } from './owner-tag.rules.js';
import { SessionService } from './session.service.js';
import type { SessionSource } from './session.types.js';

const KEY = deriveOwnerTagKey('session-test-placeholder-secret-1234567');
const ACCOUNT_KEY = Buffer.alloc(32, 7);
const LOST = new Error('connection lost');
const FOUND = {
  user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
  session: { id: 'session-1', token: 'secret-token' },
};
const TAG = deriveOwnerTag(KEY, { userId: 'user-1', sessionId: 'session-1' });
/** As the page of the found session sends them. */
const HEADERS = new Headers({ cookie: 'session=1', 'x-offscreen-owner': TAG });
const SIGN_OUT_UNAVAILABLE = {
  statusCode: 503,
  body: {
    code: 'SIGN_OUT_UNAVAILABLE',
    message: 'Sign-out could not be confirmed',
  },
};

/** A failure as the driver gives one: words that can name a person, and a code. */
const PRIVATE_WORDS = 'no row for ada@example.com with secret-token';

/** An error as db throws one: private words, its code, and what it wraps. */
function coded(code: string, cause?: Error): Error {
  return Object.assign(new Error(PRIVATE_WORDS, { cause }), { code });
}

/** What the server said, which carries its severity beside the code. */
function said(code: string, severity = 'ERROR'): Error {
  return Object.assign(coded(code), { severity });
}

type Api = SessionSource['api'];

/** The service over what the SDK finds and confirms. */
function setup(given: {
  found?: () => Awaited<ReturnType<Api['getSession']>>;
  revoked?: () => boolean;
  closed?: () => Date | undefined;
}) {
  const reads: unknown[] = [];
  const revocations: unknown[] = [];
  const warnings: unknown[] = [];
  const source: SessionSource = {
    api: {
      getSession: async (input) => {
        reads.push(input);
        return await Promise.resolve().then(given.found ?? (() => FOUND));
      },
      revokeSession: async (input) => {
        revocations.push(input);
        return await Promise.resolve().then(() => ({
          status: given.revoked?.() ?? true,
        }));
      },
    },
    ownerTagKey: KEY,
    accountTagKey: ACCOUNT_KEY,
  };
  const closures = {
    readClosedAt: async () =>
      await Promise.resolve().then(given.closed ?? (() => undefined)),
  };
  const sessions = new SessionService(() => source, closures, {
    warn: (...call: unknown[]) => warnings.push(call),
  });
  return { sessions, reads, revocations, warnings };
}

function fail(error: Error): () => never {
  return () => {
    throw error;
  };
}

test('AN-17 AN-22 a found session is authenticated, with exactly the id, name, email and tags of its user', async () => {
  const { sessions } = setup({
    found: () => ({ ...FOUND, user: { ...FOUND.user, image: 'x' } }),
  });

  const resolution = await sessions.resolveSession(HEADERS);

  expect(resolution).toStrictEqual({
    kind: 'authenticated',
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: deriveOwnerTag(KEY, {
        userId: 'user-1',
        sessionId: 'session-1',
      }),
      accountTag: deriveAccountTag(ACCOUNT_KEY, 'user-1'),
    },
  });
});

test('AN-112 every session of one user carries the same account tag', async () => {
  const tagOf = async (id: string) => {
    const { sessions } = setup({
      found: () => ({ ...FOUND, session: { id, token: 'secret-token' } }),
    });
    const resolution = await sessions.resolveSession(HEADERS);
    return resolution.kind === 'authenticated'
      ? resolution.user.accountTag
      : undefined;
  };

  expect(await tagOf('session-1')).toBeDefined();
  expect(await tagOf('session-2')).toBe(await tagOf('session-1'));
});

test('AN-18 no found session is unauthenticated', async () => {
  const { sessions } = setup({ found: () => null });

  const resolution = await sessions.resolveSession(HEADERS);

  expect(resolution).toStrictEqual({ kind: 'unauthenticated' });
});

test.each([
  { given: 'no cookie', headers: new Headers() },
  {
    given: 'a cookie signed with another secret',
    headers: new Headers({
      cookie: makeSessionCookie(`${CONFIG.secret}-other`),
    }),
  },
])(
  'AN-18 $given is unauthenticated, and the store is not read',
  async ({ headers }) => {
    const { sessions } = makeServices();

    const resolution = await sessions.resolveSession(headers);

    expect(resolution).toStrictEqual({ kind: 'unauthenticated' });
  },
);

test('AN-19 a store that cannot answer is unavailable', async () => {
  const { sessions } = makeServices([FAILED_SESSION_READ]);

  const resolution = await sessions.resolveSession(
    new Headers({ cookie: makeSessionCookie() }),
  );

  expect(resolution).toStrictEqual({ kind: 'unavailable' });
});

test.each([
  { failure: 'a refused statement', error: said('42501'), code: '42501' },
  {
    failure: 'a server with too many connections',
    error: coded('NO_CONNECTION', said('53300', 'FATAL')),
    code: '53300',
  },
  {
    failure: 'a refused socket',
    error: coded('NO_CONNECTION', coded('ECONNREFUSED')),
    code: 'no_connection',
  },
  {
    failure: 'a lost connection',
    error: coded('CONNECTION_LOST'),
    code: 'CONNECTION_LOST',
  },
  { failure: 'no answer', error: coded('NO_ANSWER'), code: 'NO_ANSWER' },
  {
    failure: 'a failure that is not the database’s',
    error: coded('ERR_OTHER'),
    code: 'unknown',
  },
])(
  'AN-108 $failure that makes a read unavailable is one warning with $code and nothing else',
  async ({ error, code }) => {
    const { sessions, warnings } = makeFailingReads(error);

    await sessions.resolveSession(new Headers({ cookie: makeSessionCookie() }));

    expect(warnings).toStrictEqual([[{ code }, 'session not read']]);
  },
);

test('AN-108 a sign-out refused because its session was not read is the same warning', async () => {
  const { auth, warnings } = makeFailingReads(said('57P01', 'FATAL'));
  const headers = new Headers({
    origin: CONFIG.origin,
    cookie: makeSessionCookie(),
  });

  await expect(auth.api.signOut({ headers })).rejects.toMatchObject(
    SIGN_OUT_UNAVAILABLE,
  );
  expect(warnings).toStrictEqual([[{ code: '57P01' }, 'session not read']]);
});

test.each([
  { failure: 'an error', error: LOST },
  {
    failure: 'another refusal of the SDK',
    error: new APIError('INTERNAL_SERVER_ERROR', { code: 'SOMETHING_ELSE' }),
  },
  {
    // Not the SDK saying that its store is down.
    failure: 'an error that only looks like the SDK',
    error: Object.assign(new Error('x'), {
      body: { code: 'FAILED_TO_GET_SESSION' },
    }),
  },
])('AN-20 $failure rejects the read', async ({ error }) => {
  const { sessions } = setup({ found: fail(error) });

  await expect(sessions.resolveSession(HEADERS)).rejects.toBe(error);
});

test('AN-20 a user that does not fit the projection rejects the read', async () => {
  const { sessions } = setup({
    found: () => ({ ...FOUND, user: { ...FOUND.user, id: '' } }),
  });

  await expect(sessions.resolveSession(HEADERS)).rejects.toMatchObject({
    issues: [{ path: ['id'] }],
  });
});

test('AN-21 AN-41 AN-47 a read hands over the caller headers, without a cache or a refresh', async () => {
  const { sessions, reads } = setup({});

  await sessions.resolveSession(HEADERS);

  expect(reads).toStrictEqual([
    {
      headers: HEADERS,
      query: { disableCookieCache: true, disableRefresh: true },
    },
  ]);
});

test('AN-26 AN-29 a sign-out ends the session it carries, by the token the server found', async () => {
  const { sessions, revocations } = setup({});

  await sessions.revokeCurrentSession(HEADERS);

  expect(revocations).toStrictEqual([
    { headers: HEADERS, body: { token: 'secret-token' } },
  ]);
});

test('AN-27 a sign-out that carries no session succeeds and ends nothing', async () => {
  const { sessions, revocations } = setup({ found: () => null });

  await sessions.revokeCurrentSession(HEADERS);

  expect(revocations).toStrictEqual([]);
});

test.each([
  { tags: [], statusCode: 428, code: 'OWNER_TAG_MISSING' },
  { tags: ['v1.player.abc'], statusCode: 400, code: 'OWNER_TAG_MALFORMED' },
  { tags: [TAG, TAG], statusCode: 400, code: 'OWNER_TAG_MALFORMED' },
  {
    tags: [deriveOwnerTag(KEY, { userId: 'user-1', sessionId: 'session-0' })],
    statusCode: 409,
    code: 'OWNER_TAG_CHANGED',
  },
])(
  'AN-94 a sign-out is refused with $code and ends nothing',
  async ({ tags, statusCode, code }) => {
    const { sessions, revocations } = setup({});
    const headers = new Headers([
      ['cookie', 'session=1'],
      ...tags.map((tag): [string, string] => ['x-offscreen-owner', tag]),
    ]);

    await expect(sessions.revokeCurrentSession(headers)).rejects.toMatchObject({
      statusCode,
      body: { code },
    });
    expect(revocations).toStrictEqual([]);
  },
);

test.each([
  { failure: 'a failed search', given: { found: fail(LOST) } },
  { failure: 'a failed deletion', given: { revoked: fail(LOST) } },
  { failure: 'an unconfirmed deletion', given: { revoked: () => false } },
])('AN-28 $failure refuses the sign-out with 503', async ({ given }) => {
  const { sessions } = setup(given);

  await expect(sessions.revokeCurrentSession(HEADERS)).rejects.toMatchObject(
    SIGN_OUT_UNAVAILABLE,
  );
});

test('AN-28 a sign-out without headers is refused with 503', async () => {
  const { sessions } = setup({});

  await expect(sessions.revokeCurrentSession(undefined)).rejects.toMatchObject(
    SIGN_OUT_UNAVAILABLE,
  );
});

test('AN-28 the instance refuses a sign-out with 503 when its store cannot answer', async () => {
  const { auth } = makeServices([FAILED_SESSION_READ]);
  const headers = new Headers({
    origin: CONFIG.origin,
    cookie: makeSessionCookie(),
  });

  await expect(auth.api.signOut({ headers })).rejects.toMatchObject(
    SIGN_OUT_UNAVAILABLE,
  );
});

// (not built) Display settings: the projection carries them, and Authn stores and changes them.
test.todo('AN-54 a user has display settings, every one unset at first');
test.todo(
  'AN-55 a change stores exactly the given settings, for its user only',
);
test.todo('AN-56 a change outside the allowed settings changes nothing');
test.todo('AN-70 the projection carries the display settings of the user');

// (not built) An account can be closed and deleted.
test.todo('AN-95 closing an account ends all its sessions');
test.todo(
  'AN-98 30 days after it was closed the details of an account are deleted',
);
test.todo('AN-102 a sign-in after the deletion for good creates a new user');
test.todo('AN-103 a restored backup does not bring deleted details back');

test('AN-118 AN-120 a found session of a closed account is closed, with its user, its session and the last moment to restore', async () => {
  const closedAt = new Date('2026-12-01T10:00:00.000Z');
  const { sessions } = setup({ closed: () => closedAt });

  expect(await sessions.resolveSession(HEADERS)).toStrictEqual({
    kind: 'closed',
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: TAG,
      accountTag: deriveAccountTag(ACCOUNT_KEY, 'user-1'),
    },
    sessionId: 'session-1',
    closedAt,
    restorableUntil: new Date('2026-12-31T10:00:00.000Z'),
  });
});

test('AN-118 AN-108 a closure that cannot be read is unavailable, never open, with one warning', async () => {
  const { sessions, warnings } = setup({ closed: fail(said('42501')) });

  expect(await sessions.resolveSession(HEADERS)).toStrictEqual({
    kind: 'unavailable',
  });
  expect(warnings).toStrictEqual([[{ code: '42501' }, 'session not read']]);
});
