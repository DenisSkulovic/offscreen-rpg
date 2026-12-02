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
export const RAW_CASES = Object.freeze([
  'duplicate-owner',
  'duplicate-cookie',
  'identity-header',
  'query',
  'empty-query',
  'trailing-slash',
  'encoded',
  'wrong-method',
  'conditional',
]);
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

export const BODY_CAP = 4096;
export const CONTENT_TYPE = 'application/json; charset=utf-8';
/** Actual response.ts statusForRefusal map (403 has two codes). */
export const REFUSAL_CODES = Object.freeze({
  400: ['web_malformed'],
  401: ['unauthenticated'],
  403: ['invalid_origin', 'web_forbidden'],
  404: ['web_not_found'],
  409: ['web_owner_changed'],
  413: ['web_body_too_large'],
  428: ['web_owner_required'],
  429: ['web_rate_limited'],
  503: ['web_unavailable'],
});
export const ALPHA_BODY = Object.freeze({
  fixtureId: 'alpha',
  label: 'Alpha fixture',
});
export const BETA_BODY = Object.freeze({
  fixtureId: 'beta',
  label: 'Beta fixture',
});
export const COMPUTE_BODY = Object.freeze({ sum: 13 });
export const SESSION_META = Object.freeze([
  'id',
  'createdAt',
  'updatedAt',
  'expiresAt',
]);
const ENVELOPE_KEYS = [
  'status',
  'marker',
  'tag',
  'contentType',
  'setCookieCount',
  'hasLocation',
  'hasETag',
  'hasLastModified',
  'redirected',
  'bytes',
  'text',
];
const nullableStr = (v) => v === null || typeof v === 'string';

/**
 * Validate the closed observation envelope (the C4 direct-Service Frame shape,
 * also used for browser fetch and rawWebContrast). Missing, mistyped or extra
 * fields, oversize, non-UTF-8-length-consistent or invalid JSON text, and a
 * marker other than null/'1' yield null (refusal). `marked`, `json` and `code`
 * derive only from the observed marker and text.
 */
export function normalizeObservation(raw) {
  if (!isObj(raw)) return null;
  const keys = Object.keys(raw);
  if (
    keys.length !== ENVELOPE_KEYS.length ||
    !ENVELOPE_KEYS.every((k) => keys.includes(k))
  )
    return null;
  if (!Number.isInteger(raw.status) || raw.status < 100 || raw.status > 599)
    return null;
  if (!nullableStr(raw.marker) || (raw.marker !== null && raw.marker !== '1'))
    return null;
  if (!nullableStr(raw.tag) || !nullableStr(raw.contentType)) return null;
  if (!Number.isSafeInteger(raw.setCookieCount) || raw.setCookieCount < 0)
    return null;
  for (const k of ['hasLocation', 'hasETag', 'hasLastModified', 'redirected'])
    if (typeof raw[k] !== 'boolean') return null;
  if (typeof raw.text !== 'string' || raw.text.startsWith('\uFEFF'))
    return null;
  const bytes = Buffer.byteLength(raw.text, 'utf8');
  if (raw.bytes !== bytes || bytes > BODY_CAP) return null;
  let json = null;
  if (raw.text !== '') {
    try {
      json = JSON.parse(raw.text);
    } catch {
      return null;
    }
  }
  const code =
    isObj(json) && typeof json.code === 'string'
      ? json.code.slice(0, 64)
      : null;
  return {
    status: raw.status,
    marked: raw.marker === '1',
    tag: raw.tag,
    contentType: raw.contentType,
    setCookieCount: raw.setCookieCount,
    hasLocation: raw.hasLocation,
    hasETag: raw.hasETag,
    hasLastModified: raw.hasLastModified,
    redirected: raw.redirected,
    bytes,
    code,
    json,
    text: raw.text,
  };
}

/** Bounded Response-like read (4096 bytes, fatal UTF-8) into the closed envelope, or null. */
export async function observeResponse(response) {
  try {
    const hs = response.headers;
    if (typeof hs?.get !== 'function') return null;
    if (typeof hs.has !== 'function' || typeof hs.getSetCookie !== 'function')
      return null;
    let buf;
    const reader = response.body?.getReader?.();
    if (reader) {
      const chunks = [];
      let total = 0;
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        total += next.value.byteLength;
        if (total > BODY_CAP) {
          await reader.cancel();
          return null;
        }
        chunks.push(Buffer.from(next.value));
      }
      buf = Buffer.concat(chunks);
    } else {
      buf = Buffer.from(await response.text(), 'utf8');
      if (buf.byteLength > BODY_CAP) return null;
    }
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(buf);
    return normalizeObservation({
      status: response.status,
      marker: hs.get('x-offscreen-web-protocol'),
      tag: hs.get('x-offscreen-owner'),
      contentType: hs.get('content-type'),
      setCookieCount: hs.getSetCookie().length,
      hasLocation: hs.has('location'),
      hasETag: hs.has('etag'),
      hasLastModified: hs.has('last-modified'),
      redirected: response.redirected,
      bytes: buf.byteLength,
      text,
    });
  } catch {
    return null;
  }
}

const canonical = (v) => JSON.stringify(v);
const cleanHeaders = (o) =>
  o.contentType === CONTENT_TYPE &&
  o.setCookieCount === 0 &&
  !o.hasLocation &&
  !o.hasETag &&
  !o.hasLastModified &&
  o.redirected === false;
const isObs = (o) => isObj(o) && typeof o.text === 'string' && 'json' in o;

/** Marked 200 with exact tag; when `body` is given the text must be its canonical JSON. */
export function classifyOk(obs, tag = null, body = undefined) {
  return (
    isObs(obs) &&
    obs.status === 200 &&
    obs.marked === true &&
    cleanHeaders(obs) &&
    (tag === null || obs.tag === tag) &&
    (body === undefined || obs.text === canonical(body))
  );
}

/**
 * Marked tagless refusal with exact status, exact code (required for 403, which
 * has two) and the canonical `{code}` body.
 */
export function classifyRefusal(obs, status, code) {
  const allowed = REFUSAL_CODES[status];
  if (!allowed) return false;
  const want = code ?? (allowed.length === 1 ? allowed[0] : undefined);
  if (!want || !allowed.includes(want)) return false;
  return (
    isObs(obs) &&
    obs.status === status &&
    obs.marked === true &&
    obs.tag === null &&
    cleanHeaders(obs) &&
    obs.text === canonical({ code: want })
  );
}

/** Any actual canonical marked refusal (host contrast: status/code pair from the real map). */
export function classifyAnyRefusal(obs) {
  return (
    isObs(obs) &&
    (REFUSAL_CODES[obs.status] ?? []).some((c) =>
      classifyRefusal(obs, obs.status, c),
    )
  );
}

/**
 * Real, marked player owner tag plus exact `{id,name,email}` DTO whose `id` is
 * the receipt user's opaque text ID. No coercion and no alternate viewerId.
 */
export function classifyMe(obs, expectedUserId) {
  if (!classifyOk(obs) || typeof obs.tag !== 'string') return false;
  if (!PLAYER_TAG.test(obs.tag)) return false;
  if (typeof expectedUserId !== 'string' || expectedUserId === '') return false;
  const j = obs.json;
  if (!isObj(j)) return false;
  const k = Object.keys(j);
  if (k.length !== 3 || !['id', 'name', 'email'].every((x) => k.includes(x)))
    return false;
  if (typeof j.id !== 'string' || j.id === '' || j.id !== expectedUserId)
    return false;
  return typeof j.name === 'string' && typeof j.email === 'string';
}

/** All three sessions: complete metadata, distinct IDs, identical before/after. */
export function classifyNoRenewal(before, after) {
  if (!isObj(before?.sessions) || !isObj(after?.sessions)) return false;
  const ids = new Set();
  for (const k of SESSION_KEYS) {
    const b = before.sessions[k];
    const a = after.sessions[k];
    if (!isObj(a) || !isObj(b)) return false;
    for (const f of SESSION_META) {
      if (typeof b[f] !== 'string' || b[f] === '' || a[f] !== b[f])
        return false;
    }
    ids.add(b.id);
  }
  return ids.size === SESSION_KEYS.length;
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
  // Positive old-document observation with the same document ID; safe entry or zero mounts
  // alone is never shell proof.
  if (
    typeof e.retainedDocId !== 'string' ||
    e.retainedDocId.length === 0 ||
    e.docAtResponse !== e.retainedDocId
  )
    return { pass: false, reason: 'shell-not-retained' };
  if (e.docAfterSettle !== e.retainedDocId)
    return { pass: false, reason: 'shell-replaced' };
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
    // Positive old-document observation at response delivery, before any navigation.
    const docAtResponse = await page
      .evaluate(() => window.__d08Doc)
      .catch(() => null);
    await new Promise((r) => setTimeout(r, SETTLE_MS));
    const mounts = reports.filter((r) => r.docId === retainedDoc);
    const docAfterSettle = await page
      .evaluate(() => window.__d08Doc)
      .catch(() => null);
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
      retainedDocId: retainedDoc,
      docAtResponse,
      docAfterSettle,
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

/* ------------------------- controlled client contrast (NOT native ingress) -- */

export const CLIENT_CONTRAST_LABEL = 'controlled-client-contrast';
export const CLIENT_REFUSED_TEXT = 'Temporarily unavailable';
const MARKER_HEADER = 'x-offscreen-web-protocol';

/**
 * Controlled deliveries to the REAL browser client (the shipped `decodeD08Response` path of
 * the fixture view). The request marker proves nothing about response markers, so unmarked,
 * malformed, HTML and bodyless 304 responses are fulfilled by interception. Results are
 * labelled as controlled client contrast; they are never native ingress proof.
 */
export const CLIENT_CONTRAST_CASES = Object.freeze({
  malformed: (tag) => ({
    status: 200,
    headers: {
      [MARKER_HEADER]: '1',
      'x-offscreen-owner': tag,
      'content-type': CONTENT_TYPE,
    },
    body: '{"fixtureId":',
  }),
  unmarked: (tag) => ({
    status: 200,
    headers: { 'x-offscreen-owner': tag, 'content-type': CONTENT_TYPE },
    body: JSON.stringify(ALPHA_BODY),
  }),
  html: (tag) => ({
    status: 200,
    headers: {
      [MARKER_HEADER]: '1',
      'x-offscreen-owner': tag,
      'content-type': 'text/html; charset=utf-8',
    },
    body: '<html></html>',
  }),
  'not-modified': (tag) => ({
    status: 304,
    headers: {
      [MARKER_HEADER]: '1',
      'x-offscreen-owner': tag,
      'content-type': CONTENT_TYPE,
    },
  }),
});

/** Pure verdict: refused (protocol) with no success, no shell/owner retirement, no cookie change. */
export function classifyClientContrast(e) {
  return (
    isObj(e) &&
    e.label === CLIENT_CONTRAST_LABEL &&
    e.intercepted === true &&
    e.fulfilled === true &&
    e.shown === CLIENT_REFUSED_TEXT &&
    typeof e.docBefore === 'string' &&
    e.docBefore.length > 0 &&
    e.docAfter === e.docBefore &&
    e.pathname === FIXTURE_PAGE &&
    e.ownerShellPresent === true &&
    Array.isArray(e.mounts) &&
    e.mounts.length === 0 &&
    typeof e.cookiesBefore === 'string' &&
    e.cookiesAfter === e.cookiesBefore
  );
}

async function clientContrastCase(chromium, origin, o) {
  const reports = [];
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.addCookies(cookiesFromHeader(o.cookie, origin));
    await installObserver(context, o.canary, reports);
    const page = await context.newPage();
    const spec = CLIENT_CONTRAST_CASES[o.caseId](o.tag);
    let intercepted = false;
    let fulfilled = false;
    await page.route(
      (url) => url.pathname === WEB_ROUTES.alpha,
      async (route) => {
        intercepted = true;
        await route.fulfill(spec);
        fulfilled = true;
      },
    );
    await page.goto(`${origin}${FIXTURE_PAGE}`);
    await page.getByText(o.canary.A).first().waitFor({ timeout: WAIT_MS });
    const docBefore = await page.evaluate(() => window.__d08Doc);
    const cookiesBefore = JSON.stringify(
      (await context.cookies()).map((c) => [c.name, c.value]),
    );
    await page.evaluate(() => window.__d08Reset());
    reports.length = 0;
    await page.getByRole('button', { name: 'Read alpha' }).click();
    await page
      .waitForFunction(
        () =>
          document.querySelector('[data-testid="d08-alpha"]')?.textContent ===
          'Temporarily unavailable',
        undefined,
        { timeout: WAIT_MS },
      )
      .catch(() => null);
    await new Promise((r) => setTimeout(r, 300));
    const shown = await page.evaluate(
      () =>
        document.querySelector('[data-testid="d08-alpha"]')?.textContent ?? '',
    );
    const docAfter = await page.evaluate(() => window.__d08Doc);
    const html = await page.content();
    const cookiesAfter = JSON.stringify(
      (await context.cookies()).map((c) => [c.name, c.value]),
    );
    return {
      label: CLIENT_CONTRAST_LABEL,
      intercepted,
      fulfilled,
      shown,
      docBefore,
      docAfter,
      pathname: new URL(page.url()).pathname,
      ownerShellPresent: canaryFlags(html, o.canary).a === true,
      mounts: reports.filter((r) => r.docId === docBefore),
      cookiesBefore,
      cookiesAfter,
    };
  } finally {
    await browser.close();
  }
}

/** Runs the four fixed controlled cases; returns booleans keyed by case id only. */
export async function proveClientContrast(chromium, origin, o) {
  const out = {};
  for (const caseId of Object.keys(CLIENT_CONTRAST_CASES)) {
    const e = await clientContrastCase(chromium, origin, { ...o, caseId });
    out[`client-contrast-${caseId}`] = classifyClientContrast(e);
  }
  return out;
}

/* ------------------------------------------------------------- the driver -- */

/**
 * Real HTTP and browser proof. Returns only `{ok, cases}` of booleans or
 * `{ok:false, reason, cases}` with a static reason. No retry, no fallback,
 * no session fabrication; unobserved proof is never PASS.
 *
 * @param {any} scope observed native scope (`owner.ports.game`)
 * @param {{sessions:{A1:{cookie:string},A2:{cookie:string},B1:{cookie:string}},
 *   userIds:{A:string,B:string}, users?:any, canary?:{A:string,B:string}}} fixture private, in memory
 * @param {{fetch:Function, chromium:any, verifySessions:Function, expireA1:Function,
 *   revokeB1:Function, serviceHttp:Function, rawWebContrast?:Function}} io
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

    // Actual owner tags via real GET me; id is the receipt user's opaque text ID.
    const tags = {};
    for (const k of SESSION_KEYS) {
      const me = await call('me', { cookie: cookies[k] });
      record(`tag-${k}`, classifyMe(me, fixture.userIds?.[viewerOf[k]]));
      tags[k] = me.tag;
    }
    record('tag-a1-a2-differ', tags.A1 !== tags.A2);
    record('tag-a-b-differ', tags.A1 !== tags.B1);

    order.enter('valid-proof');

    const ref = (obs, status, code) => classifyRefusal(obs, status, code);
    const alphaA = await call('alpha', { cookie: cookies.A1, tag: tags.A1 });
    record('a1-alpha-200', classifyOk(alphaA, tags.A1, ALPHA_BODY));
    const betaB = await call('beta', { cookie: cookies.B1, tag: tags.B1 });
    record('b1-beta-200', classifyOk(betaB, tags.B1, BETA_BODY));
    record(
      'a1-beta-404',
      ref(await call('beta', { cookie: cookies.A1, tag: tags.A1 }), 404),
    );
    record(
      'b1-alpha-404',
      ref(await call('alpha', { cookie: cookies.B1, tag: tags.B1 }), 404),
    );
    const compute = (k, headers) =>
      call('compute', {
        method: 'POST',
        cookie: cookies[k],
        tag: tags[k],
        headers,
        body: JSON.stringify({ left: 4, right: 9 }),
      });
    record(
      'a-compute-13',
      classifyOk(await compute('A1'), tags.A1, COMPUTE_BODY),
    );
    record('b-compute-403', ref(await compute('B1'), 403, 'web_forbidden'));
    // GET foreign Origin is not a D08 denial; POST compute with foreign Origin is.
    record(
      'post-foreign-origin-403',
      ref(
        await compute('A1', { origin: 'http://127.0.0.1:1' }),
        403,
        'invalid_origin',
      ),
    );
    record(
      'missing-session-401',
      ref(await call('alpha', { tag: tags.A1 }), 401),
    );
    record(
      'a1-tag-a2-cookie-409',
      ref(await call('alpha', { cookie: cookies.A2, tag: tags.A1 }), 409),
    );
    record(
      'a-tag-b-cookie-409',
      ref(await call('alpha', { cookie: cookies.B1, tag: tags.A1 }), 409),
    );
    // Syntactically valid staff-shaped tag only; no staff session claim.
    const staffShaped = `v1.staff.${'0'.repeat(64)}`;
    record(
      'wrong-purpose-409',
      STAFF_TAG_SHAPE.test(staffShaped) &&
        ref(await call('alpha', { cookie: cookies.A1, tag: staffShaped }), 409),
    );
    // Direct Service contrasts are mandatory; same valid credential+tag may authorize.
    if (typeof io.serviceHttp !== 'function') fail('service-contrast');
    const direct = async (cookie, tag) => {
      const r = await io.serviceHttp({
        route: 'alpha',
        method: 'GET',
        cookie,
        tag,
        origin: null,
        body: null,
        unmarked: false,
      });
      return isObj(r) && r.ok === true ? normalizeObservation(r.result) : null;
    };
    record(
      'direct-service-no-tag-428',
      ref(await direct(cookies.A1, null), 428, 'web_owner_required'),
    );
    record(
      'direct-service-no-cookie-401',
      ref(await direct(null, tags.A1), 401, 'unauthenticated'),
    );
    record(
      'direct-service-crossed-409',
      ref(await direct(cookies.A2, tags.A1), 409, 'web_owner_changed'),
    );
    // Closed raw host contrast ABI (R03 supplies it); fixed matrix, no arbitrary request.
    if (typeof io.rawWebContrast === 'function') {
      const raw = async (id, cookie, tag) => {
        const r = await io.rawWebContrast(id, { cookie, tag });
        return isObj(r) && r.ok === true
          ? normalizeObservation(r.observation)
          : null;
      };
      for (const id of RAW_CASES) {
        const own = await raw(id, cookies.A1, tags.A1);
        record(
          `raw-${id}`,
          id === 'conditional'
            ? classifyOk(own, tags.A1, ALPHA_BODY)
            : classifyAnyRefusal(own) || classifyOk(own, tags.A1, ALPHA_BODY),
        );
        if (id === 'conditional') continue;
        const crossed = await raw(id, cookies.A2, tags.A1);
        const absent = await raw(id, null, tags.A1);
        record(
          `raw-${id}-no-cross-authority`,
          classifyAnyRefusal(crossed) && classifyAnyRefusal(absent),
        );
      }
    }
    // Valid reads never renew or rotate: all three sessions' metadata unchanged.
    const after = await io.verifySessions();
    record(
      'valid-read-no-renewal',
      classifySessionStates(after, { A1: 'valid', A2: 'valid', B1: 'valid' }) &&
        classifyNoRenewal(before, after),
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
      ref(await call('alpha', { cookie: cookies.A2, tag: tags.A1 }), 409),
    );

    // Controlled client contrast (not native ingress): real client refuses bad deliveries.
    const contrast = await proveClientContrast(io.chromium, origin, {
      cookie: cookies.A1,
      tag: tags.A1,
      canary,
    });
    for (const [id, ok] of Object.entries(contrast)) record(id, ok);

    // Orchestrator-admitted expiry and revocation, actual captured sessions only.
    order.enter('expire-a1');
    record(
      'expire-a1-effect',
      classifyMutation(await io.expireA1(), 'A1', 'expired'),
    );
    order.enter('a1-401');
    record(
      'a1-expired-401',
      ref(await call('alpha', { cookie: cookies.A1, tag: tags.A1 }), 401),
    );
    order.enter('revoke-b1');
    record(
      'revoke-b1-effect',
      classifyMutation(await io.revokeB1(), 'B1', 'revoked'),
    );
    order.enter('b1-401');
    record(
      'b1-revoked-401',
      ref(await call('beta', { cookie: cookies.B1, tag: tags.B1 }), 401),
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
        ALPHA_BODY,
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
