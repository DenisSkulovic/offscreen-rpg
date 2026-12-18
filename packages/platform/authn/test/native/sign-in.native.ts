// Sign-in through the instance's own handler, over real PostgreSQL and a GitHub stand-in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSession } from '../../src/index.js';
import {
  Jar,
  SENTINEL,
  SESSION_COOKIE,
  captureOutput,
  client,
  count,
  instance,
  providerCalls,
  sessionCookieSet,
  sessions,
  sql,
  tokenOf,
  useNativeStore,
  users,
  type Client,
  type Instance,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

const accounts = (githubId: number) =>
  count(
    `SELECT count(*)::int n FROM account WHERE provider_id = 'github' AND account_id = '${String(githubId)}'`,
  );
const userIdOf = async (jar: Jar) => {
  const read = await resolveSession(
    auth,
    new Headers({ cookie: jar.header() }),
  );
  return read.status === 'authenticated' ? read.actor.userId : read.status;
};
const verificationRows = () =>
  count('SELECT count(*)::int n FROM verification');

/** A callback that ended without a session: an error redirect and no session cookie. */
function assertErrorRedirect(response: Response) {
  assert.equal(response.status, 302);
  assert.match(response.headers.get('location') ?? '', /[?&]error=/);
  assert.ok(!sessionCookieSet(response));
}

test('AN-6 email, password, another provider and anonymous sign-in create no session', async () => {
  const before = await count('SELECT count(*)::int n FROM session');
  const attempts = [
    github.post('/sign-up/email', {
      email: 'nobody@example.test',
      password: 'a-password-value-1234',
      name: 'n',
    }),
    github.post('/sign-in/email', {
      email: 'nobody@example.test',
      password: 'a-password-value-1234',
    }),
    github.post('/sign-in/anonymous', {}),
    github.post('/sign-in/social', {
      provider: 'google',
      callbackURL: '/library',
    }),
  ];
  for (const response of await Promise.all(attempts)) {
    assert.ok(response.status >= 400, String(response.status));
    assert.ok(!sessionCookieSet(response));
  }
  assert.equal(await count('SELECT count(*)::int n FROM session'), before);
  assert.equal(await users('nobody@example.test'), 0);
});

test('AN-7 the start answers the GitHub authorization URL with state, PKCE and exactly the read scopes', async () => {
  const response = await github.startSignIn(new Jar());
  assert.equal(response.status, 200);
  const { url } = (await response.json()) as { url: string };
  const authorization = new URL(url);
  assert.equal(authorization.origin, 'https://github.com');
  assert.ok(authorization.searchParams.get('state'));
  assert.ok(authorization.searchParams.get('code_challenge'));
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  assert.deepEqual(
    new Set(authorization.searchParams.get('scope')?.split(' ')),
    new Set(['read:user', 'user:email']),
  );
});

test('AN-8 caller OAuth parameters are refused with a typed 400 before any state or GitHub call', async () => {
  const before = await verificationRows();
  const calls = providerCalls.length;
  for (const extra of [
    { scopes: ['repo'] },
    { additionalParams: { prompt: 'none' } },
    { loginHint: 'x' },
    { idToken: { token: 'x' } },
    { additionalData: { x: 1 } },
  ]) {
    const response = await github.startSignIn(new Jar(), extra);
    assert.equal(response.status, 400, JSON.stringify(extra));
    assert.equal(
      ((await response.json()) as { code: string }).code,
      'SIGN_IN_PARAMETER_REFUSED',
    );
  }
  assert.equal(await verificationRows(), before);
  assert.equal(providerCalls.length, calls);
});

test('AN-9 a redirect URL outside the trusted origin is 403, one unfit for a Location header is 400', async () => {
  const before = await verificationRows();
  for (const field of [
    'callbackURL',
    'newUserCallbackURL',
    'errorCallbackURL',
  ]) {
    const foreign = await github.startSignIn(new Jar(), {
      [field]: 'https://evil.example/',
    });
    assert.equal(foreign.status, 403, field);
    const unsafe = await github.startSignIn(new Jar(), {
      [field]: '/library x',
    });
    assert.equal(unsafe.status, 400, field);
    assert.equal(
      ((await unsafe.json()) as { code: string }).code,
      'INVALID_REDIRECT_URL',
    );
  }
  assert.equal(await verificationRows(), before);
});

test('AN-10 AN-42 AN-43 a first sign-in provisions one user and association, then a session in an HttpOnly cookie', async () => {
  const { jar, response, setCookies } = await github.signIn({
    id: 101,
    email: 'a101@example.test',
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/library');
  const cookie = setCookies.find((line) =>
    line.startsWith(`${SESSION_COOKIE}=`),
  );
  assert.ok(cookie);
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

test('AN-42 on an HTTPS origin the session cookie is Secure and carries the configured prefix', async () => {
  const origin = 'https://offscreen.example';
  const secure = client(instance({ origin, cookiePrefix: 'offscreen-dev-1' }), {
    origin,
  });
  const { setCookies } = await secure.signIn({
    id: 114,
    email: 'a114@example.test',
  });
  const cookie = setCookies.find((line) => line.includes('session_token='));
  assert.ok(cookie);
  assert.match(cookie, /^__Secure-offscreen-dev-1\.session_token=/);
  assert.match(cookie, /;\s*Secure/i);
  assert.match(cookie, /HttpOnly/i);
});

test('AN-11 AN-23 AN-37 a later sign-in reaches the same user under a new session and tag; the first session stays valid', async () => {
  const first = await github.signIn({ id: 102, email: 'a102@example.test' });
  // The GitHub email changed since; the local user id depends on neither email nor name.
  const second = await github.signIn({
    id: 102,
    email: 'renamed102@example.test',
  });
  const id = await userIdOf(first.jar);
  assert.equal(await userIdOf(second.jar), id);
  assert.notEqual(id, 'a102@example.test');
  assert.notEqual(tokenOf(first.jar), tokenOf(second.jar));
  const read = (jar: Jar, on: Instance = auth) =>
    resolveSession(on, new Headers({ cookie: jar.header() }));
  const tagOf = async (jar: Jar, on?: Instance) => {
    const result = await read(jar, on);
    assert.ok(result.status === 'authenticated');
    return result.user.ownerTag;
  };
  const tag = await tagOf(first.jar);
  assert.equal(await tagOf(first.jar), tag);
  assert.equal(await tagOf(first.jar, instance()), tag);
  assert.notEqual(await tagOf(second.jar), tag);
  assert.equal(await accounts(102), 1);
});

test('AN-12 an email already held by another user links nothing and gives no session', async () => {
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

test('AN-13 AN-44 a GitHub refusal or failure, or a missing, unknown or used state, redirects with an error and no session', async () => {
  for (const fail of ['token-error', 'user-500'] as const) {
    const { result, output } = await captureOutput(() =>
      github.signIn({ id: 111, email: 'a111@example.test', fail }),
    );
    assertErrorRedirect(result.response);
    assert.ok(
      !(result.response.headers.get('location') ?? '').includes(SENTINEL),
    );
    assert.ok(!(await result.response.text()).includes(SENTINEL), fail);
    assert.ok(!output.includes(SENTINEL), fail);
  }
  assert.equal(await users('a111@example.test'), 0);

  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id: 115, email: 'a115@example.test' },
    jar,
  );
  const code = new URL(callbackPath, 'http://x').searchParams.get('code');
  assertErrorRedirect(
    await github.callback(jar, `/callback/github?code=${String(code)}`),
  );
  assertErrorRedirect(
    await github.callback(
      jar,
      `/callback/github?code=${String(code)}&state=unknown-state`,
    ),
  );
  assert.equal(await users('a115@example.test'), 0);

  const used = await github.signIn({ id: 116, email: 'a116@example.test' });
  assert.equal(used.response.status, 302);
  const before = await count('SELECT count(*)::int n FROM session');
  assertErrorRedirect(await github.callback(used.jar, used.callbackPath));
  assert.equal(await count('SELECT count(*)::int n FROM session'), before);
});

test('AN-14 a failure while provisioning leaves no user, no association and no session', async () => {
  await sql(`CREATE OR REPLACE FUNCTION fail_account() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'injected-account-failure'; END $$`);
  await sql(
    'CREATE TRIGGER fail_account BEFORE INSERT ON account FOR EACH ROW EXECUTE FUNCTION fail_account()',
  );
  try {
    const outcome = await github
      .signIn({ id: 9001, email: 'a9001@example.test' })
      .then(
        (value) => value.response,
        () => 'rejected' as const,
      );
    if (outcome !== 'rejected') {
      assertErrorRedirect(outcome);
    }
  } finally {
    await sql('DROP TRIGGER fail_account ON account');
  }
  assert.equal(await users('a9001@example.test'), 0);
  assert.equal(await accounts(9001), 0);
});

test('AN-15 AN-16 AN-44 a session failure after provisioning rejects without a session; a later sign-in reaches the user', async () => {
  await sql(`CREATE OR REPLACE FUNCTION fail_session() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION '${SENTINEL}'; END $$`);
  await sql(
    'CREATE TRIGGER fail_session BEFORE INSERT ON session FOR EACH ROW EXECUTE FUNCTION fail_session()',
  );
  const jar = new Jar();
  try {
    const { callbackPath } = await github.authorize(
      { id: 110, email: 'a110@example.test' },
      jar,
    );
    const { result, output } = await captureOutput(() =>
      github.callback(jar, callbackPath).then(
        () => 'answered',
        () => 'rejected',
      ),
    );
    assert.equal(result, 'rejected');
    assert.ok(!output.includes(SENTINEL), output);
  } finally {
    await sql('DROP TRIGGER fail_session ON session');
  }
  assert.equal(await accounts(110), 1, 'the provisioned identity remains');
  const later = await github.signIn({ id: 110, email: 'a110@example.test' });
  assert.equal(later.response.status, 302);
  const [{ id } = { id: '' }] = await sql<{ id: string }>(
    `SELECT user_id id FROM account WHERE account_id = '110'`,
  );
  assert.equal(await userIdOf(later.jar), id);
  assert.equal(await users('a110@example.test'), 1);
});

test('AN-16 AN-44 an unparseable GitHub profile or a store failure at the start rejects, and nothing is printed', async () => {
  const profile = await captureOutput(() =>
    github
      .signIn({ id: 117, email: 'a117@example.test', fail: 'user-invalid' })
      .then(
        () => 'answered',
        () => 'rejected',
      ),
  );
  assert.equal(profile.result, 'rejected');
  assert.ok(!profile.output.includes(SENTINEL), profile.output);
  assert.equal(await users('a117@example.test'), 0);

  await sql(`CREATE OR REPLACE FUNCTION fail_verification() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION '${SENTINEL}'; END $$`);
  await sql(
    'CREATE TRIGGER fail_verification BEFORE INSERT ON verification FOR EACH ROW EXECUTE FUNCTION fail_verification()',
  );
  try {
    const start = await captureOutput(() =>
      github.startSignIn(new Jar()).then(
        () => 'answered',
        () => 'rejected',
      ),
    );
    assert.equal(start.result, 'rejected');
    assert.ok(!start.output.includes(SENTINEL), start.output);
  } finally {
    await sql('DROP TRIGGER fail_verification ON verification');
  }
});

test('AN-38 concurrent first sign-ins of one GitHub identity leave one user and one association', async () => {
  const flows = [];
  for (let i = 0; i < 4; i += 1) {
    const jar = new Jar();
    const { callbackPath } = await github.authorize(
      { id: 103, email: 'a103@example.test' },
      jar,
    );
    flows.push({ jar, callbackPath });
  }
  await Promise.all(
    flows.map(({ jar, callbackPath }) =>
      github.callback(jar, callbackPath).then(
        (response) => jar.take(response),
        () => [],
      ),
    ),
  );
  assert.equal(await users('a103@example.test'), 1);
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
  const jar = new Jar();
  const { callbackPath } = await github.authorize(
    { id: 109, email: 'a109@example.test', fail: 'stall' },
    jar,
  );
  const started = performance.now();
  const response = await github.callback(jar, callbackPath);
  const elapsed = performance.now() - started;
  assert.ok(elapsed >= 4_900 && elapsed < 7_500, `${String(elapsed)} ms`);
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
