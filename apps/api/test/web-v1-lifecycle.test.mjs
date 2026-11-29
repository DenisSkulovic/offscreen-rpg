import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IdentityService } from '../dist/src/modules/auth/identity.js';
import { derivePlayerOwnerTag } from '../dist/src/modules/auth/web-owner-tag.js';
import { attachWebV1Context } from '../dist/src/modules/auth/web-v1-context.js';
import { WebV1SessionController } from '../dist/src/modules/auth/web-v1-session-controller.js';

const SECRET = 'unit-test-signing-secret-not-real';
const AUTHORITY = Object.freeze({ signingSecret: SECRET, localFixedIdentity: false });
const LEAK = 'LEAKED-native-token-https://provider.example/redirect';
const COOKIE = 'better-auth.session_token=orig';

const user = (id = 'u1') => ({ id, name: `Name ${id}`, email: `${id}@example.test` });
const tagFor = (u = 'u1', s = 's1') => derivePlayerOwnerTag(SECRET, { userId: u, sessionId: s });
const json = (body, init = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
const nativeSession = (u = 'u1', s = 's1') => ({ user: user(u), session: { id: s } });

/**
 * Fake native auth. Admission uses plain getSession (no asResponse) and always
 * returns the admitted session. Lifecycle calls (asResponse) are recorded and
 * answered by `lifecycle(call)`; their Headers are mutated after recording to
 * prove each call receives its own copy.
 */
function fakeAuth({ admit = () => nativeSession(), getSessionResponses = [], signOut } = {}) {
  const admission = [];
  const lifecycle = [];
  const seenCookies = [];
  const queue = [...getSessionResponses];
  const api = {
    async getSession(args) {
      if (!args.asResponse) {
        admission.push(args);
        return admit();
      }
      lifecycle.push({ name: 'getSession', args });
      seenCookies.push(args.headers.get('cookie'));
      args.headers.set('cookie', 'mutated-by-native');
      const next = queue.shift();
      return typeof next === 'function' ? next() : next;
    },
    async signOut(args) {
      lifecycle.push({ name: 'signOut', args });
      seenCookies.push(args.headers.get('cookie'));
      args.headers.set('cookie', 'mutated-by-native');
      return typeof signOut === 'function' ? signOut() : signOut;
    },
  };
  return { api, admission, lifecycle, seenCookies };
}

function setup(auth, { mode = 'refresh', purpose = 'player', expectedTag, noContext } = {}) {
  const headers = { cookie: COOKIE };
  const written = [];
  const context = noContext
    ? undefined
    : attachWebV1Context(headers, {
        purpose,
        mode,
        ...(expectedTag ? { expectedTag } : {}),
        setOwnerHeader: (v) => written.push(v),
      });
  const identity = new IdentityService(auth, undefined, AUTHORITY);
  const controller = new WebV1SessionController(auth, identity);
  const appended = [];
  const request = { headers };
  const res = { append: (k, v) => appended.push([k, v]) };
  return { controller, request, res, appended, context, headers, written };
}

async function fail(promise) {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  assert.fail('expected rejection');
}
const statusOf = (e) => e.getStatus();
function assertNoLeak(e, appended) {
  const text = `${e.message}${JSON.stringify(e.getResponse())}${JSON.stringify(appended)}`;
  assert.ok(!text.includes('LEAKED'), 'native data leaked');
  assert.ok(!/token|provider\.example/i.test(text.replace(/Session service unavailable/, '')));
}

const COOKIES = [
  'a=1; Path=/; Expires=Wed, 21 Oct 2026 07:28:00 GMT; HttpOnly',
  'b=2; Path=/; Expires=Thu, 22 Oct 2026 07:28:00 GMT; Secure',
  'c=; Path=/; Max-Age=0',
];
function withCookies(body, cookies = COOKIES, init = {}) {
  const r = json(body, init);
  for (const c of cookies) r.headers.append('set-cookie', c);
  return r;
}

// ---------- refusal before any native call ----------

test('no v1 context / non-player purpose / wrong mode -> 404, zero native calls', async () => {
  for (const [method, opts] of [
    ['refresh', { noContext: true }],
    ['signOut', { noContext: true }],
    ['refresh', { purpose: 'staff' }],
    ['signOut', { purpose: 'staff', mode: 'sign-out' }],
    ['refresh', { mode: 'sign-out' }],
    ['signOut', { mode: 'refresh' }],
    ['refresh', { mode: 'ordinary' }],
  ]) {
    const auth = fakeAuth();
    const s = setup(auth, opts);
    const e = await fail(s.controller[method](s.request, s.res));
    assert.equal(statusOf(e), 404, `${method} ${JSON.stringify(opts)}`);
    assert.equal(auth.admission.length, 0);
    assert.equal(auth.lifecycle.length, 0);
    assert.deepEqual(s.appended, []);
    assert.deepEqual(s.written, []);
  }
});

test('stale tag mismatch -> 409, zero native lifecycle call, no cookies, no replacement tag', async () => {
  for (const [method, mode] of [
    ['refresh', 'refresh'],
    ['signOut', 'sign-out'],
  ]) {
    const auth = fakeAuth({ getSessionResponses: [json(nativeSession())], signOut: json({ success: true }) });
    const s = setup(auth, { mode, expectedTag: tagFor('u1', 'sOLD') });
    const e = await fail(s.controller[method](s.request, s.res));
    assert.equal(statusOf(e), 409);
    assert.deepEqual(e.getResponse(), { code: 'web_owner_changed' });
    assert.equal(auth.lifecycle.length, 0);
    assert.deepEqual(s.appended, []);
    assert.deepEqual(s.written, []);
    assert.equal(s.context.admittedTag(), undefined);
  }
});

// ---------- refresh ----------

test('refresh 200 same session/user -> safe DTO, cookies forwarded individually, tag admitted', async () => {
  const body = { ...nativeSession(), session: { id: 's1', token: LEAK }, user: { ...user(), image: LEAK } };
  const auth = fakeAuth({ getSessionResponses: [withCookies(body)] });
  const s = setup(auth, { expectedTag: tagFor('u1', 's1') });
  const out = await s.controller.refresh(s.request, s.res);
  assert.deepEqual(out, user());
  assert.deepEqual(s.appended, COOKIES.map((c) => ['Set-Cookie', c]));
  assert.equal(s.context.admittedTag(), tagFor('u1', 's1'));
  assert.equal(auth.lifecycle.length, 1);
  const call = auth.lifecycle[0].args;
  assert.equal(call.asResponse, true);
  assert.equal(call.query.disableCookieCache, true);
  assert.equal(s.headers.cookie, COOKIE);
  assert.equal(auth.seenCookies[0], COOKIE);
});

test('refresh with different native session or user -> 401, no cookies', async () => {
  for (const body of [nativeSession('u1', 'sOTHER'), nativeSession('u2', 's1')]) {
    const auth = fakeAuth({ getSessionResponses: [withCookies(body)] });
    const s = setup(auth);
    const e = await fail(s.controller.refresh(s.request, s.res));
    assert.equal(statusOf(e), 401);
    assert.deepEqual(s.appended, []);
    assert.equal(auth.lifecycle.length, 1);
  }
});

test('refresh null body -> 401; malformed -> 503; neither forwards cookies', async () => {
  const auth = fakeAuth({ getSessionResponses: [withCookies(null)] });
  let s = setup(auth);
  assert.equal(statusOf(await fail(s.controller.refresh(s.request, s.res))), 401);
  assert.deepEqual(s.appended, []);

  const malformed = [
    new Response('{broken', { status: 200, headers: { 'set-cookie': COOKIES[0] } }),
    withCookies({}),
    withCookies({ user: user() }),
    withCookies({ session: { id: 's1' } }),
    withCookies({ session: { id: 's1' }, user: { id: 'u1', name: 'x' } }),
    withCookies({ session: { id: '' }, user: user() }),
  ];
  for (const r of malformed) {
    const a = fakeAuth({ getSessionResponses: [r] });
    s = setup(a);
    assert.equal(statusOf(await fail(s.controller.refresh(s.request, s.res))), 503);
    assert.deepEqual(s.appended, []);
  }
});

test('refresh native non-success cannot become 2xx and leaks nothing', async () => {
  const leaky = (status) =>
    withCookies({ message: LEAK, token: LEAK, url: LEAK }, COOKIES, {
      status,
      headers: { location: LEAK, 'content-type': 'application/json' },
    });
  const cases = [
    [() => leaky(401), 401],
    [() => leaky(403), 403],
    [() => leaky(429), 429],
    [() => leaky(500), 503],
    [() => leaky(302), 503],
    [() => new Response(null, { status: 204, headers: { 'set-cookie': COOKIES[0] } }), 503],
    [() => {
      throw new Error(LEAK);
    }, 503],
    [() => ({ session: nativeSession(), token: LEAK }), 503],
    [() => undefined, 503],
  ];
  for (const [make, expected] of cases) {
    const auth = fakeAuth({ getSessionResponses: [make] });
    const s = setup(auth);
    const e = await fail(s.controller.refresh(s.request, s.res));
    assert.equal(statusOf(e), expected);
    assert.ok(statusOf(e) >= 400);
    assertNoLeak(e, s.appended);
    assert.deepEqual(s.appended, []);
    assert.deepEqual(s.written, [], 'no transition tag written');
    assert.equal(auth.lifecycle.length, 1, 'no retry');
  }
});

// ---------- sign-out ----------

const NULL_AFTER = () => json(null);

test('sign-out success + observational null -> 204, individual cookies, original headers, ordered calls', async () => {
  const auth = fakeAuth({
    signOut: withCookies({ success: true }),
    getSessionResponses: [NULL_AFTER],
  });
  const s = setup(auth, { mode: 'sign-out', expectedTag: tagFor('u1', 's1') });
  const out = await s.controller.signOut(s.request, s.res);
  assert.equal(out, undefined);
  assert.deepEqual(s.appended, COOKIES.map((c) => ['Set-Cookie', c]));
  assert.deepEqual(auth.lifecycle.map((c) => c.name), ['signOut', 'getSession']);
  assert.deepEqual(auth.lifecycle[0].args.body, { disableRedirect: true });
  assert.equal(auth.lifecycle[0].args.asResponse, true);
  const post = auth.lifecycle[1].args;
  assert.equal(post.asResponse, true);
  assert.equal(post.query.disableRefresh, true);
  assert.equal(post.query.disableCookieCache, true);
  // Original credential on both calls; each call got its own Headers copy.
  assert.deepEqual(auth.seenCookies, [COOKIE, COOKIE]);
  assert.notEqual(auth.lifecycle[0].args.headers, auth.lifecycle[1].args.headers);
  assert.equal(s.headers.cookie, COOKIE);
  assert.equal(s.context.admittedTag(), tagFor('u1', 's1'));
});

test('sign-out requires 200, success===true and no Location before any observational read', async () => {
  const bad = [
    withCookies({ success: false }),
    withCookies({ success: 'true' }),
    withCookies({}),
    withCookies(null),
    new Response('{broken', { status: 200, headers: { 'set-cookie': COOKIES[0] } }),
    withCookies({ success: true }, COOKIES, { headers: { location: LEAK, 'content-type': 'application/json' } }),
    withCookies({ success: true }, COOKIES, { status: 302, headers: { location: LEAK } }),
    new Response(null, { status: 204, headers: { 'set-cookie': COOKIES[0] } }),
    withCookies({ success: true }, COOKIES, { status: 500 }),
  ];
  for (const r of bad) {
    const auth = fakeAuth({ signOut: r, getSessionResponses: [NULL_AFTER] });
    const s = setup(auth, { mode: 'sign-out' });
    const e = await fail(s.controller.signOut(s.request, s.res));
    assert.equal(statusOf(e), 503);
    assertNoLeak(e, s.appended);
    assert.deepEqual(s.appended, []);
    assert.deepEqual(auth.lifecycle.map((c) => c.name), ['signOut'], 'no post read, no retry');
    assert.deepEqual(s.written, []);
  }
});

test('sign-out native 401/403/429/throw/non-Response preserve safe status or 503; no leak, no cookies', async () => {
  const leaky = (status) =>
    withCookies({ message: LEAK }, COOKIES, { status, headers: { location: LEAK } });
  const cases = [
    [() => leaky(401), 401],
    [() => leaky(403), 403],
    [() => leaky(429), 429],
    [() => leaky(500), 503],
    [() => {
      throw new Error(LEAK);
    }, 503],
    [() => ({ success: true }), 503],
  ];
  for (const [make, expected] of cases) {
    const auth = fakeAuth({ signOut: make, getSessionResponses: [NULL_AFTER] });
    const s = setup(auth, { mode: 'sign-out' });
    const e = await fail(s.controller.signOut(s.request, s.res));
    assert.equal(statusOf(e), expected);
    assertNoLeak(e, s.appended);
    assert.deepEqual(s.appended, []);
    assert.deepEqual(auth.lifecycle.map((c) => c.name), ['signOut']);
  }
});

test('sign-out success=true but original session remains / unreadable / non-200 -> 503 uncertain, no cookies, no retry', async () => {
  const post = [
    () => json(nativeSession()),
    () => withCookies(nativeSession()),
    () => new Response('{broken', { status: 200 }),
    () => json(null, { status: 401 }),
    () => json(null, { status: 500 }),
    () => new Response(null, { status: 204 }),
    () => {
      throw new Error(LEAK);
    },
    () => ({ not: 'a response' }),
    () => undefined,
  ];
  for (const make of post) {
    const auth = fakeAuth({
      signOut: withCookies({ success: true }),
      getSessionResponses: [make],
    });
    const s = setup(auth, { mode: 'sign-out', expectedTag: tagFor('u1', 's1') });
    const e = await fail(s.controller.signOut(s.request, s.res));
    assert.equal(statusOf(e), 503);
    assertNoLeak(e, s.appended);
    assert.deepEqual(s.appended, [], 'no cookies forwarded when uncertain');
    assert.deepEqual(s.written, []);
    assert.equal(auth.lifecycle.filter((c) => c.name === 'signOut').length, 1);
    assert.equal(auth.lifecycle.length, 2, 'single observational read, no retry');
    assert.deepEqual(auth.seenCookies, [COOKIE, COOKIE]);
  }
});

test('no replacement tag on any error path', async () => {
  const auth = fakeAuth({ signOut: withCookies({ success: true }), getSessionResponses: [() => json(nativeSession())] });
  const s = setup(auth, { mode: 'sign-out' });
  await fail(s.controller.signOut(s.request, s.res));
  assert.deepEqual(s.written, []);
  assert.deepEqual(s.appended.filter(([, v]) => /owner|tag/i.test(v)), []);
});
