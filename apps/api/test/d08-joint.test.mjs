/* global Buffer, process, Response, setTimeout, URL */
/**
 * D08-E1-11 T01 (API half): joined compiled-composition SOURCE proof.
 * Real compiled createApp + Nest/Express + actual HTTP on port 0, fake native getSession that
 * records detached headers, fake DB with close spy. No real DB, no slot, no native ingress/C2 (A4).
 *
 * Installed pins verified by the 'installed pins' test below (resolved from apps/api):
 *   Node 24.19.0 (>=24 enforced exact by test), @nestjs/common|core|platform-express 12.0.3,
 *   express 5.2.1, better-auth 1.7.5, pg 8.23.0, next 16.3.5 (apps/web).
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { createApp } from '../dist/src/app.js';
import { D08_DRAIN } from '../dist/src/bootstrap/api-providers.js';
import { FixtureLane } from '../dist/src/application/http/request-lane.js';
import {
  derivePlayerOwnerTag,
  deriveStaffOwnerTag,
} from '../dist/src/modules/auth/web-owner-tag.js';

Logger.overrideLogger(false);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const API_ROOT = path.resolve(HERE, '..');
const SECRET = 'd08-joint-test-signing-secret-not-real';
const ORIGIN = 'http://127.0.0.1:3100';
const COOKIE_NAME = 'dev-1.session_token';
const BINDING = Object.freeze({
  slotId: 'dev-1',
  namespace: 'offscreen-dev-1',
  origin: ORIGIN,
  cookieName: COOKIE_NAME,
  alphaAccountId: 'account-alpha',
  betaAccountId: 'account-beta',
});
const BASE = '/api/application/v1/fixtures';
const OWNER = 'x-offscreen-owner';
const MARKER = 'x-offscreen-web-protocol';

// A1/A2 are two sessions of account A, B1 is account B.
const sessions = {
  A1: { user: 'account-alpha', id: 'sA1' },
  A2: { user: 'account-alpha', id: 'sA2' },
  B1: { user: 'account-beta', id: 'sB1' },
  X: { user: 'someone-else', id: 'sX' },
};
const tagOf = (t) =>
  derivePlayerOwnerTag(SECRET, {
    userId: sessions[t].user,
    sessionId: sessions[t].id,
  });
const cookieOf = (t) => `${COOKIE_NAME}=${t}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, label) => {
  for (let i = 0; i < 400; i += 1) {
    if (fn()) return;
    await sleep(10);
  }
  assert.fail(`timed out waiting for ${label}`);
};
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

// ---- installed pins ------------------------------------------------------

function pinOf(req, name) {
  let dir = path.dirname(req.resolve(name));
  for (;;) {
    const file = path.join(dir, 'package.json');
    if (existsSync(file)) {
      const pkg = JSON.parse(readFileSync(file, 'utf8'));
      if (pkg.name === name) return pkg.version;
    }
    const up = path.dirname(dir);
    assert.notEqual(up, dir, `package.json for ${name} not found`);
    dir = up;
  }
}

test('installed pins match the planned construction pins', () => {
  assert.equal(process.versions.node, '24.19.0');
  const api = createRequire(path.join(API_ROOT, 'package.json'));
  const pins = {
    '@nestjs/common': '12.0.3',
    '@nestjs/core': '12.0.3',
    '@nestjs/platform-express': '12.0.3',
    express: '5.2.1',
    'better-auth': '1.7.5',
    pg: '8.23.0',
  };
  for (const [name, version] of Object.entries(pins)) {
    assert.equal(pinOf(api, name), version, name);
  }
  const web = createRequire(path.join(API_ROOT, '../web/package.json'));
  assert.equal(pinOf(web, 'next'), '16.3.5');
});

// ---- helpers -------------------------------------------------------------

function fakeAuth(events) {
  const calls = { getSession: [], handler: [] };
  const state = { gate: null };
  const auth = {
    api: {
      async getSession(args) {
        const cookie = args.headers.get('cookie') ?? '';
        calls.getSession.push({
          cookie,
          headerNames: [...args.headers.keys()].sort(),
        });
        events?.push('getSession.start');
        try {
          if (state.gate) await state.gate.promise;
        } finally {
          events?.push('getSession.settled');
        }
        const s = sessions[cookie.slice(cookie.indexOf('=') + 1)];
        const body = s
          ? {
              user: { id: s.user, name: s.user, email: `${s.user}@x.test` },
              session: { id: s.id },
            }
          : null;
        return args.asResponse ? Response.json(body, { status: 200 }) : body;
      },
      async signOut() {
        throw new Error('not expected');
      },
    },
    handler: async () => new Response('native-auth-handled', { status: 200 }),
  };
  return { auth, calls, state };
}

const apps = [];
test.after(async () => {
  for (const app of apps) await app.close().catch(() => {});
});

async function boot({ enabled = true, events } = {}) {
  const fa = fakeAuth(events);
  const db = {
    closes: 0,
    async close() {
      db.closes += 1;
      events?.push('db.close');
    },
  };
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
  });
  apps.push(app);
  await app.listen(0, '127.0.0.1');
  return { app, db, lane, port: app.getHttpServer().address().port, ...fa };
}

function send(ctx, method, target, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: ctx.port,
        method,
        path: target,
        headers,
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const bytes = Buffer.concat(chunks);
          let json;
          try {
            json = JSON.parse(bytes.toString('utf8'));
          } catch {
            /* not json */
          }
          resolve({
            status: res.statusCode,
            headers: res.headers,
            bytes,
            json,
          });
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const getH = (t, extra = {}) => ({
  cookie: cookieOf(t),
  [OWNER]: tagOf(t),
  ...extra,
});
const get = (ctx, route, t, extra) =>
  send(ctx, 'GET', `${BASE}/${route}`, { headers: getH(t, extra) });
const postH = (t, extra = {}) => ({
  ...getH(t),
  origin: ORIGIN,
  'content-type': 'application/json',
  ...extra,
});
const compute = (ctx, t, body, extra) =>
  send(ctx, 'POST', `${BASE}/compute`, { headers: postH(t, extra), body });

function raw(ctx, bytes, { end = false, waitMs = 600, then, done } = {}) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(ctx.port, '127.0.0.1');
    const chunks = [];
    socket.on('data', (c) => {
      chunks.push(c);
      if (done?.(Buffer.concat(chunks).toString('latin1'))) socket.destroy();
    });
    socket.on('error', reject);
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('latin1');
      resolve({
        text,
        status: Number(/^HTTP\/1\.1 (\d{3})/.exec(text)?.[1] ?? 0),
        statuses: [...text.matchAll(/HTTP\/1\.1 (\d{3})/g)].map((m) =>
          Number(m[1]),
        ),
      });
    });
    socket.on('connect', () => {
      socket.write(bytes);
      if (then) void then(socket);
      if (end) socket.end();
      else setTimeout(() => socket.destroy(), waitMs);
    });
  });
}

const rawGet = (t, extraLines = '') =>
  `GET ${BASE}/alpha HTTP/1.1\r\nHost: x\r\ncookie: ${cookieOf(t)}\r\n${OWNER}: ${tagOf(t)}\r\n${extraLines}\r\n`;
const rawPost = (t, body, lines = `content-length: ${body.length}\r\n`) =>
  `POST ${BASE}/compute HTTP/1.1\r\nHost: x\r\ncookie: ${cookieOf(t)}\r\n${OWNER}: ${tagOf(t)}\r\norigin: ${ORIGIN}\r\ncontent-type: application/json\r\n${lines}\r\n${body}`;

// ---- positive A/B/compute, reciprocal denial, no developer grant ----------

test('A1, A2 and B positives, reciprocal denial and compute are exact; legacy namespace untouched', async () => {
  const ctx = await boot();
  assert.ok(ctx.lane instanceof FixtureLane);
  assert.equal(typeof ctx.app.get(D08_DRAIN, { strict: false }), 'function');

  for (const t of ['A1', 'A2']) {
    const r = await get(ctx, 'alpha', t);
    assert.equal(r.status, 200, t);
    assert.deepEqual(r.json, { fixtureId: 'alpha', label: 'Alpha fixture' });
    assert.equal(r.headers[OWNER], tagOf(t));
    assert.equal(r.headers[MARKER], '1');
    assert.equal(r.headers['content-type'], 'application/json; charset=utf-8');
  }
  const b = await get(ctx, 'beta', 'B1');
  assert.equal(b.status, 200);
  assert.deepEqual(b.json, { fixtureId: 'beta', label: 'Beta fixture' });
  // Reciprocal denial: no leak across accounts, unrelated account never granted.
  assert.equal((await get(ctx, 'beta', 'A1')).status, 404);
  assert.equal((await get(ctx, 'alpha', 'B1')).status, 404);
  assert.equal((await get(ctx, 'alpha', 'X')).status, 404);
  // Positive compute for A; developer (B) and other account cannot compute.
  const sum = await compute(ctx, 'A1', '{"left":2,"right":3}');
  assert.equal(sum.status, 200);
  assert.deepEqual(sum.json, { sum: 5 });
  for (const t of ['B1', 'X']) {
    const d = await compute(ctx, t, '{"left":2,"right":3}');
    assert.equal(d.status, 403, `${t} compute`);
    assert.equal(d.headers[OWNER], undefined);
  }
  // Native lookups see only the detached cookie header, never the owner header.
  for (const c of ctx.calls.getSession) {
    assert.ok(c.headerNames.includes('cookie'));
    assert.ok(
      c.headerNames.every(
        (h) => h === 'cookie' || h === 'x-offscreen-client-ip',
      ),
      `detached native headers ${c.headerNames}`,
    );
  }
  assert.equal(ctx.lane.snapshot().state, 'idle');
});

test('valid staff tag or wrong-session tag grants nothing and native proof still runs once', async () => {
  const ctx = await boot();
  const staff = deriveStaffOwnerTag(SECRET, {
    authUserId: 'account-alpha',
    authSessionId: 'sA1',
    adminSessionId: 'adm',
    staffPrincipalId: 'sp',
    accessEpoch: 1,
  });
  const before = ctx.calls.getSession.length;
  const res = await send(ctx, 'GET', `${BASE}/alpha`, {
    headers: { cookie: cookieOf('A1'), [OWNER]: staff },
  });
  assert.ok([400, 409].includes(res.status), `staff tag -> ${res.status}`);
  assert.equal(res.headers[OWNER], undefined);
  assert.ok(ctx.calls.getSession.length - before <= 1);
  // Tag of a different session of the same account does not admit this session.
  const wrong = await send(ctx, 'GET', `${BASE}/alpha`, {
    headers: { cookie: cookieOf('A1'), [OWNER]: tagOf('A2') },
  });
  assert.equal(wrong.status, 409);
  assert.equal(wrong.headers[OWNER], undefined);
  // Developer (B) with the compute POST and a staff tag: no developer grant either.
  const dev = await compute(ctx, 'B1', '{"left":1,"right":1}', {
    [OWNER]: staff,
  });
  assert.notEqual(dev.status, 200);
});

// ---- conditional / framing / delayed / disconnect -------------------------

test('conditional GET is an ordinary exact 200 with the same bytes as the unconditional GET', async () => {
  const ctx = await boot();
  const plain = await get(ctx, 'alpha', 'A1');
  const cond = await get(ctx, 'alpha', 'A1', {
    'if-none-match': '*',
    'if-modified-since': 'Wed, 21 Oct 2037 07:28:00 GMT',
    'cache-control': 'max-age=0',
  });
  assert.equal(plain.status, 200);
  assert.equal(cond.status, 200);
  assert.deepEqual(cond.bytes, plain.bytes);
  assert.equal(
    cond.bytes.toString('utf8'),
    '{"fixtureId":"alpha","label":"Alpha fixture"}',
  );
  assert.equal(cond.headers.etag, undefined);
  assert.equal(cond.headers[OWNER], plain.headers[OWNER]);
});

test('framing negatives refuse before any native lookup; a fresh independent message still works', async () => {
  const ctx = await boot();
  const body = '{"left":1,"right":2}';
  const n = () => ctx.calls.getSession.length;
  const cases = {
    'duplicate content-length': rawPost(
      'A1',
      body,
      `content-length: ${body.length}\r\ncontent-length: ${body.length}\r\n`,
    ),
    'content-length + chunked': rawPost(
      'A1',
      `${body.length.toString(16)}\r\n${body}\r\n0\r\n\r\n`,
      `content-length: 5\r\ntransfer-encoding: chunked\r\n`,
    ),
    'duplicate owner header': rawGet('A1', `${OWNER}: ${tagOf('A1')}\r\n`),
    'duplicate cookie': rawGet('A1', `cookie: ${cookieOf('A1')}\r\n`),
    'GET with body': rawGet('A1', 'content-length: 2\r\n').concat('{}'),
    'expect header': rawPost(
      'A1',
      body,
      `content-length: ${body.length}\r\nexpect: 100-continue\r\n`,
    ),
    'oversize declared': rawPost(
      'A1',
      'x'.repeat(1500),
      'content-length: 100000\r\n',
    ),
    'grammar invalid body': rawPost('A1', '{"left":01,"right":2}'),
  };
  for (const [name, bytes] of Object.entries(cases)) {
    const res = await raw(ctx, bytes, { end: true });
    const final = res.statuses.at(-1) ?? 0;
    assert.ok([400, 413, 417].includes(final), `${name} -> ${res.statuses}`);
    assert.ok(!res.statuses.includes(200), name);
    assert.equal(n(), 0, `${name}: never reached native auth`);
    assert.equal(ctx.lane.snapshot().state, 'idle', name);
  }
  // Truncated body then disconnect: no lookup and the permit is released.
  const trunc = await raw(
    ctx,
    rawPost('A1', '{"left":1', 'content-length: 20\r\n'),
    {
      waitMs: 300,
    },
  );
  assert.ok(trunc.status === 0 || trunc.status >= 400);
  assert.equal(n(), 0);
  await until(
    () => ctx.lane.snapshot().state === 'idle',
    'idle after truncate',
  );
  // A second independently framed message works after all of the above.
  assert.equal((await get(ctx, 'alpha', 'A1')).status, 200);
  assert.equal(n(), 1);
});

test('delayed native proof after the request closed ordinarily still yields exactly one 200', async () => {
  const ctx = await boot();
  ctx.state.gate = deferred();
  const body = '{"left":4,"right":9}';
  // Connection stays open (no half-close): the request body completes and the request closes
  // ordinarily while native proof is still pending.
  const pending = raw(ctx, rawPost('A1', body), {
    waitMs: 5000,
    done: (t) => /\{"sum":13\}$/.test(t),
  });
  await until(() => ctx.calls.getSession.length === 1, 'lookup started');
  assert.equal(ctx.lane.snapshot().state, 'busy');
  // While held, a concurrent request is refused 429 without native work.
  assert.equal((await get(ctx, 'alpha', 'A1')).status, 429);
  assert.equal(ctx.calls.getSession.length, 1);
  ctx.state.gate.resolve();
  const res = await pending;
  assert.deepEqual(res.statuses, [200]);
  assert.match(res.text, /\{"sum":13\}$/);
  await until(() => ctx.lane.snapshot().state === 'idle', 'idle');
  ctx.state.gate = null;
});

test('disconnect during lookup keeps capacity until settlement; late result writes nothing; no double release', async () => {
  const ctx = await boot();
  ctx.state.gate = deferred();
  const lost = raw(ctx, rawGet('A1'), { waitMs: 200 });
  await until(() => ctx.calls.getSession.length === 1, 'lookup started');
  const res = await lost;
  assert.equal(res.status, 0, 'client left before any write');
  assert.equal(ctx.lane.snapshot().state, 'busy', 'loss does not release');
  assert.equal((await get(ctx, 'beta', 'B1')).status, 429);
  ctx.state.gate.resolve();
  await until(() => ctx.lane.snapshot().state === 'idle', 'released once');
  ctx.state.gate = null;
  // One permit only: after release exactly one request is admitted at a time.
  const [first, second] = await Promise.all([
    get(ctx, 'alpha', 'A1'),
    get(ctx, 'beta', 'B1'),
  ]);
  assert.ok([first.status, second.status].every((s) => s === 200 || s === 429));
  assert.ok(first.status === 200 || second.status === 200);
  await until(() => ctx.lane.snapshot().state === 'idle', 'idle again');
});

test('native proof rejection is sanitized 503 with no owner tag and releases capacity', async () => {
  const ctx = await boot();
  const original = ctx.auth.api.getSession;
  ctx.auth.api.getSession = async () => {
    throw new Error('secret-internal-detail');
  };
  const res = await get(ctx, 'alpha', 'A1');
  assert.equal(res.status, 503);
  assert.equal(res.headers[OWNER], undefined);
  assert.ok(!res.bytes.toString('utf8').includes('secret-internal-detail'));
  await until(() => ctx.lane.snapshot().state === 'idle', 'idle');
  ctx.auth.api.getSession = original;
  assert.equal((await get(ctx, 'alpha', 'A1')).status, 200);
});

// ---- drain / close ordering ----------------------------------------------

test('Nest close awaits unsettled lane work before the database closes (compiled drain order)', async () => {
  const events = [];
  const ctx = await boot({ events });
  ctx.state.gate = deferred();
  const inflight = get(ctx, 'alpha', 'A1');
  await until(() => ctx.calls.getSession.length === 1, 'lookup started');
  const closing = ctx.app.close();
  assert.equal((await inflight).status, 503);
  await sleep(100);
  assert.equal(ctx.db.closes, 0, 'DB open while lane work unsettled');
  ctx.state.gate.resolve();
  await closing;
  assert.equal(ctx.db.closes, 1);
  assert.ok(
    events.indexOf('getSession.settled') < events.indexOf('db.close'),
    'settled before db.close',
  );
});

test('disabled root composes no D08 surface; legacy auth and parser limits are unchanged', async () => {
  const off = await boot({ enabled: false });
  assert.equal(off.lane, undefined);
  assert.throws(() => off.app.get(FixtureLane, { strict: false }));
  assert.throws(() => off.app.get(D08_DRAIN, { strict: false }));
  for (const [m, p] of [
    ['GET', `${BASE}/alpha`],
    ['POST', `${BASE}/compute`],
    ['GET', `${BASE}/alpha/`],
  ]) {
    const r = await send(off, m, p, {
      headers: m === 'POST' ? postH('A1') : getH('A1'),
      body: m === 'POST' ? '{"left":1,"right":2}' : undefined,
    });
    assert.equal(r.status, 404, `${m} ${p}`);
  }
  assert.equal(off.calls.getSession.length, 0);
  const on = await boot();
  for (const ctx of [off, on]) {
    const auth = await send(ctx, 'GET', '/api/auth/anything');
    assert.equal(auth.bytes.toString('utf8'), 'native-auth-handled');
    const over = await send(ctx, 'POST', '/api/web/v1/session/refresh', {
      headers: postH('A1'),
      body: JSON.stringify({ pad: 'x'.repeat(70 * 1024) }),
    });
    assert.equal(over.status, 413, 'legacy 64kb parser unchanged');
    const refresh = await send(ctx, 'POST', '/api/web/v1/session/refresh', {
      headers: postH('A1'),
      body: '{}',
    });
    assert.equal(refresh.status, 200);
    assert.equal(refresh.headers[MARKER], '1');
  }
});

// ---- module import closure ------------------------------------------------

test('emitted D08 application closure imports no database, story, Better Auth or provider module', () => {
  const root = path.join(API_ROOT, 'dist/src/application');
  const seen = new Set();
  const bare = new Set();
  const local = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/(?:from|import\()\s*'([^']+)'/g)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const target = path.resolve(path.dirname(file), spec);
        local.add(path.relative(path.join(API_ROOT, 'dist/src'), target));
        // Named native proof/tag helpers are leaf checks; legacy auth host is not walked.
        if (target.startsWith(root)) walk(target);
        else if (
          /native-player-proof|web-owner-tag|web-v1-protocol/.test(target)
        )
          walk(target);
      } else bare.add(spec);
    }
  };
  walk(path.join(root, 'module.js'));
  const allowedBare =
    /^(@nestjs\/common|@nestjs\/platform-express|node:[a-z:/]+)$/;
  for (const spec of bare)
    assert.match(spec, allowedBare, `bare import ${spec}`);
  for (const spec of local) {
    assert.doesNotMatch(
      spec,
      /database|db\/|stories|story|better-auth|provider|drafts|admin|chamber/i,
      `local import ${spec}`,
    );
  }
  assert.ok(
    seen.size >= 6,
    'closure walked the lane, policy and controller modules',
  );
  // The compiled entry composes D08 only through the enabled root option, not a static import.
  const app = readFileSync(path.join(API_ROOT, 'dist/src/app.js'), 'utf8');
  assert.ok(app.includes('application/module.js'));
});

// Keep URL referenced for lint environments that flag unused globals.
void URL;
