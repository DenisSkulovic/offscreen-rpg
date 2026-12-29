// Sign-in through the instance's own handler, over real PostgreSQL and a GitHub stand-in.
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { Client, Instance } from './fixture.js';
import {
  Jar,
  ORIGIN,
  SESSION_COOKIE,
  client,
  count,
  holdDeadlines,
  instance,
  sessionCookieSet,
  sessions,
  sql,
  testStore,
  tokenOf,
  useNativeStore,
  users,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

async function accounts(githubId: number): Promise<number> {
  return await count(
    `SELECT count(*)::int AS n FROM account WHERE provider_id = 'github' AND account_id = '${String(githubId)}'`,
  );
}
async function userIdOf(jar: Jar): Promise<string> {
  const read = await auth.sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
  return read.kind === 'authenticated' ? read.user.id : read.kind;
}
/** A callback that ended without a session: an error redirect and no session cookie. */
function assertErrorRedirect(response: Response) {
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.ok(!sessionCookieSet(response));
}

test('AN-10 AN-42 AN-43 AN-67 a first sign-in provisions one user and association, then a session in an HttpOnly cookie', async () => {
  const { jar, response, setCookies } = await github.signIn({
    id: 101,
    email: 'a101@example.test',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/library');
  const cookie = setCookies.find((line) =>
    line.startsWith(`${SESSION_COOKIE}=`),
  );
  assert.ok(cookie !== undefined);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.doesNotMatch(cookie, /Secure/i);
  assert.equal(await users('a101@example.test'), 1);
  assert.equal(await accounts(101), 1);
  const token = tokenOf(jar);
  assert.equal(await sessions(token), 1);
  assert.ok(!(response.headers.get('location') ?? '').includes(token));
  assert.equal(await response.text(), '');
});

test('AN-11 AN-37 AN-68 a later sign-in reaches the same user, whatever the email is now, and the first session stays valid', async () => {
  const first = await github.signIn({ id: 102, email: 'a102@example.test' });
  const second = await github.signIn({
    id: 102,
    email: 'renamed102@example.test',
  });
  assert.notEqual(tokenOf(first.jar), tokenOf(second.jar));
  const id = await userIdOf(first.jar);
  assert.notEqual(id, 'unauthenticated');
  assert.equal(await userIdOf(second.jar), id);
  assert.equal(await accounts(102), 1);
});

test('AN-12 AN-100 an email already held by another user links nothing and gives no session', async () => {
  const owner = await github.signIn({ id: 201, email: 'shared@example.test' });
  const ownerId = await userIdOf(owner.jar);
  const before = await sql(`SELECT * FROM "user" WHERE id = '${ownerId}'`);
  const { jar, response } = await github.signIn({
    id: 202,
    email: 'shared@example.test',
  });
  assertErrorRedirect(response);
  assert.equal(jar.get(SESSION_COOKIE), undefined);
  assert.equal(await accounts(202), 0);
  assert.equal(await users('shared@example.test'), 1);
  assert.deepEqual(
    await sql(`SELECT * FROM "user" WHERE id = '${ownerId}'`),
    before,
  );
  assert.equal(
    await count(
      `SELECT count(*)::int n FROM account WHERE user_id = '${ownerId}'`,
    ),
    1,
  );
});

test('AN-13 a code GitHub refuses redirects with an error and leaves no user', async () => {
  const { response } = await github.signIn({
    id: 111,
    email: 'a111@example.test',
    fail: 'token-error',
  });
  assertErrorRedirect(response);
  assert.equal(await users('a111@example.test'), 0);
});

test('AN-13 a state that was used once is refused the second time, also to a browser that kept its cookies', async () => {
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id: 116, email: 'a116@example.test' },
    jar,
  );
  // The jar takes nothing from the first answer, so the second request carries the same cookies.
  const first = await github.callback(jar, callbackPath);
  assert.ok(sessionCookieSet(first));
  assertErrorRedirect(await github.callback(jar, callbackPath));
});

test('AN-13 an expired state is refused', async () => {
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id: 119, email: 'a119@example.test' },
    jar,
  );
  await sql(
    `UPDATE verification SET value = jsonb_set(value::jsonb, '{expiresAt}', '0')::text`,
  );
  assertErrorRedirect(await github.callback(jar, callbackPath));
  assert.equal(await users('a119@example.test'), 0);
});

test('AN-13 a begun sign-in whose time is over is refused while its row is still stored', async () => {
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id: 121, email: 'a121@example.test' },
    jar,
  );
  const state = new URL(callbackPath, ORIGIN).searchParams.get('state') ?? '';
  const stored = `SELECT count(*)::int AS n FROM verification WHERE identifier LIKE '%${state}'`;
  // Past the ten minutes that the SDK gives a sign-in, as the application's clock tells it.
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11 * 60 * 1000 });
  try {
    assert.equal(await count(stored), 1);
    assertErrorRedirect(await github.callback(jar, callbackPath));
    assert.equal(await users('a121@example.test'), 0);
  } finally {
    vi.useRealTimers();
  }
});

test('AN-99 a callback in another browser than the one of the start gives no session and no user', async () => {
  const { callbackPath } = await github.authorize(
    { id: 120, email: 'a120@example.test' },
    new Jar(),
  );
  assertErrorRedirect(await github.callback(new Jar(), callbackPath));
  assert.equal(await users('a120@example.test'), 0);
});

test('AN-38 concurrent first sign-ins of one GitHub identity leave one user and one association', async () => {
  // Each under another email, so that only the identity itself can refuse the second user.
  const flows = [];
  for (let i = 0; i < 4; i += 1) {
    const jar = new Jar();
    const { callbackPath } = await github.authorize(
      { id: 103, email: `a103-${String(i)}@example.test` },
      jar,
    );
    flows.push({ jar, callbackPath });
  }
  // Every callback has looked for the person and found nobody before any of them is stored.
  const store = testStore();
  await store.admin.query('BEGIN');
  await store.admin.query('LOCK TABLE "user" IN SHARE MODE');
  const callbacks = Promise.all(
    flows.map(({ jar, callbackPath }) =>
      github.callback(jar, callbackPath).then(
        (response) => jar.take(response),
        () => [],
      ),
    ),
  );
  try {
    await store.waitUntilBlocked(flows.length);
  } finally {
    await store.admin.query('COMMIT');
  }
  await callbacks;
  assert.equal(
    await count(`SELECT count(*)::int n FROM "user" WHERE email LIKE 'a103-%'`),
    1,
  );
  assert.equal(await accounts(103), 1);
  const ids = new Set<string>();
  for (const { jar } of flows) {
    const id = await userIdOf(jar);
    if (id !== 'unauthenticated') {
      ids.add(id);
    }
  }
  assert.equal(ids.size, 1);
});

test('AN-49 a GitHub call that stalls settles at its deadline with an error redirect and no session', async () => {
  const deadlines = holdDeadlines();
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    {
      id: 109,
      email: 'a109@example.test',
      fail: 'stall',
      onStalled: deadlines.pass,
    },
    jar,
  );
  const response = await github.callback(jar, callbackPath);
  assert.deepEqual(deadlines.asked, [5000]);
  assertErrorRedirect(response);
  assert.equal(await users('a109@example.test'), 0);
});

test('AN-50 the store keeps no GitHub token, at first or later sign-in', async () => {
  await github.signIn({ id: 118, email: 'a118@example.test' });
  await github.signIn({ id: 118, email: 'a118@example.test' });
  assert.deepEqual(
    await sql(
      `SELECT access_token, refresh_token, id_token FROM account WHERE account_id = '118'`,
    ),
    [{ access_token: null, refresh_token: null, id_token: null }],
  );
});

/** Addresses that do not stay on our site once resolved. */
const AWAY = [
  '/.//other.example/x',
  '/a/..//other.example',
  '/..//other.example',
  '/%2e//other.example',
  '/a/%2E%2E//other.example',
  '//other.example',
  '/\\other.example',
  '/\t/other.example',
  `${ORIGIN}//other.example`,
  `${ORIGIN}/.//other.example`,
  'https://other.example',
];
const states = 'SELECT count(*)::int n FROM verification';

test.each([
  { field: 'callbackURL' },
  { field: 'errorCallbackURL' },
  { field: 'newUserCallbackURL' },
])(
  'AN-9 a start whose $field does not stay on our site is refused and stores nothing',
  async ({ field }) => {
    const before = await count(states);
    for (const address of AWAY) {
      const response = await github.startSignIn(new Jar(), {
        [field]: address,
      });
      assert.equal(response.status, 403, address);
    }
    assert.equal(await count(states), before);
  },
);

/** A sign-in whose stored state names `address`, as a start before this rule could have. */
async function startStored(
  field: 'callbackURL' | 'errorURL' | 'newUserURL',
  address: string,
  id: number,
) {
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id, email: `a${String(id)}@example.test` },
    jar,
  );
  const state = new URL(callbackPath, ORIGIN).searchParams.get('state') ?? '';
  await sql(
    `UPDATE verification SET value = jsonb_set(value::jsonb, '{${field}}', to_jsonb('${address}'::text))::text WHERE identifier = 'auth-state:${state}'`,
  );
  return { jar, callbackPath };
}

/** Where a browser goes that follows the answer to this sign-in's callback. */
function destinationOf(response: Response): URL {
  assert.equal(response.status, 302);
  return new URL(response.headers.get('location') ?? '', ORIGIN);
}

test.each([
  { address: '/.//other.example/x', id: 130 },
  { address: '/a/..//other.example', id: 131 },
])(
  'AN-106 a failed callback over $address leads to our sign-in page',
  async ({ address, id }) => {
    const bare = await startStored('errorURL', address, id);
    const own = await startStored('errorURL', address, id);

    const answers = [
      await github.callback(new Jar(), bare.callbackPath),
      await github.callback(own.jar, `${own.callbackPath}&error=access_denied`),
    ];

    assert.deepEqual(
      answers.map((answer) => destinationOf(answer).href),
      [`${ORIGIN}/sign-in?error=signin`, `${ORIGIN}/sign-in?error=signin`],
    );
  },
);

test.each([
  { field: 'callbackURL' as const, id: 132 },
  { field: 'newUserURL' as const, id: 133 },
])(
  'AN-106 a sign-in that succeeds over a stored $field stays on our site',
  async ({ field, id }) => {
    const { jar, callbackPath } = await startStored(
      field,
      '/.//other.example/x',
      id,
    );

    const response = await github.callback(jar, callbackPath);

    assert.ok(sessionCookieSet(response));
    assert.equal(destinationOf(response).origin, ORIGIN);
  },
);

test('AN-107 a callback with a state that no start makes is answered like an unknown one', async () => {
  const response = await github.call('/callback/github?code=x&state=%00');

  assert.equal(destinationOf(response).href, `${ORIGIN}/sign-in?error=signin`);
});
