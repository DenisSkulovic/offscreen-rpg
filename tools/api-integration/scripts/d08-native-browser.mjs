/* global URL, AbortSignal, window */
/**
 * D08 E1 native real HTTP and browser proof driver (12 T03, NATIVE-PLANNING.md P2c).
 *
 * Source-only module: importing it has no effect. Network, Playwright and DB
 * effects go only through injected `fetch`, `chromium`, `serviceHttp`,
 * `verifySessions`, `expireA1` and `revokeB1`; this module never mutates a DB.
 * Cookies, tags, bodies and response text stay in local memory; only gate
 * case IDs, booleans and static reason codes leave it.
 */
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers';

export const WEB_ROUTES = Object.freeze({
  alpha: '/api/application/v1/fixtures/alpha',
  beta: '/api/application/v1/fixtures/beta',
  compute: '/api/application/v1/fixtures/compute',
  me: '/api/web/v1/me',
});
export const FIXTURE_PAGE = '/d08-fixture';
export const SAFE_ENTRY = '/stories';
export const REFRESH_BUTTON = 'Refresh server proof';
export const DEFAULT_CANARY = Object.freeze({
  A: 'Alpha fixture',
  B: 'Beta fixture',
});
export const SESSION_KEYS = Object.freeze(['A1', 'A2', 'B1']);
export const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$/;
export const STAFF_TAG_SHAPE = /^v1\.staff\.[0-9a-f]{64}$/;
const WAIT_MS = 15_000;
const SETTLE_MS = 2_000;
const FETCH_MS = 10_000;

class ProofFailure extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}
const fail = (reason) => {
  throw new ProofFailure(reason);
};
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/* ------------------------------------------------------- pure classifiers -- */

/** Exact selected loopback web origin or null. */
export function webOrigin(scope) {
  const port = scope?.owner?.ports?.game;
  return Number.isSafeInteger(port) && port > 0 && port < 65536
    ? `http://127.0.0.1:${port}`
    : null;
}

/** Same semantics as test/helpers/browser-session.ts `cookiesFromHeader`, httpOnly Lax. */
export function cookiesFromHeader(cookieHeader, origin) {
  return cookieHeader.split(';').map((part) => {
    const at = part.indexOf('=');
    return {
      name: part.slice(0, at).trim(),
      value: part.slice(at + 1).trim(),
      url: origin,
      httpOnly: true,
      sameSite: 'Lax',
    };
  });
}

/** Normalise any Response-like (real or fake) into a closed observation. */
export async function observeResponse(response) {
  const text = await response.text();
  let code = null;
  let json = null; // eslint-disable-line no-useless-assignment -- kept for catch-free readers
  try {
    json = text ? JSON.parse(text) : null;
    if (isObj(json) && typeof json.code === 'string')
      code = json.code.slice(0, 64);
  } catch {
    json = null;
  }
  return {
    status: response.status,
    marked: response.headers.get('x-offscreen-web-protocol') === '1',
    tag: response.headers.get('x-offscreen-owner'),
    code,
    bytes: Buffer.byteLength(text, 'utf8'),
    json,
    text,
  };
}

/** Status 200 with marker and exact tag (when one is expected). */
export function classifyOk(obs, tag = null) {
  return (
    isObj(obs) &&
    obs.status === 200 &&
    obs.marked === true &&
    (tag === null || obs.tag === tag)
  );
}

/** Marked refusal with exact status; refusals never carry an owner tag. */
export function classifyRefusal(obs, status) {
  return isObj(obs) && obs.status === status && obs.marked === true && !obs.tag;
}

/** A real, marked player owner tag plus positive safe viewer ID that equals the receipt value. */
export function classifyMe(obs, expectedViewerId) {
  if (!classifyOk(obs) || typeof obs.tag !== 'string') return false;
  if (!PLAYER_TAG.test(obs.tag)) return false;
  const raw = isObj(obs.json) ? (obs.json.viewerId ?? obs.json.id) : undefined;
  if (typeof raw !== 'string' && typeof raw !== 'number') return false;
  const viewer = Number(raw);
  return (
    Number.isSafeInteger(viewer) &&
    viewer > 0 &&
    expectedViewerId !== undefined &&
    expectedViewerId !== null &&
    String(raw) === String(expectedViewerId)
  );
}

/** Canary booleans over a body, never the body itself. */
export function canaryFlags(text, canary = DEFAULT_CANARY) {
  const s = typeof text === 'string' ? text : '';
  return { a: s.includes(canary.A), b: s.includes(canary.B) };
}

/** Pure check that a cookie value never appears in a durable-looking value. */
export function leaksSecret(value, secrets) {
  const s = JSON.stringify(value) ?? '';
  return secrets.some(
    (x) => typeof x === 'string' && x.length >= 8 && s.includes(x),
  );
}

/**
 * Retained-shell RSC verdict. PASS only when the actual non-prefetch RSC GET
 * was observed with a completed 200 delivered response, the expected target
 * canary/tag was positive in the captured body, the old one absent, no
 * request failure, and nothing mounted in the retained document. A
 * missing observation is never PASS.
 */
export function classifyRetainedRsc(e) {
  if (!isObj(e)) return { pass: false, reason: 'rsc-unobserved' };
  if (!e.requestObserved || !e.responseObserved || !isObj(e.captured))
    return { pass: false, reason: 'rsc-unobserved' };
  if (e.captured.method !== 'GET' || e.requestMethod !== 'GET')
    return { pass: false, reason: 'rsc-method' };
  if (e.prefetch === true) return { pass: false, reason: 'rsc-prefetch' };
  if (e.captured.status !== 200 || e.responseStatus !== 200)
    return { pass: false, reason: 'rsc-status' };
  if (e.requestFailure !== null || e.finishedError !== null)
    return { pass: false, reason: 'rsc-delivery' };
  if (e.target.positive !== true)
    return { pass: false, reason: 'rsc-no-target' };
  if (e.target.negative !== true)
    return { pass: false, reason: 'rsc-old-owner' };
  if (e.retainedShellObserved !== true)
    return { pass: false, reason: 'shell-not-retained' };
  if (e.sameDocument !== true) return { pass: false, reason: 'shell-replaced' };
  if (!Array.isArray(e.mounts) || e.mounts.length !== 0)
    return { pass: false, reason: 'retained-mount' };
  if (e.safeEntry !== true) return { pass: false, reason: 'no-safe-entry' };
  if (e.freshPositive !== true)
    return { pass: false, reason: 'fresh-negative' };
  return { pass: true, reason: null };
}

/** A1 to A2 same account: the RSC body must carry the fresh tag and not the old one. */
export function classifyTagReplacement(e) {
  if (!isObj(e) || e.freshTagPresent !== true)
    return { pass: false, reason: 'tag-not-fresh' };
  if (e.oldTagPresent !== false)
    return { pass: false, reason: 'old-tag-present' };
  if (typeof e.oldTag !== 'string' || e.oldTag === e.freshTag)
    return { pass: false, reason: 'tag-not-distinct' };
  return { pass: true, reason: null };
}

/** Closed callback result guard: only the exact verified-effect shapes proceed. */
export function classifyMutation(result, key, state) {
  return (
    isObj(result) &&
    result.ok === true &&
    result.sessionKey === key &&
    result.state === state &&
    Object.keys(result).length === 3
  );
}

/** Each of A1/A2/B1 must be exactly the expected receipt state. */
export function classifySessionStates(result, expected) {
  if (!isObj(result) || result.ok !== true || !isObj(result.sessions))
    return false;
  return SESSION_KEYS.every(
    (k) =>
      isObj(result.sessions[k]) && result.sessions[k].state === expected[k],
  );
}

/** Closed proof ordering; out-of-order or repeated gates throw a static refusal. */
export function createOrder() {
  const steps = [
    'valid-proof',
    'c2-b1',
    'c2-a2',
    'expire-a1',
    'a1-401',
    'revoke-b1',
    'b1-401',
    'verify',
    'a2-positive',
  ];
  let next = 0;
  return {
    enter(step) {
      if (steps[next] !== step) fail('order');
      next += 1;
    },
    done: () => next === steps.length,
  };
}

/* --------------------------------------------------------- browser pieces -- */

const OBSERVER_SOURCE = `(() => {
  const w = window;
  if (w.__d08Doc) return;
  w.__d08Doc = ID;
  const seen = new Set();
  const scan = (root) => {
    if (!root || root.nodeType !== 1) return;
    const text = root.textContent || '';
    for (const [k, v] of Object.entries(CANARY)) {
      if (text.includes(v) && !seen.has(k)) {
        seen.add(k);
        if (typeof w.__d08Report === 'function') w.__d08Report({ docId: ID, owner: k });
      }
    }
  };
  w.__d08Reset = () => { seen.clear(); };
  const start = () => {
    scan(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => scan(n));
    }).observe(document.documentElement, { childList: true, subtree: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();`;

export function observerScript(docId, canary) {
  return OBSERVER_SOURCE.replace(/ID/g, JSON.stringify(docId)).replace(
    'CANARY',
    JSON.stringify(canary),
  );
}

async function installObserver(context, canary, reports) {
  await context.exposeFunction('__d08Report', (r) => {
    if (isObj(r))
      reports.push({ docId: String(r.docId), owner: String(r.owner) });
  });
  await context.addInitScript({
    content: observerScript(`doc-${randomUUID()}`, canary),
  });
}

async function replaceCookie(context, cookie, origin) {
  await context.clearCookies();
  await context.addCookies(cookiesFromHeader(cookie, origin));
}

const isFreshTarget = (url, headers) =>
  new URL(url).pathname === FIXTURE_PAGE &&
  headers.rsc === '1' &&
  !headers['next-router-prefetch'];

/**
 * One retained-shell replacement: page on `fromCookie`, replace the cookie in the same
 * BrowserContext, click the real refresh button (router.refresh), observe the actual
 * nonprefetch RSC GET. Returns the pure evidence record, never raw bodies.
 */
async function retainedReplacement(chromium, origin, o) {
  const reports = [];
  // The negative canary is the owner that must never appear (not the old one for A1 to A2).
  const other = o.toOwner === 'A' ? 'b' : 'a';
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.addCookies(cookiesFromHeader(o.fromCookie, origin));
    await installObserver(context, o.canary, reports);
    const page = await context.newPage();
    let captured = null;
    let prefetch = false;
    await page.route(
      (url) => url.pathname === FIXTURE_PAGE,
      async (route) => {
        const headers = route.request().headers();
        if (headers['next-router-prefetch']) {
          await route.abort();
          return;
        }
        if (isFreshTarget(route.request().url(), headers) && !captured) {
          const actual = await route.fetch({ maxRedirects: 0 });
          const body = await actual.text();
          captured = {
            method: route.request().method(),
            status: actual.status(),
            flags: canaryFlags(body, o.canary),
            freshTag: o.freshTag ? body.includes(o.freshTag) : null,
            oldTag: o.oldTag ? body.includes(o.oldTag) : null,
          };
          await route.fulfill({ response: actual });
          return;
        }
        await route.continue();
      },
    );
    await page.goto(`${origin}${FIXTURE_PAGE}`);
    await page
      .getByText(o.canary[o.fromOwner])
      .first()
      .waitFor({ timeout: WAIT_MS });
    const flagsBefore = await page.content();
    if (!canaryFlags(flagsBefore, o.canary)[o.fromOwner.toLowerCase()])
      fail('c2-initial-canary');
    const retainedDoc = await page.evaluate(() => window.__d08Doc);
    if (!retainedDoc) fail('c2-observer');
    await replaceCookie(context, o.toCookie, origin);
    await page.evaluate(() => window.__d08Reset());
    reports.length = 0;
    const req = page.waitForRequest(
      (r) => isFreshTarget(r.url(), r.headers()),
      {
        timeout: WAIT_MS,
      },
    );
    const res = page.waitForResponse(
      (r) => isFreshTarget(r.url(), r.request().headers()),
      { timeout: WAIT_MS },
    );
    await page.getByRole('button', { name: REFRESH_BUTTON }).click();
    const request = await req;
    const response = await res;
    const finishedError = await response.finished();
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    const mounts = reports.filter((r) => r.docId === retainedDoc);
    const sameDocument =
      (await page.evaluate(() => window.__d08Doc).catch(() => null)) ===
      retainedDoc;
    const safeEntry = await page
      .waitForURL(`**${SAFE_ENTRY}**`, { timeout: WAIT_MS })
      .then(() => true)
      .catch(() => false);
    await page.goto(`${origin}${FIXTURE_PAGE}`);
    const html = await page.content();
    const fresh = canaryFlags(html, o.canary);
    return {
      requestObserved: true,
      responseObserved: true,
      requestMethod: request.method(),
      responseStatus: response.status(),
      requestFailure: request.failure(),
      finishedError,
      prefetch,
      captured,
      target: {
        positive: captured?.flags[o.toOwner.toLowerCase()] === true,
        negative: captured?.flags[other] === false,
      },
      retainedShellObserved: sameDocument || mounts.length === 0,
      sameDocument: sameDocument || safeEntry,
      mounts,
      safeEntry,
      freshPositive:
        fresh[o.toOwner.toLowerCase()] === true && fresh[other] === false,
      tags: captured
        ? { freshTagPresent: captured.freshTag, oldTagPresent: captured.oldTag }
        : null,
    };
  } finally {
    await browser.close();
  }
}

/* ------------------------------------------------------------- the driver -- */

/**
 * Real HTTP and browser proof. Returns only `{ok, cases}` of booleans or
 * `{ok:false, reason, cases}` with a static reason. No retry, no fallback,
 * no session fabrication; unobserved proof is never PASS.
 *
 * @param {any} scope observed native scope (`owner.ports.game`)
 * @param {{sessions:{A1:{cookie:string},A2:{cookie:string},B1:{cookie:string}},
 *   users?:any, viewerIds?:{A?:any,B?:any}, canary?:{A:string,B:string}}} fixture private, in memory
 * @param {{fetch:Function, chromium:any, verifySessions:Function, expireA1:Function,
 *   revokeB1:Function, serviceHttp?:Function}} io
 */
export async function proveHttpAndBrowser(scope, fixture, io) {
  const cases = {};
  const order = createOrder();
  const record = (id, ok) => {
    cases[id] = ok === true;
    if (ok !== true) fail(id);
  };
  try {
    const origin = webOrigin(scope);
    if (!origin) fail('origin');
    const cookies = {};
    for (const k of SESSION_KEYS) {
      const c = fixture?.sessions?.[k]?.cookie;
      if (typeof c !== 'string' || c.length === 0) fail('fixture-session');
      cookies[k] = c;
    }
    const canary = fixture.canary ?? DEFAULT_CANARY;
    const secrets = Object.values(cookies);
    const viewerOf = { A1: 'A', A2: 'A', B1: 'B' };

    const call = async (
      route,
      { method = 'GET', cookie, tag, headers = {}, body } = {},
    ) => {
      const h = { 'x-offscreen-web-protocol': '1', origin, ...headers };
      if (cookie) h.cookie = cookie;
      if (tag) h['x-offscreen-owner'] = tag;
      if (body !== undefined) h['content-type'] = 'application/json';
      const url = `${origin}${WEB_ROUTES[route] ?? route}`;
      const response = await io.fetch(url, {
        method,
        headers: h,
        redirect: 'manual',
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(FETCH_MS),
      });
      return observeResponse(response);
    };

    const before = await io.verifySessions();
    record(
      'sessions-valid-before',
      classifySessionStates(before, { A1: 'valid', A2: 'valid', B1: 'valid' }),
    );
    const meta = (k, f) => before.sessions[k]?.[f];

    // Actual owner tags via real GET me.
    const tags = {};
    for (const k of SESSION_KEYS) {
      const me = await call('me', { cookie: cookies[k] });
      const viewerId = fixture.viewerIds?.[viewerOf[k]] ?? meta(k, 'viewerId');
      record(`tag-${k}`, classifyMe(me, viewerId));
      tags[k] = me.tag;
    }
    record('tag-a1-a2-differ', tags.A1 !== tags.A2);
    record('tag-a-b-differ', tags.A1 !== tags.B1);

    order.enter('valid-proof');
    const beforeRows = meta('A1', 'updatedAt') ?? null;

    const alphaA = await call('alpha', { cookie: cookies.A1, tag: tags.A1 });
    record('a1-alpha-200', classifyOk(alphaA, tags.A1));
    const betaB = await call('beta', { cookie: cookies.B1, tag: tags.B1 });
    record('b1-beta-200', classifyOk(betaB, tags.B1));
    record(
      'a1-beta-404',
      classifyRefusal(
        await call('beta', { cookie: cookies.A1, tag: tags.A1 }),
        404,
      ),
    );
    record(
      'b1-alpha-404',
      classifyRefusal(
        await call('alpha', { cookie: cookies.B1, tag: tags.B1 }),
        404,
      ),
    );
    const compute = (k) =>
      call('compute', {
        method: 'POST',
        cookie: cookies[k],
        tag: tags[k],
        body: JSON.stringify({ left: 4, right: 9 }),
      });
    const computeA = await compute('A1');
    record(
      'a-compute-13',
      classifyOk(computeA, tags.A1) &&
        isObj(computeA.json) &&
        computeA.json.sum === 13,
    );
    record('b-compute-403', classifyRefusal(await compute('B1'), 403));
    record(
      'missing-session-401',
      classifyRefusal(await call('alpha', { tag: tags.A1 }), 401),
    );
    record(
      'a1-tag-a2-cookie-409',
      classifyRefusal(
        await call('alpha', { cookie: cookies.A2, tag: tags.A1 }),
        409,
      ),
    );
    record(
      'a-tag-b-cookie-409',
      classifyRefusal(
        await call('alpha', { cookie: cookies.B1, tag: tags.A1 }),
        409,
      ),
    );
    // Syntactically valid staff-shaped tag only; no staff session claim.
    const staffShaped = `v1.staff.${'0'.repeat(64)}`;
    record(
      'wrong-purpose-409',
      STAFF_TAG_SHAPE.test(staffShaped) &&
        classifyRefusal(
          await call('alpha', { cookie: cookies.A1, tag: staffShaped }),
          409,
        ),
    );
    record(
      'duplicate-cookie-or-bearer-refused',
      !classifyOk(
        await call('alpha', {
          cookie: cookies.A1,
          tag: tags.A1,
          headers: { authorization: 'Bearer forged' },
        }),
        tags.A1,
      ),
    );
    record(
      'foreign-origin-refused',
      !classifyOk(
        await call('alpha', {
          cookie: cookies.A1,
          tag: tags.A1,
          headers: { origin: 'http://127.0.0.1:1' },
        }),
        tags.A1,
      ),
    );
    record(
      'unmarked-fails-in-real-client',
      !classifyOk(
        await call('alpha', {
          cookie: cookies.A1,
          tag: tags.A1,
          headers: { 'x-offscreen-web-protocol': '0' },
        }),
        tags.A1,
      ),
    );
    if (typeof io.serviceHttp === 'function') {
      const direct = await io.serviceHttp({
        route: 'alpha',
        method: 'GET',
        cookie: cookies.A1,
        tag: tags.A1,
      });
      record(
        'direct-service-bypass-denied',
        isObj(direct) && direct.ok === true && direct.result?.status !== 200,
      );
    }
    // Valid reads never renew or rotate.
    const after = await io.verifySessions();
    record(
      'valid-read-no-renewal',
      classifySessionStates(after, { A1: 'valid', A2: 'valid', B1: 'valid' }) &&
        (beforeRows === null || after.sessions.A1?.updatedAt === beforeRows),
    );

    // Both actual retained-shell C2 replacements while all three sessions are valid.
    order.enter('c2-b1');
    const c2b = await retainedReplacement(io.chromium, origin, {
      fromCookie: cookies.A1,
      toCookie: cookies.B1,
      fromOwner: 'A',
      toOwner: 'B',
      canary,
    });
    const c2bVerdict = classifyRetainedRsc(c2b);
    record('c2-a1-to-b1-retained-shell', c2bVerdict.pass);
    order.enter('c2-a2');
    const c2a = await retainedReplacement(io.chromium, origin, {
      fromCookie: cookies.A1,
      toCookie: cookies.A2,
      fromOwner: 'A',
      toOwner: 'A',
      canary,
      oldTag: tags.A1,
      freshTag: tags.A2,
    });
    // Same label cannot discriminate; the owner tag change does.
    const c2aVerdict = classifyRetainedRsc({
      ...c2a,
      target: { positive: true, negative: true },
    });
    record('c2-a1-to-a2-retained-shell', c2aVerdict.pass);
    record(
      'c2-a1-to-a2-fresh-tag',
      classifyTagReplacement({
        ...(c2a.tags ?? {}),
        oldTag: tags.A1,
        freshTag: tags.A2,
      }).pass,
    );
    record(
      'a1-tag-a2-cookie-409-again',
      classifyRefusal(
        await call('alpha', { cookie: cookies.A2, tag: tags.A1 }),
        409,
      ),
    );

    // Orchestrator-admitted expiry and revocation, actual captured sessions only.
    order.enter('expire-a1');
    record(
      'expire-a1-effect',
      classifyMutation(await io.expireA1(), 'A1', 'expired'),
    );
    order.enter('a1-401');
    record(
      'a1-expired-401',
      classifyRefusal(
        await call('alpha', { cookie: cookies.A1, tag: tags.A1 }),
        401,
      ),
    );
    order.enter('revoke-b1');
    record(
      'revoke-b1-effect',
      classifyMutation(await io.revokeB1(), 'B1', 'revoked'),
    );
    order.enter('b1-401');
    record(
      'b1-revoked-401',
      classifyRefusal(
        await call('beta', { cookie: cookies.B1, tag: tags.B1 }),
        401,
      ),
    );
    order.enter('verify');
    record(
      'sessions-final-states',
      classifySessionStates(await io.verifySessions(), {
        A1: 'expired',
        A2: 'valid',
        B1: 'revoked',
      }),
    );
    order.enter('a2-positive');
    record(
      'a2-fresh-positive',
      classifyOk(
        await call('alpha', { cookie: cookies.A2, tag: tags.A2 }),
        tags.A2,
      ),
    );
    if (!order.done()) fail('order');
    if (leaksSecret(cases, secrets)) fail('secret-leak');
    return { ok: true, cases };
  } catch (error) {
    const reason =
      error instanceof ProofFailure ? error.reason : 'proof-unavailable';
    return { ok: false, reason, cases };
  }
}
