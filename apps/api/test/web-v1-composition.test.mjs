import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { Logger } from '@nestjs/common';
import { createApp } from '../dist/src/app.js';
import {
  resolveWebV1Authority,
  WEB_V1_LOCAL_FIXED_ORIGIN,
} from '../dist/src/modules/auth/auth.module.js';
import {
  IdentityService,
  LEGACY_IDENTITY,
} from '../dist/src/modules/auth/identity.js';
import { derivePlayerOwnerTag } from '../dist/src/modules/auth/web-owner-tag.js';

Logger.overrideLogger(false);

const SECRET = 'composition-test-signing-secret-not-real';
const ORIGIN = 'https://app.example.test';
const COOKIE = 'better-auth.session_token=orig-cookie';
const MARKER = 'x-offscreen-web-protocol';
const OWNER = 'x-offscreen-owner';
const PROTECTED_NOTHING = 'no handler or native call may run';

const userOf = (id = 'u1') => ({ id, name: `Name ${id}`, email: `${id}@example.test` });
const tagFor = (u = 'u1', s = 's1') => derivePlayerOwnerTag(SECRET, { userId: u, sessionId: s });

/** Fake native auth: no database, no network; records every call. */
function fakeAuth(state) {
  const calls = { getSession: [], handler: [] };
  const sessionBody = () => (state.session ? { user: userOf(state.session.user), session: { id: state.session.id } } : null);
  const auth = {
    api: {
      async getSession(args) {
        calls.getSession.push({ cookie: args.headers.get('cookie'), asResponse: Boolean(args.asResponse) });
        if (args.asResponse) return Response.json(sessionBody(), { status: 200 });
        return sessionBody();
      },
      async signOut() {
        throw new Error('not expected');
      },
    },
    handler: async (request) => {
      calls.handler.push(new URL(request.url).pathname);
      return new Response('native-auth-handled', { status: 200 });
    },
  };
  return { auth, calls };
}

const apps = [];
async function boot({ origin = ORIGIN, session = { user: 'u1', id: 's1' }, options = {} } = {}) {
  const state = { session };
  const { auth, calls } = fakeAuth(state);
  const app = await createApp({ close: async () => {} }, auth, origin, {
    storyUpdateHub: null,
    storyAuthority: { mode: 'embedded' },
    ...options,
  });
  apps.push(app);
  return { app, state, calls, origin };
}
async function listening(ctx) {
  await ctx.app.listen(0, '127.0.0.1');
  ctx.port = ctx.app.getHttpServer().address().port;
  return ctx;
}

function send(ctx, method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port: ctx.port, method, path, headers },
      (response) => {
        const chunks = [];
        response.on('data', (c) => chunks.push(c));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json;
          try { json = JSON.parse(text); } catch { /* not json */ }
          resolve({ status: response.statusCode, headers: response.headers, text, json });
        });
      },
    );
    request.on('error', reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

const refreshHeaders = (extra = {}) => ({
  cookie: COOKIE,
  origin: ORIGIN,
  'content-type': 'application/json',
  'x-offscreen-owner': tagFor(),
  ...extra,
});
const refresh = (ctx, extra, body = '{}') =>
  send(ctx, 'POST', '/api/web/v1/session/refresh', { headers: refreshHeaders(extra), body });

test.after(async () => {
  for (const app of apps) await app.close().catch(() => {});
});

test('admitted refresh: marker, owner header, raw credentials reach native, canonical alias works', async () => {
  const ctx = await listening(await boot({ options: { webOwnerHmacSecret: SECRET } }));
  const res = await refresh(ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers[MARKER], '1');
  assert.equal(res.headers[OWNER], tagFor());
  assert.deepEqual(res.json, userOf());
  assert.ok(ctx.calls.getSession.length >= 1);
  for (const call of ctx.calls.getSession) assert.equal(call.cookie, COOKIE);
});

test('guarded refusals after the marker still carry it and never reach native work', async () => {
  const ctx = await listening(await boot({ options: { webOwnerHmacSecret: SECRET } }));
  const badOrigin = await refresh(ctx, { origin: 'https://evil.example.test' });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.json.code, 'invalid_origin');
  assert.equal(badOrigin.headers[MARKER], '1');
  const noOrigin = await send(ctx, 'POST', '/api/web/v1/session/refresh', {
    headers: (({ origin, ...rest }) => rest)(refreshHeaders()),
    body: '{}',
  });
  assert.equal(noOrigin.status, 403);
  assert.equal(noOrigin.headers[MARKER], '1');
  const oversize = await refresh(ctx, {}, JSON.stringify({ pad: 'x'.repeat(70 * 1024) }));
  assert.equal(oversize.status, 413);
  assert.equal(oversize.headers[MARKER], '1');
  assert.equal(ctx.calls.getSession.length, 0, PROTECTED_NOTHING);
  assert.equal(oversize.headers[OWNER], undefined);
  assert.equal(badOrigin.headers[OWNER], undefined);
});

test('missing/malformed owner, unknown method/path, unknown v1 never report guarded success', async () => {
  const ctx = await listening(await boot({ options: { webOwnerHmacSecret: SECRET } }));
  const cases = [
    ['GET', '/api/web/v1/stories', { cookie: COOKIE }, 428, 'web_owner_required'],
    ['GET', '/api/web/v1/stories', { cookie: COOKIE, 'x-offscreen-owner': 'not-a-tag' }, 400, 'web_malformed'],
    ['GET', '/api/web/v1/nope', { cookie: COOKIE }, 404, 'web_not_found'],
    ['DELETE', '/api/web/v1/stories', { cookie: COOKIE, 'x-offscreen-owner': tagFor() }, 404, 'web_not_found'],
    ['POST', '/api/web/v1/me', { cookie: COOKIE, origin: ORIGIN }, 404, 'web_not_found'],
    ['GET', '/api/web/v1', { cookie: COOKIE }, 404, 'web_not_found'],
    ['GET', '/api/web/v1/stories/%2e%2e', { cookie: COOKIE }, 400, 'web_malformed'],
    ['GET', '/api/web/v1/me', { cookie: COOKIE, authorization: 'Bearer x' }, 400, 'web_malformed'],
  ];
  for (const [method, path, headers, status, code] of cases) {
    const res = await send(ctx, method, path, { headers });
    assert.equal(res.status, status, `${method} ${path}`);
    assert.equal(res.json?.code, code, `${method} ${path}`);
    assert.equal(res.headers[MARKER], '1', `${method} ${path}`);
    assert.equal(res.headers[OWNER], undefined, `${method} ${path}`);
  }
  assert.equal(ctx.calls.getSession.length, 0, PROTECTED_NOTHING);
});

test('missing secret refuses admitted v1 with sanitized 503 and no native work', async () => {
  const ctx = await listening(await boot());
  const res = await refresh(ctx);
  assert.equal(res.status, 503);
  assert.deepEqual(res.json, { code: 'web_unavailable' });
  assert.equal(res.headers[MARKER], '1');
  const me = await send(ctx, 'GET', '/api/web/v1/me', { headers: { cookie: COOKIE } });
  assert.equal(me.status, 503);
  assert.equal(ctx.calls.getSession.length, 0);
});

test('unversioned canonical lifecycle is refused and carries no marker', async () => {
  const ctx = await listening(await boot({ options: { webOwnerHmacSecret: SECRET } }));
  for (const [method, path] of [
    ['POST', '/api/session/refresh'],
    ['POST', '/api/session/sign-out'],
    ['GET', '/api/session/refresh'],
    ['POST', '/api/session'],
    ['POST', '/API/Session/refresh'],
    ['POST', '/api/session%2Frefresh'],
  ]) {
    const res = await send(ctx, method, path, { headers: refreshHeaders(), ...(method === 'GET' ? {} : { body: '{}' }) });
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.equal(res.json?.code, 'web_not_found', `${method} ${path}`);
    assert.equal(res.headers[MARKER], undefined, `${method} ${path}`);
  }
  assert.equal(ctx.calls.getSession.length, 0);
});

test('terminal pairing API routes are not registered', async () => {
  const ctx = await listening(await boot({ options: { webOwnerHmacSecret: SECRET } }));
  const res = await send(ctx, 'POST', '/api/terminal-auth/pairings', {
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(res.status, 404);
  assert.equal(res.headers[MARKER], undefined);
  assert.equal(ctx.calls.getSession.length, 0);
});

test('legacy paths unchanged: native auth handler, legacy resolver, legacy origin gate, no marker', async () => {
  const identity = { requireUser: async () => userOf('legacy') };
  const ctx = await listening(await boot({ options: { identity } }));
  const auth = await send(ctx, 'GET', '/api/auth/ping', { headers: { cookie: COOKIE } });
  assert.equal(auth.status, 200);
  assert.equal(auth.text, 'native-auth-handled');
  assert.equal(auth.headers[MARKER], undefined);
  assert.deepEqual(ctx.calls.handler, ['/api/auth/ping']);
  const me = await send(ctx, 'GET', '/api/me', { headers: { cookie: COOKIE } });
  assert.equal(me.status, 200);
  assert.deepEqual(me.json, userOf('legacy'));
  assert.equal(me.headers[MARKER], undefined);
  const badOrigin = await send(ctx, 'POST', '/api/storytellers', {
    headers: { origin: 'https://evil.example.test', 'content-type': 'application/json' },
    body: '{}',
  });
  assert.equal(badOrigin.status, 403);
  assert.equal(badOrigin.json.code, 'invalid_origin');
  assert.equal(badOrigin.headers[MARKER], undefined);
  // A legacy resolver is never v1 proof.
  const v1 = await send(ctx, 'GET', '/api/web/v1/me', { headers: { cookie: COOKIE } });
  assert.equal(v1.status, 503);
  assert.equal(v1.json.code, 'web_unavailable');
});

test('IdentityService class registered; LEGACY_IDENTITY separate and optional', async () => {
  const identity = { requireUser: async () => userOf('legacy') };
  const withLegacy = await boot({ options: { identity } });
  assert.ok(withLegacy.app.get(IdentityService) instanceof IdentityService);
  assert.equal(withLegacy.app.get(LEGACY_IDENTITY), identity);
  assert.notEqual(withLegacy.app.get(IdentityService), identity);
  const plain = await boot({ options: { webOwnerHmacSecret: SECRET } });
  assert.ok(plain.app.get(IdentityService) instanceof IdentityService);
  assert.throws(() => plain.app.get(LEGACY_IDENTITY, { strict: false }));
});

test('canonical alias and raw Origin/credentials preserved; originalUrl untouched (injected request)', async () => {
  const ctx = await boot({ options: { webOwnerHmacSecret: SECRET } });
  const express = ctx.app.getHttpAdapter().getInstance();
  const layer = express.router.stack.find((l) => String(l.handle).includes('web_unavailable'));
  assert.ok(layer, 'web v1 middleware layer located');
  const rawHeaders = ['Cookie', COOKIE, 'Origin', ORIGIN, 'X-Offscreen-Owner', tagFor()];
  const run = (remoteAddress, url = '/api/web/v1/stories?limit=2&b=%20x') => {
    const request = {
      method: 'GET',
      originalUrl: url,
      url,
      rawHeaders,
      headers: { cookie: COOKIE, origin: ORIGIN, 'x-offscreen-owner': tagFor() },
      socket: { remoteAddress },
    };
    const out = { headers: {}, status: undefined, body: undefined, nexted: false };
    const response = {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
      status(code) { out.status = code; return this; },
      json(b) { out.body = b; return this; },
    };
    layer.handle(request, response, () => { out.nexted = true; });
    return { request, out };
  };
  const { request, out } = run('203.0.113.9');
  assert.equal(out.nexted, true);
  assert.equal(request.url, '/api/stories?limit=2&b=%20x');
  assert.equal(request.originalUrl, '/api/web/v1/stories?limit=2&b=%20x');
  assert.equal(request.headers.origin, ORIGIN);
  assert.equal(request.headers.cookie, COOKIE);
  assert.deepEqual(request.rawHeaders, rawHeaders);
  assert.equal(out.headers[MARKER], '1');
  // Non-fixed mode does not gate on the socket; SSE ownerTag stripped from url only.
  const legacy = run('203.0.113.9', '/api/stories');
  assert.equal(legacy.out.nexted, true);
  assert.equal(legacy.out.headers[MARKER], undefined);
  assert.equal(legacy.request.url, '/api/stories');
});

test('resolveWebV1Authority table', () => {
  const identity = { requireUser: async () => userOf() };
  const fixed = WEB_V1_LOCAL_FIXED_ORIGIN;
  assert.equal(resolveWebV1Authority({ origin: ORIGIN }), undefined, 'no secret');
  assert.equal(resolveWebV1Authority({ origin: ORIGIN, webOwnerHmacSecret: '' }), undefined, 'empty secret');
  assert.equal(
    resolveWebV1Authority({ origin: fixed, webOwnerHmacSecret: SECRET, webV1LocalFixedIdentity: true }),
    undefined,
    'flag without resolver',
  );
  assert.equal(
    resolveWebV1Authority({ origin: ORIGIN, identity, webOwnerHmacSecret: SECRET, webV1LocalFixedIdentity: true }),
    undefined,
    'flag with wrong origin',
  );
  assert.equal(
    resolveWebV1Authority({ origin: fixed, identity, webOwnerHmacSecret: SECRET }),
    undefined,
    'custom identity without flag',
  );
  assert.equal(resolveWebV1Authority({ origin: ORIGIN, identity }), undefined, 'identity, no secret');
  assert.deepEqual(resolveWebV1Authority({ origin: ORIGIN, webOwnerHmacSecret: SECRET }), {
    signingSecret: SECRET,
    localFixedIdentity: false,
  });
  const ok = resolveWebV1Authority({ origin: fixed, identity, webOwnerHmacSecret: SECRET, webV1LocalFixedIdentity: true });
  assert.deepEqual(ok, { signingSecret: SECRET, localFixedIdentity: true });
  assert.ok(Object.isFrozen(ok));
  assert.equal(fixed, 'http://127.0.0.1:3100');
});

test('local-fixed mode: correct real session admitted; refusals otherwise', async () => {
  let resolverCalls = 0;
  const identityFor = (id) => ({ requireUser: async () => { resolverCalls += 1; return userOf(id); } });
  const options = (id = 'u1', extra = {}) => ({
    identity: identityFor(id),
    webOwnerHmacSecret: SECRET,
    webV1LocalFixedIdentity: true,
    ...extra,
  });
  const fixedOrigin = WEB_V1_LOCAL_FIXED_ORIGIN;
  const headers = (extra = {}) => refreshHeaders({ origin: fixedOrigin, ...extra });
  const post = (ctx, extra) => send(ctx, 'POST', '/api/web/v1/session/refresh', { headers: headers(extra), body: '{}' });

  const good = await listening(await boot({ origin: fixedOrigin, options: options('u1') }));
  const ok = await post(good);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers[OWNER], tagFor());
  assert.equal(ok.headers[MARKER], '1');
  assert.ok(resolverCalls > 0);

  const mismatch = await listening(await boot({ origin: fixedOrigin, options: options('other') }));
  const bad = await post(mismatch);
  assert.equal(bad.status, 401, 'different fixed ID');
  assert.equal(bad.headers[OWNER], undefined);

  const noSession = await listening(await boot({ origin: fixedOrigin, session: null, options: options('u1') }));
  const none = await post(noSession);
  assert.equal(none.status, 401, 'no actual session; fixed resolver is not proof');
  assert.equal(none.headers[OWNER], undefined);

  const wrongOrigin = await listening(await boot({ origin: 'http://127.0.0.1:3000', options: options('u1') }));
  const wo = await send(wrongOrigin, 'POST', '/api/web/v1/session/refresh', {
    headers: headers({ origin: 'http://127.0.0.1:3000' }),
    body: '{}',
  });
  assert.equal(wo.status, 503, 'flag with non-canonical origin');
  assert.equal(wo.json.code, 'web_unavailable');
  assert.equal(wrongOrigin.calls.getSession.length, 0);

  const noFlag = await listening(
    await boot({ origin: fixedOrigin, options: options('u1', { webV1LocalFixedIdentity: undefined }) }),
  );
  const nf = await post(noFlag);
  assert.equal(nf.status, 503, 'custom resolver without flag');
  assert.equal(nf.json.code, 'web_unavailable');
  assert.equal(nf.headers[MARKER], '1');
  assert.equal(noFlag.calls.getSession.length, 0);

  const before = resolverCalls;
  const invalid = await post(good, { origin: 'https://evil.example.test' });
  assert.equal(invalid.status, 403);
  assert.equal(resolverCalls, before, 'custom identity cannot bypass the Origin guard');
});

test('local-fixed mode: non-loopback socket refused 403 before any handler (injected request)', async () => {
  const identity = { requireUser: async () => userOf() };
  const ctx = await boot({
    origin: WEB_V1_LOCAL_FIXED_ORIGIN,
    options: { identity, webOwnerHmacSecret: SECRET, webV1LocalFixedIdentity: true },
  });
  const express = ctx.app.getHttpAdapter().getInstance();
  const layer = express.router.stack.find((l) => String(l.handle).includes('web_unavailable'));
  assert.ok(layer);
  const attempt = (remoteAddress) => {
    const rawHeaders = ['Cookie', COOKIE, 'X-Offscreen-Owner', tagFor()];
    const request = {
      method: 'GET',
      originalUrl: '/api/web/v1/stories',
      url: '/api/web/v1/stories',
      rawHeaders,
      headers: { cookie: COOKIE, 'x-offscreen-owner': tagFor() },
      socket: { remoteAddress },
    };
    const out = { headers: {}, nexted: false };
    const response = {
      setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; },
      status(code) { out.status = code; return this; },
      json(b) { out.body = b; return this; },
    };
    layer.handle(request, response, () => { out.nexted = true; });
    return { request, out };
  };
  for (const addr of ['203.0.113.9', '10.0.0.5', '::ffff:10.0.0.5', undefined, '']) {
    const { out, request } = attempt(addr);
    assert.equal(out.status, 403, String(addr));
    assert.deepEqual(out.body, { code: 'web_forbidden' });
    assert.equal(out.headers[MARKER], '1');
    assert.equal(out.nexted, false);
    assert.equal(request.url, '/api/web/v1/stories', 'no rewrite on refusal');
  }
  for (const addr of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    const { out, request } = attempt(addr);
    assert.equal(out.nexted, true, addr);
    assert.equal(request.url, '/api/stories');
  }
  assert.equal(ctx.calls.getSession.length, 0);
});
