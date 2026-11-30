/* global URL */
/**
 * Offline tests for d08-native-browser.mjs. Every response, page and browser
 * here is an injected FAKE; no network, browser, cluster or database is used.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CANARY,
  canaryFlags,
  classifyMe,
  classifyMutation,
  classifyOk,
  classifyRefusal,
  classifyRetainedRsc,
  classifySessionStates,
  classifyTagReplacement,
  cookiesFromHeader,
  createOrder,
  leaksSecret,
  observeResponse,
  observerScript,
  proveHttpAndBrowser,
  webOrigin,
} from './d08-native-browser.mjs';

const TAG = (c) => `v1.player.${c.repeat(64)}`;
const TAGS = { A1: TAG('a'), A2: TAG('c'), B1: TAG('b') };
const COOKIES = {
  A1: 'p.session_token=cookieA1secret',
  A2: 'p.session_token=cookieA2secret',
  B1: 'p.session_token=cookieB1secret',
};
const SCOPE = { owner: { ports: { game: 4321 } } };
const fakeResponse = (status, { tag, json, marked = true, text } = {}) => ({
  status,
  headers: {
    get: (n) =>
      n === 'x-offscreen-web-protocol'
        ? marked
          ? '1'
          : null
        : n === 'x-offscreen-owner'
          ? (tag ?? null)
          : null,
  },
  text: async () => text ?? (json === undefined ? '' : JSON.stringify(json)),
});

const goodRsc = () => ({
  requestObserved: true,
  responseObserved: true,
  requestMethod: 'GET',
  responseStatus: 200,
  requestFailure: null,
  finishedError: null,
  prefetch: false,
  captured: { method: 'GET', status: 200 },
  target: { positive: true, negative: true },
  retainedShellObserved: true,
  sameDocument: true,
  mounts: [],
  safeEntry: true,
  freshPositive: true,
});

test('pure origin, cookie and response classifiers', async () => {
  assert.equal(webOrigin(SCOPE), 'http://127.0.0.1:4321');
  assert.equal(webOrigin({ owner: { ports: { game: 0 } } }), null);
  assert.equal(webOrigin({}), null);
  const [c] = cookiesFromHeader('a=b=c', 'http://127.0.0.1:1');
  assert.deepEqual(
    [c.name, c.value, c.httpOnly, c.sameSite],
    ['a', 'b=c', true, 'Lax'],
  );
  const obs = await observeResponse(
    fakeResponse(200, { tag: TAGS.A1, json: { id: '7', code: 'x' } }),
  );
  assert.equal(obs.marked, true);
  assert.equal(obs.code, 'x');
  assert.ok(classifyOk(obs, TAGS.A1));
  assert.ok(!classifyOk(obs, TAGS.B1));
  assert.ok(classifyMe(obs, 7));
  assert.ok(!classifyMe(obs, 8));
  const unmarked = await observeResponse(fakeResponse(200, { marked: false }));
  assert.ok(!classifyOk(unmarked));
  assert.ok(
    classifyRefusal(await observeResponse(fakeResponse(401)), 401),
    'marked tagless 401',
  );
  assert.ok(
    !classifyRefusal(
      await observeResponse(fakeResponse(401, { marked: false })),
      401,
    ),
  );
  assert.ok(
    !classifyRefusal(
      await observeResponse(fakeResponse(409, { tag: TAGS.A1 })),
      409,
    ),
  );
  assert.ok(
    !classifyMe(
      await observeResponse(
        fakeResponse(200, { tag: 'v1.staff.x', json: { id: 1 } }),
      ),
      1,
    ),
  );
  assert.deepEqual(canaryFlags(`x ${DEFAULT_CANARY.A}`), { a: true, b: false });
  assert.ok(leaksSecret({ x: 'cookieA1secret' }, ['cookieA1secret']));
  assert.ok(!leaksSecret({ ok: true }, ['cookieA1secret']));
  assert.match(observerScript('doc-1', DEFAULT_CANARY), /"doc-1"/);
});

test('retained-shell RSC: only a fully observed retained shell may PASS', () => {
  assert.deepEqual(classifyRetainedRsc(goodRsc()), {
    pass: true,
    reason: null,
  });
  const variants = [
    [{ requestObserved: false }, 'rsc-unobserved'],
    [{ responseObserved: false }, 'rsc-unobserved'],
    [{ captured: null }, 'rsc-unobserved'],
    [{ prefetch: true }, 'rsc-prefetch'],
    [{ responseStatus: 500 }, 'rsc-status'],
    [{ requestFailure: 'x' }, 'rsc-delivery'],
    [{ finishedError: 'x' }, 'rsc-delivery'],
    [{ target: { positive: false, negative: true } }, 'rsc-no-target'],
    [{ target: { positive: true, negative: false } }, 'rsc-old-owner'],
    [{ retainedShellObserved: false }, 'shell-not-retained'],
    [{ sameDocument: false }, 'shell-replaced'],
    [{ mounts: [{ docId: 'd', owner: 'B' }] }, 'retained-mount'],
    [{ safeEntry: false }, 'no-safe-entry'],
    [{ freshPositive: false }, 'fresh-negative'],
  ];
  for (const [patch, reason] of variants) {
    const r = classifyRetainedRsc({ ...goodRsc(), ...patch });
    assert.deepEqual(r, { pass: false, reason }, reason);
  }
  assert.equal(classifyRetainedRsc(null).pass, false);
});

test('replacement tag: label equality cannot discriminate, fresh tag must', () => {
  const ok = {
    freshTagPresent: true,
    oldTagPresent: false,
    oldTag: TAGS.A1,
    freshTag: TAGS.A2,
  };
  assert.equal(classifyTagReplacement(ok).pass, true);
  assert.equal(
    classifyTagReplacement({ ...ok, freshTagPresent: false }).pass,
    false,
  );
  assert.equal(
    classifyTagReplacement({ ...ok, oldTagPresent: true }).pass,
    false,
  );
  assert.equal(
    classifyTagReplacement({ ...ok, oldTagPresent: null }).pass,
    false,
  );
  assert.equal(
    classifyTagReplacement({ ...ok, freshTag: TAGS.A1 }).pass,
    false,
  );
});

test('mutation and session-state guards plus ordering', () => {
  assert.ok(
    classifyMutation(
      { ok: true, sessionKey: 'A1', state: 'expired' },
      'A1',
      'expired',
    ),
  );
  assert.ok(
    !classifyMutation(
      { ok: true, sessionKey: 'A2', state: 'expired' },
      'A1',
      'expired',
    ),
  );
  assert.ok(!classifyMutation({ ok: false, reason: 'x' }, 'A1', 'expired'));
  assert.ok(
    !classifyMutation(
      { ok: true, sessionKey: 'A1', state: 'expired', token: 't' },
      'A1',
      'expired',
    ),
  );
  const v = {
    ok: true,
    sessions: {
      A1: { state: 'valid' },
      A2: { state: 'valid' },
      B1: { state: 'valid' },
    },
  };
  assert.ok(
    classifySessionStates(v, { A1: 'valid', A2: 'valid', B1: 'valid' }),
  );
  assert.ok(
    !classifySessionStates(v, { A1: 'expired', A2: 'valid', B1: 'valid' }),
  );
  assert.ok(
    !classifySessionStates(
      { ok: false },
      { A1: 'valid', A2: 'valid', B1: 'valid' },
    ),
  );
  const o = createOrder();
  assert.throws(() => o.enter('expire-a1'), /order/);
  const p = createOrder();
  p.enter('valid-proof');
  assert.throws(() => p.enter('valid-proof'), /order/);
  assert.throws(() => p.enter('c2-a2'), /order/);
});

/* --------------------------- full driver against FAKE fetch and FAKE browser */

function fakeWorld({ rsc = 'good', expire, revoke } = {}) {
  const state = { A1: 'valid', A2: 'valid', B1: 'valid' };
  const calls = [];
  const keyOf = (cookie) =>
    Object.keys(COOKIES).find((k) => COOKIES[k] === cookie);
  const fetch = async (url, init) => {
    const path = new URL(url).pathname;
    const h = init.headers;
    calls.push({ path, init });
    const key = keyOf(h.cookie);
    const marked = h['x-offscreen-web-protocol'] === '1';
    if (!marked) return fakeResponse(400, { marked: false });
    if (h.authorization || h.origin !== 'http://127.0.0.1:4321')
      return fakeResponse(403, { marked: false });
    if (!key || state[key] !== 'valid') return fakeResponse(401);
    if (path === '/api/web/v1/me')
      return fakeResponse(200, {
        tag: TAGS[key],
        json: { id: key === 'B1' ? 2 : 1 },
      });
    if (h['x-offscreen-owner'] !== TAGS[key]) return fakeResponse(409);
    const mine = key === 'B1' ? 'beta' : 'alpha';
    if (path.endsWith('/compute'))
      return key === 'B1'
        ? fakeResponse(403)
        : fakeResponse(200, { tag: TAGS[key], json: { sum: 13 } });
    if (path.endsWith(`/${mine}`))
      return fakeResponse(200, { tag: TAGS[key], json: { label: mine } });
    return fakeResponse(404);
  };
  const events = [];
  const verifySessions = async () => ({
    ok: true,
    sessions: {
      A1: { state: state.A1, viewerId: 1, updatedAt: 't' },
      A2: { state: state.A2, viewerId: 1 },
      B1: { state: state.B1, viewerId: 2 },
    },
  });
  const expireA1 = async () => {
    events.push('expire');
    if (expire) return expire;
    state.A1 = 'expired';
    return { ok: true, sessionKey: 'A1', state: 'expired' };
  };
  const revokeB1 = async () => {
    events.push('revoke');
    if (revoke) return revoke;
    state.B1 = 'revoked';
    return { ok: true, sessionKey: 'B1', state: 'revoked' };
  };
  let launches = 0;
  const chromium = {
    launch: async () => {
      launches += 1;
      events.push('launch');
      return fakeBrowser(rsc, events);
    },
  };
  return {
    fetch,
    verifySessions,
    expireA1,
    revokeB1,
    chromium,
    events,
    calls,
    launches: () => launches,
  };
}

function fakeBrowser(rsc, events) {
  let cookie = '';
  let doc = 'doc-1';
  const keyNow = () =>
    Object.keys(COOKIES).find((k) => COOKIES[k].endsWith(cookie));
  return {
    close: async () => {},
    newContext: async () => ({
      addCookies: async (c) => {
        cookie = c[0].value;
      },
      clearCookies: async () => {},
      exposeFunction: async () => {},
      addInitScript: async () => {},
      newPage: async () => {
        let handler = null;
        const page = {
          route: async (_m, h) => {
            handler = h;
          },
          goto: async () => {},
          content: async () =>
            `<main>${keyNow() === 'B1' ? DEFAULT_CANARY.B : DEFAULT_CANARY.A}</main>`,
          getByText: () => ({ first: () => ({ waitFor: async () => {} }) }),
          getByRole: () => ({
            click: async () => {
              events.push('click');
              if (rsc !== 'none') doc = rsc === 'replaced' ? 'doc-2' : doc;
            },
          }),
          evaluate: async () => doc,
          waitForURL: async () => {},
          waitForRequest: async () =>
            rsc === 'none'
              ? Promise.reject(new Error('timeout'))
              : { method: () => 'GET', failure: () => null },
          waitForResponse: async () => ({
            status: () => 200,
            finished: async () => null,
          }),
        };
        const original = page.getByRole;
        page.getByRole = (...a) => {
          const b = original(...a);
          return {
            click: async () => {
              if (handler && rsc !== 'none')
                await handler({
                  request: () => ({
                    url: () => 'http://127.0.0.1:4321/d08-fixture',
                    headers: () => ({ rsc: '1' }),
                    method: () => 'GET',
                  }),
                  abort: async () => {},
                  continue: async () => {},
                  fulfill: async () => {},
                  fetch: async () => ({
                    status: () => 200,
                    text: async () =>
                      `${keyNow() === 'B1' ? DEFAULT_CANARY.B : DEFAULT_CANARY.A} ${TAGS[keyNow()]}`,
                  }),
                });
              await b.click();
            },
          };
        };
        return page;
      },
    }),
  };
}

const FIXTURE = {
  sessions: {
    A1: { cookie: COOKIES.A1 },
    A2: { cookie: COOKIES.A2 },
    B1: { cookie: COOKIES.B1 },
  },
  viewerIds: { A: 1, B: 2 },
};

test('driver: unobserved RSC cannot PASS and expiry is never admitted', async () => {
  const w = fakeWorld({ rsc: 'none' });
  const r = await proveHttpAndBrowser(SCOPE, FIXTURE, w);
  assert.equal(r.ok, false);
  assert.ok(!w.events.includes('expire'));
  assert.ok(!w.events.includes('revoke'));
  assert.equal(r.cases['c2-a1-to-b1-retained-shell'], undefined);
  assert.equal(JSON.stringify(r).includes('secret'), false);
});

test('driver: both C2 replacements precede expiry; no second A2 consume; no secrets', async () => {
  const w = fakeWorld({ rsc: 'good' });
  const r = await proveHttpAndBrowser(SCOPE, FIXTURE, w);
  // FAKE world only: scripted responses and a scripted page, no real browser.
  assert.equal(r.ok, true, r.reason);
  assert.ok(Object.values(r.cases).every((v) => v === true));
  assert.equal(JSON.stringify(r).includes('secret'), false);
  const clicks = w.events.reduce(
    (n, e, i) => (e === 'click' && i < w.events.indexOf('expire') ? n + 1 : n),
    0,
  );
  assert.equal(clicks, 2, 'both C2 replacements before expiry');
  assert.ok(w.events.indexOf('expire') < w.events.indexOf('revoke'));
  assert.equal(r.cases['a2-fresh-positive'], true);
});

test('driver: expiry/revocation callbacks that fail or mismatch stop with static reason', async () => {
  for (const patch of [
    { expire: { ok: false, reason: 'static' } },
    { expire: { ok: true, sessionKey: 'A2', state: 'expired' } },
    { revoke: { ok: true, sessionKey: 'A2', state: 'revoked' } },
  ]) {
    const r = await proveHttpAndBrowser(SCOPE, FIXTURE, fakeWorld(patch));
    assert.equal(r.ok, false);
    assert.equal(typeof r.reason, 'string');
    assert.ok(!('token' in r));
  }
});

test('driver: bad scope, missing session and unverified sessions fail closed before any browser', async () => {
  const w = fakeWorld();
  assert.equal((await proveHttpAndBrowser({}, FIXTURE, w)).reason, 'origin');
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, { sessions: {} }, w)).reason,
    'fixture-session',
  );
  const bad = {
    ...w,
    verifySessions: async () => ({ ok: false, reason: 'x' }),
  };
  const r = await proveHttpAndBrowser(SCOPE, FIXTURE, bad);
  assert.equal(r.reason, 'sessions-valid-before');
  assert.equal(w.launches(), 0);
  assert.equal(w.calls.length, 0);
  const wrongViewer = await proveHttpAndBrowser(
    SCOPE,
    { ...FIXTURE, viewerIds: { A: 9, B: 2 } },
    fakeWorld(),
  );
  assert.equal(wrongViewer.reason, 'tag-A1');
});
