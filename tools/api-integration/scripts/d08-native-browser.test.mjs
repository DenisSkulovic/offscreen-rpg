/* global URL */
/**
 * Offline tests for d08-native-browser.mjs. Every response, page and browser
 * here is an injected FAKE; no network, browser, cluster or database is used.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALPHA_BODY,
  BETA_BODY,
  CLIENT_CONTRAST_LABEL,
  CLIENT_REFUSED_TEXT,
  CONTENT_TYPE,
  DEFAULT_CANARY,
  classifyClientContrast,
  RAW_CASES,
  classifyAnyRefusal,
  classifyNoRenewal,
  normalizeObservation,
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
const REF_CODE = {
  400: 'web_malformed',
  401: 'unauthenticated',
  403: 'web_forbidden',
  404: 'web_not_found',
  409: 'web_owner_changed',
  428: 'web_owner_required',
};
/** Real-Response-shaped fake; refusals default to the canonical `{code}` body. */
const fakeResponse = (
  status,
  { tag, json, marked = true, text, headers = {}, setCookies = [] } = {},
) => {
  const body =
    text ??
    (json !== undefined
      ? JSON.stringify(json)
      : status >= 400 && REF_CODE[status]
        ? JSON.stringify({ code: REF_CODE[status] })
        : '');
  const h = {
    'x-offscreen-web-protocol': marked ? '1' : null,
    'x-offscreen-owner': tag ?? null,
    'content-type': CONTENT_TYPE,
    ...headers,
  };
  return {
    status,
    redirected: false,
    headers: {
      get: (n) => h[n] ?? null,
      has: (n) => ['location', 'etag', 'last-modified'].includes(n) && !!h[n],
      getSetCookie: () => setCookies,
    },
    text: async () => body,
  };
};
const envelope = (o = {}) => {
  const text = o.text ?? JSON.stringify(ALPHA_BODY);
  return {
    status: 200,
    marker: '1',
    tag: TAGS.A1,
    contentType: CONTENT_TYPE,
    setCookieCount: 0,
    hasLocation: false,
    hasETag: false,
    hasLastModified: false,
    redirected: false,
    bytes: Buffer.byteLength(text),
    text,
    ...o,
  };
};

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
  retainedDocId: 'doc-1',
  docAtResponse: 'doc-1',
  docAfterSettle: 'doc-1',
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
    fakeResponse(200, {
      tag: TAGS.A1,
      json: { id: '7', name: 'n', email: 'e', code: 'x' },
    }),
  );
  assert.equal(obs.marked, true);
  assert.equal(obs.code, 'x');
  assert.ok(classifyOk(obs, TAGS.A1));
  assert.ok(!classifyOk(obs, TAGS.B1));
  assert.ok(!classifyMe(obs, '7'), 'extra key code is not the DTO');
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
        fakeResponse(200, {
          tag: 'v1.staff.x',
          json: { id: '1', name: 'n', email: 'e' },
        }),
      ),
      '1',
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
    [{ docAtResponse: null }, 'shell-not-retained'],
    [{ docAtResponse: 'doc-2' }, 'shell-not-retained'],
    [{ retainedDocId: '', docAtResponse: '' }, 'shell-not-retained'],
    [{ docAfterSettle: null }, 'shell-replaced'],
    [{ docAfterSettle: 'doc-2' }, 'shell-replaced'],
    // safe entry alone / zero mounts alone are not shell proof
    [
      { docAtResponse: null, docAfterSettle: null, safeEntry: true, mounts: [] },
      'shell-not-retained',
    ],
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

function fakeWorld({ rsc = 'good', expire, revoke, client = 'refuse' } = {}) {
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
    if (h.origin !== 'http://127.0.0.1:4321')
      return fakeResponse(403, { json: { code: 'invalid_origin' } });
    if (!key || state[key] !== 'valid') return fakeResponse(401);
    if (path === '/api/web/v1/me')
      return fakeResponse(200, {
        tag: TAGS[key],
        json: {
          id: key === 'B1' ? 'user-b' : 'user-a',
          name: 'n',
          email: 'e@x',
        },
      });
    if (h['x-offscreen-owner'] !== TAGS[key]) return fakeResponse(409);
    const mine = key === 'B1' ? 'beta' : 'alpha';
    if (path.endsWith('/compute'))
      return key === 'B1'
        ? fakeResponse(403)
        : fakeResponse(200, { tag: TAGS[key], json: { sum: 13 } });
    if (path.endsWith(`/${mine}`))
      return fakeResponse(200, {
        tag: TAGS[key],
        json: mine === 'beta' ? BETA_BODY : ALPHA_BODY,
      });
    return fakeResponse(404);
  };
  const events = [];
  const meta = (n) => ({
    id: `sid-${n}`,
    createdAt: `c${n}`,
    updatedAt: `u${n}`,
    expiresAt: `e${n}`,
  });
  const verifySessions = async () => ({
    ok: true,
    sessions: {
      A1: { state: state.A1, ...meta(1) },
      A2: { state: state.A2, ...meta(2) },
      B1: { state: state.B1, ...meta(3) },
    },
  });
  const serviceHttp = async (req) => {
    const k = Object.keys(COOKIES).find((x) => COOKIES[x] === req.cookie);
    let r;
    if (req.tag === null) r = fakeResponse(428);
    else if (!k) r = fakeResponse(401);
    else if (req.tag !== TAGS[k]) r = fakeResponse(409);
    else r = fakeResponse(200, { tag: TAGS[k], json: ALPHA_BODY });
    const o = await observeResponse(r);
    return {
      ok: true,
      result: {
        status: o.status,
        marker: o.marked ? '1' : null,
        tag: o.tag,
        contentType: o.contentType,
        setCookieCount: 0,
        hasLocation: false,
        hasETag: false,
        hasLastModified: false,
        redirected: false,
        bytes: o.bytes,
        text: o.text,
      },
    };
  };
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
      return fakeBrowser(rsc, events, client);
    },
  };
  return {
    fetch,
    verifySessions,
    expireA1,
    revokeB1,
    serviceHttp,
    chromium,
    events,
    calls,
    launches: () => launches,
  };
}

function fakeBrowser(rsc, events, client = 'refuse') {
  let cookie = '';
  let doc = 'doc-1';
  let shown = 'Alpha fixture';
  let url = 'http://127.0.0.1:4321/d08-fixture';
  const keyNow = () =>
    Object.keys(COOKIES).find((k) => COOKIES[k].endsWith(cookie));
  return {
    close: async () => {},
    newContext: async () => ({
      addCookies: async (c) => {
        cookie = c[0].value;
      },
      clearCookies: async () => {},
      cookies: async () => [{ name: 'p.session_token', value: cookie }],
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
          evaluate: async (fn) =>
            String(fn).includes('d08-alpha') ? shown : doc,
          url: () => url,
          waitForFunction: async () => {},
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
          if (a[1]?.name === 'Read alpha')
            return {
              click: async () => {
                events.push('client-contrast');
                await handler({
                  request: () => ({
                    url: () =>
                      'http://127.0.0.1:4321/api/application/v1/fixtures/alpha',
                    headers: () => ({}),
                    method: () => 'GET',
                  }),
                  fulfill: async (spec) => {
                    events.push(`deliver:${spec.status}`);
                    events.push(
                      `marker:${spec.headers['x-offscreen-web-protocol'] ?? 'absent'}`,
                    );
                    if (client === 'success') shown = 'Alpha fixture OK';
                    else if (client === 'retire') {
                      shown = 'Temporarily unavailable';
                      doc = 'doc-retired';
                      url = 'http://127.0.0.1:4321/stories';
                    } else shown = 'Temporarily unavailable';
                  },
                });
              },
            };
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
  userIds: { A: 'user-a', B: 'user-b' },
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

test('driver C5: controlled client contrast delivers four bad responses, client refuses, labelled not native', async () => {
  const w = fakeWorld();
  const r = await proveHttpAndBrowser(SCOPE, FIXTURE, w);
  assert.equal(r.ok, true, r.reason);
  for (const id of ['malformed', 'unmarked', 'html', 'not-modified'])
    assert.equal(r.cases[`client-contrast-${id}`], true, id);
  assert.deepEqual(
    w.events.filter((e) => e.startsWith('deliver:')),
    ['deliver:200', 'deliver:200', 'deliver:200', 'deliver:304'],
  );
  assert.equal(w.events.filter((e) => e === 'marker:absent').length, 1);
  assert.equal(CLIENT_CONTRAST_LABEL, 'controlled-client-contrast');
  assert.ok(
    w.events.indexOf('client-contrast') < w.events.indexOf('expire'),
    'contrast precedes expiry',
  );
});

test('driver C5 negative: client treating unmarked/HTML/304 as success, or retiring the shell, FAILS', async () => {
  for (const client of ['success', 'retire']) {
    const w = fakeWorld({ client });
    const r = await proveHttpAndBrowser(SCOPE, FIXTURE, w);
    assert.equal(r.ok, false, client);
    assert.equal(r.reason, 'client-contrast-malformed');
    assert.ok(!w.events.includes('expire'));
  }
});

test('classifyClientContrast: each missing refusal property fails', () => {
  const good = {
    label: CLIENT_CONTRAST_LABEL,
    intercepted: true,
    fulfilled: true,
    shown: CLIENT_REFUSED_TEXT,
    docBefore: 'd',
    docAfter: 'd',
    pathname: '/d08-fixture',
    ownerShellPresent: true,
    mounts: [],
    cookiesBefore: 'x',
    cookiesAfter: 'x',
  };
  assert.ok(classifyClientContrast(good));
  for (const patch of [
    { label: 'native-ingress' },
    { intercepted: false },
    { fulfilled: false },
    { shown: 'Alpha fixture' },
    { shown: 'Not available' },
    { docAfter: 'e' },
    { pathname: '/stories' },
    { ownerShellPresent: false },
    { mounts: [{}] },
    { cookiesAfter: 'y' },
    { docBefore: '', docAfter: '' },
  ])
    assert.ok(!classifyClientContrast({ ...good, ...patch }), JSON.stringify(patch));
  assert.ok(!classifyClientContrast(null));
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
    { ...FIXTURE, userIds: { A: 'other', B: 'user-b' } },
    fakeWorld(),
  );
  assert.equal(wrongViewer.reason, 'tag-A1');
});

/* ------------------------------------------------------- C5 discriminators -- */

const me = (id, o = {}) =>
  normalizeObservation(
    envelope({
      text: JSON.stringify({ id, name: 'n', email: 'e@x' }),
      ...o,
    }),
  );

test('C5 identity: text ID passes; numeric, coerced, alternate and extra keys fail', () => {
  assert.ok(classifyMe(me('user-a'), 'user-a'));
  assert.ok(!classifyMe(me('user-a'), 'user-b'));
  assert.ok(!classifyMe(me('7'), 7), 'numeric expected is not coerced');
  const num = normalizeObservation(
    envelope({ text: JSON.stringify({ id: 7, name: 'n', email: 'e' }) }),
  );
  assert.ok(!classifyMe(num, '7'), 'numeric actual ID fails');
  assert.ok(!classifyMe(num, 7));
  const viewer = normalizeObservation(
    envelope({
      text: JSON.stringify({ viewerId: 'user-a', name: 'n', email: 'e' }),
    }),
  );
  assert.ok(!classifyMe(viewer, 'user-a'), 'viewerId alternate rejected');
  assert.ok(!classifyMe(me(''), ''), 'empty id');
  assert.ok(!classifyMe(null, 'user-a'));
  assert.ok(!classifyMe(me('user-a', { setCookieCount: 1 }), 'user-a'));
  assert.ok(
    !classifyMe(
      me('user-a', { tag: TAGS.A1.replace('v1.player', 'v1.staff') }),
      'user-a',
    ),
  );
});

test('C5 canonical bodies, codes and headers', () => {
  const ok = normalizeObservation(envelope());
  assert.ok(classifyOk(ok, TAGS.A1, ALPHA_BODY));
  assert.ok(!classifyOk(ok, TAGS.A1, BETA_BODY), 'wrong fixture body');
  for (const patch of [
    { contentType: 'text/html' },
    { contentType: null },
    { setCookieCount: 1 },
    { hasLocation: true },
    { hasETag: true },
    { hasLastModified: true },
    { redirected: true },
    { marker: null },
  ]) {
    assert.ok(
      !classifyOk(normalizeObservation(envelope(patch)), TAGS.A1, ALPHA_BODY),
      JSON.stringify(patch),
    );
  }
  const refusal = (status, code, patch = {}) =>
    normalizeObservation(
      envelope({
        status,
        tag: null,
        text: JSON.stringify({ code }),
        ...patch,
      }),
    );
  assert.ok(classifyRefusal(refusal(428, 'web_owner_required'), 428));
  assert.ok(
    classifyRefusal(refusal(403, 'invalid_origin'), 403, 'invalid_origin'),
  );
  assert.ok(
    !classifyRefusal(refusal(403, 'invalid_origin'), 403),
    '403 needs explicit code',
  );
  assert.ok(
    !classifyRefusal(refusal(403, 'web_forbidden'), 403, 'invalid_origin'),
  );
  assert.ok(
    !classifyRefusal(refusal(401, 'web_owner_required'), 401),
    'code/status mismatch',
  );
  assert.ok(
    !classifyRefusal(refusal(404, 'web_not_found', { tag: TAGS.A1 }), 404),
    'tagged refusal',
  );
  assert.ok(
    !classifyRefusal(
      refusal(404, 'web_not_found', {
        text: '{"code":"web_not_found","x":1}',
        bytes: 29,
      }),
      404,
    ),
    'non-canonical body',
  );
  assert.ok(
    !classifyRefusal(refusal(404, 'web_not_found', { marker: null }), 404),
  );
  assert.ok(classifyAnyRefusal(refusal(409, 'web_owner_changed')));
  assert.ok(!classifyAnyRefusal(normalizeObservation(envelope())));
});

test('C5 envelope: missing observation, forbidden header, oversize, invalid body, malformed marker refuse', async () => {
  assert.ok(normalizeObservation(envelope()));
  assert.equal(normalizeObservation(null), null);
  for (const k of Object.keys(envelope())) {
    const e = envelope();
    delete e[k];
    assert.equal(normalizeObservation(e), null, `missing ${k}`);
  }
  assert.equal(normalizeObservation({ ...envelope(), extra: 1 }), null);
  assert.equal(
    normalizeObservation(envelope({ marker: '0' })),
    null,
    'malformed marker',
  );
  assert.equal(normalizeObservation(envelope({ marker: 1 })), null);
  assert.equal(
    normalizeObservation(envelope({ tag: 5 })),
    null,
    'malformed tag',
  );
  assert.equal(normalizeObservation(envelope({ hasETag: 'no' })), null);
  assert.equal(
    normalizeObservation(envelope({ setCookieCount: undefined })),
    null,
  );
  assert.equal(
    normalizeObservation(envelope({ text: 'not json' })),
    null,
    'invalid body',
  );
  const big = JSON.stringify({ a: 'x'.repeat(5000) });
  assert.equal(normalizeObservation(envelope({ text: big })), null, 'oversize');
  assert.equal(
    normalizeObservation(envelope({ bytes: 3 })),
    null,
    'byte mismatch',
  );
  assert.equal(await observeResponse(fakeResponse(200, { text: big })), null);
  assert.equal(
    await observeResponse(fakeResponse(200, { text: '<html>' })),
    null,
  );
  const noHeaders = fakeResponse(200, { json: {} });
  delete noHeaders.headers.getSetCookie;
  assert.equal(
    await observeResponse(noHeaders),
    null,
    'missing observation not defaulted',
  );
  assert.equal(await observeResponse({ status: 200 }), null);
  const d = normalizeObservation(envelope());
  assert.deepEqual([d.marked, d.code, d.json], [true, null, ALPHA_BODY]);
});

test('C5 no-renewal needs complete metadata for all three sessions', () => {
  const mk = (over = {}) => {
    const s = {};
    SESSIONS.forEach((k, i) => {
      s[k] = { id: `s${i}`, createdAt: 'c', updatedAt: 'u', expiresAt: 'e' };
    });
    return { sessions: { ...s, ...over } };
  };
  const SESSIONS = ['A1', 'A2', 'B1'];
  assert.ok(classifyNoRenewal(mk(), mk()));
  assert.ok(
    !classifyNoRenewal(
      mk(),
      mk({ A2: { id: 's1', createdAt: 'c', updatedAt: 'u2', expiresAt: 'e' } }),
    ),
  );
  assert.ok(
    !classifyNoRenewal(
      mk(),
      mk({ B1: { id: 's2', createdAt: 'c', updatedAt: 'u', expiresAt: 'e2' } }),
    ),
  );
  const missing = mk({
    A1: { id: 's0', createdAt: 'c', updatedAt: null, expiresAt: 'e' },
  });
  assert.ok(
    !classifyNoRenewal(missing, missing),
    'missing metadata fails even when equal',
  );
  assert.ok(
    !classifyNoRenewal(
      mk({ A2: { id: 's0', createdAt: 'c', updatedAt: 'u', expiresAt: 'e' } }),
      mk({ A2: { id: 's0', createdAt: 'c', updatedAt: 'u', expiresAt: 'e' } }),
    ),
    'duplicate IDs',
  );
  assert.ok(!classifyNoRenewal(null, mk()));
});

test('driver C5: missing service contrast, wrong direct result and raw contrast fail closed', async () => {
  const noSvc = fakeWorld();
  delete noSvc.serviceHttp;
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, noSvc)).reason,
    'service-contrast',
  );
  assert.equal(noSvc.launches(), 0, 'no C2 before contrast');
  const w = fakeWorld();
  const bad = {
    ...w,
    serviceHttp: async (req) => {
      const r = await w.serviceHttp(req);
      return req.tag === null
        ? { ok: true, result: { ...r.result, status: 401 } }
        : r;
    },
  };
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, bad)).reason,
    'direct-service-no-tag-428',
  );
  const missingField = {
    ...w,
    serviceHttp: async (req) => {
      const r = await w.serviceHttp(req);
      delete r.result.redirected;
      return r;
    },
  };
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, missingField)).reason,
    'direct-service-no-tag-428',
  );
  // Raw host contrast: refusal or canonical A1 accepted; cross-authority success rejected.
  const refuse = (obs) => ({ ok: true, observation: obs });
  const refusalObs = envelope({
    status: 400,
    tag: null,
    text: '{"code":"web_malformed"}',
    bytes: 24,
  });
  const good = fakeWorld();
  good.rawWebContrast = async (id) =>
    id === 'conditional' ? refuse(envelope()) : refuse(refusalObs);
  const okRun = await proveHttpAndBrowser(SCOPE, FIXTURE, good);
  assert.equal(okRun.ok, true, okRun.reason);
  for (const id of RAW_CASES) assert.equal(okRun.cases[`raw-${id}`], true);
  const leaky = fakeWorld();
  leaky.rawWebContrast = async (id, { cookie }) =>
    id === 'query' && cookie !== COOKIES.A1
      ? refuse(envelope())
      : refuse(id === 'conditional' ? envelope() : refusalObs);
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, leaky)).reason,
    'raw-query-no-cross-authority',
  );
  const cond = fakeWorld();
  cond.rawWebContrast = async () => refuse(refusalObs);
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, cond)).reason,
    'raw-duplicate-owner'.replace('duplicate-owner', 'conditional'),
  );
});

test('driver C5: POST foreign Origin must be marked 403 invalid_origin; renewal fails', async () => {
  const w = fakeWorld();
  const noOrigin = {
    ...w,
    fetch: async (u, i) =>
      i.method === 'POST' && i.headers.origin !== 'http://127.0.0.1:4321'
        ? fakeResponse(403, { json: { code: 'web_forbidden' } })
        : w.fetch(u, i),
  };
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, noOrigin)).reason,
    'post-foreign-origin-403',
  );
  let n = 0;
  const w2 = fakeWorld();
  const renew = {
    ...w2,
    verifySessions: async () => {
      const v = await w2.verifySessions();
      if (++n === 2) v.sessions.A2.updatedAt = 'renewed';
      return v;
    },
  };
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, renew)).reason,
    'valid-read-no-renewal',
  );
  const cookieRenew = {
    ...w2,
    fetch: async (u, i) => {
      const r = await w2.fetch(u, i);
      return i.method === 'GET' &&
        u.endsWith('/alpha') &&
        i.headers.cookie === COOKIES.A1
        ? Object.assign(r, {
            headers: { ...r.headers, getSetCookie: () => ['x=1'] },
          })
        : r;
    },
  };
  assert.equal(
    (await proveHttpAndBrowser(SCOPE, FIXTURE, cookieRenew)).reason,
    'a1-alpha-200',
  );
});
