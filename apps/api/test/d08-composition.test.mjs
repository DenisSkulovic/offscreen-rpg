/* global Buffer, process, Response, setTimeout */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { Logger } from '@nestjs/common';
import { createApp } from '../dist/src/app.js';
import { D08_DRAIN } from '../dist/src/bootstrap/api-providers.js';
import { startApiWithCustody } from '../dist/src/bootstrap/startup-custody.js';
import { FixtureLane } from '../dist/src/application/http/request-lane.js';
import { derivePlayerOwnerTag } from '../dist/src/modules/auth/web-owner-tag.js';

Logger.overrideLogger(false);

const SECRET = 'd08-composition-test-signing-secret-not-real';
const ALPHA = 'account-alpha';
const BETA = 'account-beta';
const ORIGIN = 'http://127.0.0.1:4101';
const COOKIE_NAME = 'dev-1.session_token';
const BINDING = Object.freeze({
  slotId: 'dev-1',
  namespace: 'offscreen-dev-1',
  origin: ORIGIN,
  cookieName: COOKIE_NAME,
  alphaAccountId: ALPHA,
  betaAccountId: BETA,
});
const BASE = '/api/application/v1/fixtures';
const OWNER = 'x-offscreen-owner';
const MARKER = 'x-offscreen-web-protocol';

const sessions = {
  tokA: { user: ALPHA, id: 'sA' },
  tokB: { user: BETA, id: 'sB' },
  tokC: { user: 'someone-else', id: 'sC' },
};
const tagOf = (token) =>
  derivePlayerOwnerTag(SECRET, {
    userId: sessions[token].user,
    sessionId: sessions[token].id,
  });
const cookieOf = (token) => `${COOKIE_NAME}=${token}`;

// ---- diagnostics capture (runtime log goes to stderr) -------------------

let sink = null;
const realWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = (chunk, ...rest) => {
  if (sink) {
    try {
      const line = JSON.parse(String(chunk));
      if (typeof line.event === 'string' && line.event.startsWith('api.d08.')) {
        sink.push(
          line.event === 'api.d08.drain_started'
            ? `log:drain_started:${line.correlation?.occupied}`
            : line.event === 'api.d08.database_close_begin'
              ? `log:db_close_begin:${line.correlation?.path}`
              : `log:${line.event.slice('api.d08.'.length)}`,
        );
      }
    } catch {
      /* not a structured line */
    }
  }
  return realWrite(chunk, ...rest);
};
test.after(() => {
  process.stderr.write = realWrite;
});

// ---- fakes --------------------------------------------------------------

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const until = async (fn, label = 'condition') => {
  for (let i = 0; i < 400; i += 1) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`timed out waiting for ${label}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeAuth(events) {
  const calls = { getSession: [], handler: [] };
  const state = { gate: null };
  const auth = {
    api: {
      async getSession(args) {
        const cookie = args.headers.get('cookie') ?? '';
        calls.getSession.push(cookie);
        events?.push('getSession.start');
        try {
          if (state.gate) await state.gate.promise;
        } finally {
          events?.push('getSession.settled');
        }
        const token = cookie.slice(cookie.indexOf('=') + 1);
        const s = sessions[token];
        const body = s
          ? {
              user: {
                id: s.user,
                name: `n ${s.user}`,
                email: `${s.user}@x.test`,
              },
              session: { id: s.id },
            }
          : null;
        return args.asResponse ? Response.json(body, { status: 200 }) : body;
      },
      async signOut() {
        throw new Error('not expected');
      },
    },
    handler: async (request) => {
      calls.handler.push(new globalThis.URL(request.url).pathname);
      return new Response('native-auth-handled', { status: 200 });
    },
  };
  return { auth, calls, state };
}

function fakeDb(events) {
  const db = {
    closes: 0,
    async close() {
      db.closes += 1;
      events?.push('db.close');
    },
  };
  return db;
}

const apps = [];
test.after(async () => {
  for (const app of apps) await app.close().catch(() => {});
});

async function boot({ enabled, events, options = {}, listen = true } = {}) {
  const log = events ?? [];
  sink = log;
  const fa = fakeAuth(log);
  const db = fakeDb(log);
  let lane;
  const app = await createApp(db, fa.auth, ORIGIN, {
    storyUpdateHub: null,
    storyAuthority: { mode: 'embedded' },
    webOwnerHmacSecret: SECRET,
    ...(enabled
      ? {
          d08Binding: BINDING,
          onD08Lane: (l) => {
            lane = l;
          },
        }
      : {}),
    ...options,
  });
  apps.push(app);
  const ctx = { app, db, lane, events: log, ...fa };
  if (listen) {
    await app.listen(0, '127.0.0.1');
    ctx.port = app.getHttpServer().address().port;
  }
  return ctx;
}

function send(ctx, method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: ctx.port,
        method,
        path,
        headers,
        agent: false,
      },
      (response) => {
        const chunks = [];
        response.on('data', (c) => chunks.push(c));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            /* not json */
          }
          resolve({
            status: response.statusCode,
            headers: response.headers,
            text,
            json,
          });
        });
      },
    );
    request.on('error', reject);
    if (body !== undefined) request.write(body);
    request.end();
  });
}

const getHeaders = (token, extra = {}) => ({
  cookie: cookieOf(token),
  [OWNER]: tagOf(token),
  ...extra,
});
const get = (ctx, route, token, extra) =>
  send(ctx, 'GET', `${BASE}/${route}`, { headers: getHeaders(token, extra) });
const postHeaders = (token, extra = {}) => ({
  cookie: cookieOf(token),
  [OWNER]: tagOf(token),
  origin: ORIGIN,
  'content-type': 'application/json',
  ...extra,
});
const compute = (ctx, token, body, extra) =>
  send(ctx, 'POST', `${BASE}/compute`, {
    headers: postHeaders(token, extra),
    body,
  });

/** Raw socket exchange; resolves with everything received until close. */
function raw(ctx, bytes, { waitMs = 0, end = false } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(ctx.port, '127.0.0.1');
    const chunks = [];
    socket.on('data', (c) => chunks.push(c));
    socket.on('error', reject);
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('latin1');
      resolve({
        text,
        status: Number(/^HTTP\/1\.1 (\d{3})/.exec(text)?.[1] ?? 0),
      });
    });
    socket.on('connect', () => {
      socket.write(bytes);
      if (end) socket.end();
      else
        setTimeout(() => {
          socket.destroy();
        }, waitMs || 1500);
    });
  });
}

// ---- disabled build -----------------------------------------------------

test('disabled build composes no lane, module or D08_DRAIN and refuses the namespace before legacy', async () => {
  const ctx = await boot({ enabled: false });
  assert.equal(ctx.lane, undefined);
  assert.throws(() => ctx.app.get(FixtureLane, { strict: false }));
  assert.throws(() => ctx.app.get(D08_DRAIN, { strict: false }));
  const targets = [
    [`GET`, `${BASE}/alpha`],
    [`GET`, `${BASE}/beta`],
    [`POST`, `${BASE}/compute`],
    [`GET`, `/API/application/v1/fixtures/alpha`],
    [`GET`, `${BASE}/alpha/`],
    [`GET`, `${BASE}/alpha?x=1`],
    [`GET`, `/api/%61pplication/v1/fixtures/alpha`],
    [`GET`, `/api/application/v1/fixtures/unknown`],
    [`HEAD`, `${BASE}/alpha`],
    [`OPTIONS`, `${BASE}/alpha`],
  ];
  for (const [method, path] of targets) {
    const res = await send(ctx, method, path, {
      headers: method === 'POST' ? postHeaders('tokA') : getHeaders('tokA'),
      body: method === 'POST' ? '{"left":1,"right":2}' : undefined,
    });
    assert.equal(res.status, 404, `${method} ${path}`);
    if (method !== 'HEAD') assert.equal(res.json?.code, 'web_not_found', path);
  }
  assert.equal(
    ctx.calls.getSession.length,
    0,
    'no native call for a refused namespace',
  );
  assert.equal(ctx.calls.handler.length, 0);
});

test('disabled build leaves legacy auth, parser and Foundation untouched', async () => {
  const ctx = await boot({ enabled: false });
  const auth = await send(ctx, 'GET', '/api/auth/anything');
  assert.equal(auth.status, 200);
  assert.equal(auth.text, 'native-auth-handled');
  assert.deepEqual(ctx.calls.handler, ['/api/auth/anything']);
  const oversize = await send(ctx, 'POST', '/api/web/v1/session/refresh', {
    headers: postHeaders('tokA'),
    body: JSON.stringify({ pad: 'x'.repeat(70 * 1024) }),
  });
  assert.equal(oversize.status, 413, 'legacy 64kb parser still applies');
  const refresh = await send(ctx, 'POST', '/api/web/v1/session/refresh', {
    headers: postHeaders('tokA'),
    body: '{}',
  });
  assert.equal(refresh.status, 200);
  assert.equal(refresh.headers[MARKER], '1');
});

// ---- enabled: static cross-checks --------------------------------------

test('enabled build requires binding and refuses each static cross-check before any resource', async () => {
  const refusals = {
    identity: { identity: {} },
    optionalExtension: { optionalExtension: {} },
    webV1LocalFixedIdentity: { webV1LocalFixedIdentity: true },
    missingSecret: { webOwnerHmacSecret: undefined },
    emptySecret: { webOwnerHmacSecret: '' },
  };
  for (const [name, extra] of Object.entries(refusals)) {
    let notified = false;
    const db = fakeDb();
    await assert.rejects(
      createApp(db, fakeAuth().auth, ORIGIN, {
        storyUpdateHub: null,
        storyAuthority: { mode: 'embedded' },
        webOwnerHmacSecret: SECRET,
        d08Binding: BINDING,
        onD08Lane: () => {
          notified = true;
        },
        ...extra,
      }),
      /Invalid D08 API composition options/,
      name,
    );
    assert.equal(notified, false, `${name}: no lane before refusal`);
    assert.equal(db.closes, 0);
  }
  let notified = false;
  await assert.rejects(
    createApp(fakeDb(), fakeAuth().auth, 'http://127.0.0.1:4999', {
      storyUpdateHub: null,
      storyAuthority: { mode: 'embedded' },
      webOwnerHmacSecret: SECRET,
      d08Binding: BINDING,
      onD08Lane: () => {
        notified = true;
      },
    }),
    /Invalid D08 API composition options/,
    'origin mismatch',
  );
  assert.equal(notified, false);
});

// ---- enabled: routes, accounts, negatives ------------------------------

test('enabled: both accounts, developer denial and no effect through alias/head/options/conditionals', async () => {
  const ctx = await boot({ enabled: true });
  assert.ok(ctx.lane instanceof FixtureLane);
  assert.strictEqual(ctx.app.get(FixtureLane, { strict: false }), ctx.lane);
  assert.equal(typeof ctx.app.get(D08_DRAIN, { strict: false }), 'function');

  const a = await get(ctx, 'alpha', 'tokA');
  assert.equal(a.status, 200);
  assert.deepEqual(a.json, { fixtureId: 'alpha', label: 'Alpha fixture' });
  assert.equal(a.headers[OWNER], tagOf('tokA'));
  assert.equal(a.headers[MARKER], '1');
  assert.equal(a.headers.etag, undefined);
  const b = await get(ctx, 'beta', 'tokB');
  assert.equal(b.status, 200);
  assert.deepEqual(b.json, { fixtureId: 'beta', label: 'Beta fixture' });
  // Cross-account: no leak of the other fixture.
  assert.equal((await get(ctx, 'beta', 'tokA')).status, 404);
  assert.equal((await get(ctx, 'alpha', 'tokB')).status, 404);
  assert.equal((await get(ctx, 'alpha', 'tokC')).status, 404);

  const sum = await compute(ctx, 'tokA', '{"left":2,"right":3}');
  assert.equal(sum.status, 200);
  assert.deepEqual(sum.json, { sum: 5 });
  // Developer (beta) denial and malformed/oversize body.
  const denied = await compute(ctx, 'tokB', '{"left":2,"right":3}');
  assert.equal(denied.status, 403);
  assert.equal(denied.json.code, 'web_forbidden');
  assert.equal(denied.headers[OWNER], undefined);
  assert.equal(
    (await compute(ctx, 'tokA', '{"left":2, "right":3}')).status,
    400,
  );
  assert.equal(
    (await compute(ctx, 'tokA', '{"left":01,"right":3}')).status,
    400,
  );
  const big = await compute(
    ctx,
    'tokA',
    JSON.stringify({ left: 1, right: 2, pad: 'x'.repeat(2000) }),
  );
  assert.equal(big.status, 413);

  // Conditionals never produce 304 and never change the effect.
  const cond = await get(ctx, 'alpha', 'tokA', {
    'if-none-match': '*',
    'if-modified-since': 'Wed, 21 Oct 2037 07:28:00 GMT',
  });
  assert.equal(cond.status, 200);

  const before = ctx.calls.getSession.length;
  const refused = [
    ['HEAD', `${BASE}/alpha`],
    ['OPTIONS', `${BASE}/alpha`],
    ['GET', `${BASE}/alpha/`],
    ['GET', `/API/application/v1/fixtures/alpha`],
    ['GET', `/api/application%2fv1/fixtures/alpha`],
    ['GET', `/api/application/v1/fixtures//alpha`],
    ['GET', `/api/application/v1/fixtures/compute`],
    ['POST', `${BASE}/alpha`],
    ['PUT', `${BASE}/compute`],
    ['GET', `/api/application/v1/fixtures/other`],
  ];
  for (const [method, path] of refused) {
    const res = await send(ctx, method, path, {
      headers:
        method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
          ? getHeaders('tokA')
          : postHeaders('tokA'),
      body:
        method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
          ? undefined
          : '{"left":1,"right":2}',
    });
    assert.ok(
      [400, 404, 405].includes(res.status),
      `${method} ${path} -> ${res.status}`,
    );
    assert.notEqual(res.status, 304);
  }
  assert.equal(
    ctx.calls.getSession.length,
    before,
    'refused variants never reach native auth',
  );
  assert.equal(ctx.lane.snapshot().state, 'idle');
});

test('enabled: gate refusals (credentials, owner, origin, framing) precede any native call', async () => {
  const ctx = await boot({ enabled: true });
  const n = () => ctx.calls.getSession.length;
  assert.equal(
    (
      await send(ctx, 'GET', `${BASE}/alpha`, {
        headers: { [OWNER]: tagOf('tokA') },
      })
    ).status,
    401,
  );
  assert.equal(n(), 0);
  assert.equal(
    (
      await send(ctx, 'GET', `${BASE}/alpha`, {
        headers: { cookie: cookieOf('tokA') },
      })
    ).status,
    428,
  );
  assert.equal(
    (
      await send(ctx, 'GET', `${BASE}/alpha`, {
        headers: { cookie: cookieOf('tokA'), [OWNER]: 'bad' },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await send(ctx, 'GET', `${BASE}/alpha`, {
        headers: getHeaders('tokA', { authorization: 'Bearer x' }),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await send(ctx, 'GET', `${BASE}/alpha`, {
        headers: getHeaders('tokA', { 'x-offscreen-user': 'u' }),
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await compute(ctx, 'tokA', '{"left":1,"right":2}', {
        origin: 'http://evil.test',
      })
    ).status,
    403,
  );
  assert.equal(n(), 0, 'refusals never reached native auth');
  // Wrong owner tag: native runs once, then 409.
  const changed = await send(ctx, 'GET', `${BASE}/alpha`, {
    headers: { cookie: cookieOf('tokA'), [OWNER]: tagOf('tokB') },
  });
  assert.equal(changed.status, 409);
  assert.equal(n(), 1);
  assert.equal(changed.headers[OWNER], undefined);
  // Raw malformed framing (obs-fold / bad target) and oversize POST.
  const trace = await raw(
    ctx,
    `GET ${BASE}\\alpha HTTP/1.1\r\nHost: x\r\ncookie: ${cookieOf('tokA')}\r\n${OWNER}: ${tagOf('tokA')}\r\n\r\n`,
    { end: true },
  );
  assert.ok(
    [400, 404].includes(trace.status),
    `backslash target -> ${trace.status}`,
  );
  const oversize = await raw(
    ctx,
    `POST ${BASE}/compute HTTP/1.1\r\nHost: x\r\ncookie: ${cookieOf('tokA')}\r\n${OWNER}: ${tagOf('tokA')}\r\norigin: ${ORIGIN}\r\ncontent-type: application/json\r\ncontent-length: 100000\r\n\r\n${'x'.repeat(1500)}`,
    { waitMs: 800 },
  );
  assert.equal(oversize.status, 413);
  assert.equal(n(), 1, 'oversize body never reached native auth');
  await until(
    () => ctx.lane.snapshot().state === 'idle',
    'lane idle after oversize',
  );
});

test('enabled: legacy auth, alias, parser and Foundation are unaffected', async () => {
  const off = await boot({ enabled: false });
  const on = await boot({ enabled: true });
  const auth = await send(on, 'GET', '/api/auth/anything');
  assert.equal(auth.text, 'native-auth-handled');
  assert.deepEqual(on.calls.handler, ['/api/auth/anything']);
  const oversize = await send(on, 'POST', '/api/web/v1/session/refresh', {
    headers: postHeaders('tokA'),
    body: JSON.stringify({ pad: 'x'.repeat(70 * 1024) }),
  });
  assert.equal(oversize.status, 413);
  const refresh = await send(on, 'POST', '/api/web/v1/session/refresh', {
    headers: postHeaders('tokA'),
    body: '{}',
  });
  assert.equal(refresh.status, 200);
  assert.deepEqual(refresh.json, {
    id: ALPHA,
    name: `n ${ALPHA}`,
    email: `${ALPHA}@x.test`,
  });
  const unknown = await send(on, 'GET', '/api/web/v1/stories', {
    headers: { cookie: cookieOf('tokA') },
  });
  assert.equal(unknown.status, 428);
  const [h1, h2] = [
    await send(off, 'GET', '/api/health/startup'),
    await send(on, 'GET', '/api/health/startup'),
  ];
  assert.equal(
    h1.status,
    h2.status,
    'Foundation behaves the same enabled and disabled',
  );
});

// ---- custody: busy, loss, late settlement -------------------------------

test('enabled: busy refusal, client loss and late settlement keep capacity until the real chain settles', async () => {
  const ctx = await boot({ enabled: true });
  ctx.state.gate = deferred();
  const first = new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: ctx.port,
        path: `${BASE}/alpha`,
        headers: getHeaders('tokA'),
        agent: false,
      },
      (res) => res.resume(),
    );
    req.on('error', () => resolve('lost'));
    req.end();
    ctx.firstReq = req;
  });
  await until(() => ctx.calls.getSession.length === 1, 'first lookup started');
  assert.equal(ctx.lane.snapshot().state, 'busy');
  const busy = await get(ctx, 'beta', 'tokB');
  assert.equal(busy.status, 429);
  assert.equal(
    ctx.calls.getSession.length,
    1,
    'busy refusal never starts native work',
  );
  // Client loss: socket gone, lookup still pending, capacity still held.
  ctx.firstReq.destroy();
  await first;
  await sleep(50);
  assert.equal(
    ctx.lane.snapshot().state,
    'busy',
    'loss does not release capacity',
  );
  assert.equal((await get(ctx, 'beta', 'tokB')).status, 429);
  ctx.state.gate.resolve();
  await until(
    () => ctx.lane.snapshot().state === 'idle',
    'release after settlement',
  );
  ctx.state.gate = null;
  assert.equal((await get(ctx, 'alpha', 'tokA')).status, 200);
});

// ---- drain ordering -----------------------------------------------------

test('Nest close: DB closes only after the started lane work settled, drain markers precede', async () => {
  const events = [];
  const ctx = await boot({ enabled: true, events });
  ctx.state.gate = deferred();
  const inflight = get(ctx, 'alpha', 'tokA');
  await until(() => ctx.calls.getSession.length === 1, 'lookup started');
  const closing = ctx.app.close();
  const res = await inflight;
  assert.equal(res.status, 503, 'drain refuses the open request safely');
  await sleep(100);
  assert.equal(ctx.db.closes, 0, 'DB stays open while lane work is unsettled');
  assert.ok(ctx.lane.snapshot().draining);
  ctx.state.gate.resolve();
  await closing;
  assert.equal(ctx.db.closes, 1);
  const order = events.filter((e) =>
    [
      'getSession.settled',
      'db.close',
      'log:drain_started:yes',
      'log:drain_settled',
      'log:db_close_begin:nest',
    ].includes(e),
  );
  assert.deepEqual(order, [
    'log:drain_started:yes',
    'getSession.settled',
    'log:drain_settled',
    'log:db_close_begin:nest',
    'db.close',
  ]);
});

test('Nest close with an idle lane: drain still precedes the DB close', async () => {
  const events = [];
  const ctx = await boot({ enabled: true, events });
  await ctx.app.close();
  const order = events.filter((e) => e.startsWith('log:') || e === 'db.close');
  assert.deepEqual(order, [
    'log:drain_started:no',
    'log:drain_settled',
    'log:db_close_begin:nest',
    'db.close',
  ]);
});

test('Nest close: a drain failure leaves the pool open', async () => {
  const events = [];
  const ctx = await boot({ enabled: true, events });
  ctx.lane.drain = () => Promise.reject(new Error('drain failed'));
  await ctx.app.close().catch(() => {});
  assert.equal(ctx.db.closes, 0);
  assert.ok(!events.includes('log:db_close_begin:nest'));
});

test('disabled close is unchanged: no D08 markers, DB closes', async () => {
  const events = [];
  const ctx = await boot({ enabled: false, events });
  await ctx.app.close();
  assert.equal(ctx.db.closes, 1);
  assert.deepEqual(
    events.filter((e) => e.startsWith('log:')),
    [],
  );
});

function custodyOptions(
  events,
  ctxBox,
  { appCloseThrows = false, guardFails = false } = {},
) {
  const db = fakeDb(events);
  const reports = [];
  return {
    db,
    reports,
    options: {
      database: db,
      createCache: async () => ({
        close: async () => void events.push('cache.close'),
      }),
      createApp: async () => {
        const ctx = await boot({ enabled: true, events, listen: true });
        // The root owns its own fake DB; custody's db is the one under test.
        ctxBox.ctx = ctx;
        if (!appCloseThrows) return ctx.app;
        return {
          close: async () => {
            events.push('app.close');
            throw new Error('app close failed');
          },
        };
      },
      listen: async () => {
        ctxBox.ctx.state.gate = deferred();
        // Start in-flight lane work, then fail startup.
        ctxBox.inflight = get(ctxBox.ctx, 'alpha', 'tokA').catch(() => null);
        await until(
          () => ctxBox.ctx.calls.getSession.length === 1,
          'lookup started',
        );
        throw new Error('listen failed');
      },
      beforeDatabaseClose: async () => {
        if (guardFails) {
          await ctxBox.ctx.lane.drain().catch(() => {});
          throw new Error('guard failed');
        }
        await ctxBox.ctx.lane.drain();
        events.push('guard.drained');
      },
      reportCleanup: (resource, error) => reports.push([resource, error]),
    },
  };
}

test('startup fallback: database closes only after the lane drain, even when app.close fails', async () => {
  const events = [];
  const box = {};
  const { options, db, reports } = custodyOptions(events, box, {
    appCloseThrows: true,
  });
  const started = startApiWithCustody(options);
  const settled = started.then(
    () => 'resolved',
    (e) => e,
  );
  await until(
    () => events.includes('app.close') && events.includes('cache.close'),
    'app/cache closed',
  );
  await sleep(100);
  assert.equal(db.closes, 0, 'DB not closed while lane work is unsettled');
  box.ctx.state.gate.resolve();
  const error = await settled;
  assert.equal(error.message, 'listen failed');
  assert.equal(db.closes, 1);
  assert.deepEqual(
    reports.map(([r]) => r),
    ['app'],
  );
  const order = events.filter((e) =>
    ['getSession.settled', 'guard.drained', 'db.close'].includes(e),
  );
  // Root fake DB close events share the log; custody's db is the last close.
  assert.ok(
    order.indexOf('getSession.settled') < order.lastIndexOf('db.close'),
  );
  assert.ok(order.indexOf('guard.drained') < order.lastIndexOf('db.close'));
  await box.inflight;
});

test('startup fallback: a failing drain guard leaves the database open and keeps the original error', async () => {
  const events = [];
  const box = {};
  const { options, db, reports } = custodyOptions(events, box, {
    appCloseThrows: true,
    guardFails: true,
  });
  const settled = startApiWithCustody(options).then(
    () => 'resolved',
    (e) => e,
  );
  await until(() => events.includes('cache.close'), 'cache closed');
  box.ctx.state.gate.resolve();
  const error = await settled;
  assert.equal(error.message, 'listen failed');
  assert.equal(db.closes, 0, 'pool stays open');
  assert.deepEqual(
    reports.map(([r]) => r),
    ['app', 'database'],
  );
  await box.inflight;
});

test('construction failure drains the already-created lane before any resource closes', async () => {
  const events = [];
  sink = events;
  let lane;
  const options = {
    storyUpdateHub: null,
    webOwnerHmacSecret: SECRET,
    d08Binding: BINDING,
    onD08Lane: (l) => {
      lane = l;
    },
    get storyAuthority() {
      throw new Error('construction failure');
    },
  };
  const db = fakeDb(events);
  const result = await startApiWithCustody({
    database: db,
    createCache: async () => ({ close: async () => {} }),
    createApp: () => createApp(db, fakeAuth(events).auth, ORIGIN, options),
    listen: async () => {},
    beforeDatabaseClose: () => lane?.drain() ?? Promise.resolve(),
    reportCleanup: () => {},
  }).then(
    () => 'resolved',
    (e) => e,
  );
  assert.equal(result.message, 'construction failure');
  assert.ok(lane instanceof FixtureLane);
  assert.deepEqual(lane.snapshot(), { draining: true, state: 'idle' });
  assert.equal(db.closes, 1, 'database closed by custody, after the drain');
  const order = events.filter((e) => e.startsWith('log:') || e === 'db.close');
  assert.deepEqual(order, [
    'log:drain_started:no',
    'log:drain_settled',
    'db.close',
  ]);
});
