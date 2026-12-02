/* global Buffer, setTimeout */
// D07-E1-06 focused lane proof: actual classifier, one lane, actual 05 receiver
// and writer over real loopback HTTP. Test-owned callbacks and lookups are
// controlled dependencies, not real D04 authority.
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { FixtureLane } from '../dist/src/application/http/request-lane.js';
import {
  attachFixtureContext,
  attachNarrativeContext,
  classifyD08Request,
  classifyNarrativeRequest,
  getFixtureContext,
  getNarrativeContext,
} from '../dist/src/application/http/route-policy.js';
import {
  writeNarrativeHostRefusal,
  writeNarrativeReply,
} from '../dist/src/application/http/response.js';
import { parseNarrativeTarget } from '@offscreen/campaign-contracts/narrative-routes';

const HEX = 'a'.repeat(64);
const PTAG = `v1.player.${HEX}`;
const STAG = `v1.staff.${HEX}`;
const OTAG = `v1.player.${'b'.repeat(64)}`;
const ORIGIN = 'https://app.example.test';
const POLICY = Object.freeze({ origin: ORIGIN, cookieName: 'sid' });
const P = '/api/application/v1';
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const KEY = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const OFFER = 'cdef0123-4567-4890-8bcd-ef0123456789';
const CHOICE = 'def01234-5678-4901-9cde-f01234567890';
const sceneId = (n) =>
  `${n.toString(16).padStart(8, '0')}-5555-4555-8555-555555555555`;

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
async function until(fn, what = 'condition') {
  for (let i = 0; i < 600; i += 1) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

function makeClock() {
  let t = 1000;
  let seq = 0;
  const pending = new Map();
  return {
    now: () => t,
    set(delayMs, fn) {
      const h = { id: ++seq, due: t + delayMs, fn };
      pending.set(h.id, h);
      return h;
    },
    clear: (h) => pending.delete(h.id),
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = [...pending.values()]
          .filter((h) => h.due <= target)
          .sort((a, b) => a.due - b.due || a.id - b.id);
        if (due.length === 0) break;
        const h = due[0];
        pending.delete(h.id);
        t = Math.max(t, h.due);
        h.fn();
      }
      t = target;
    },
    skew(ms) {
      t += ms;
    },
    pendingCount: () => pending.size,
  };
}

// ---------- classifier (no server) ----------

const PEER = '127.0.0.1';
const owner = ['X-Offscreen-Owner', PTAG];
const getH = (extra = []) => [...owner, ...extra];
const putH = (len, extra = []) => [
  'Origin',
  ORIGIN,
  'Content-Type',
  'application/json',
  'Content-Length',
  String(len),
  ...owner,
  ...extra,
];
const cn = (method, url, headers, policy = POLICY) =>
  classifyNarrativeRequest(method, url, headers, PEER, policy);
const refused = (r, code, label = '') => {
  assert.equal(r.kind, 'refused', `${label} ${JSON.stringify(r)}`);
  assert.equal(r.code, code, label);
};

test('seven routes admit with exact caps, detached frozen context and literal cursor colons', () => {
  const cursor = 'createdAt=2026-03-04T05:06:07.800Z&clientOperationId=' + KEY;
  const rows = [
    ['PUT', `${P}/campaign-launches/${KEY}`, 'opening', 196608],
    ['PUT', `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`, 'decision', 2048],
    ['GET', `${P}/campaign-operations/${KEY}`, 'operation', 0],
    ['GET', `${P}/campaigns/${CAMPAIGN}`, 'current', 0],
    ['GET', `${P}/campaigns/${CAMPAIGN}/history`, 'history', 0],
    [
      'GET',
      `${P}/campaigns/${CAMPAIGN}/history?limit=5&before=7`,
      'history',
      0,
    ],
    ['GET', `${P}/campaigns/${CAMPAIGN}/scenes/4`, 'scene', 0],
    ['GET', `${P}/campaigns`, 'collection', 0],
    ['GET', `${P}/campaigns?limit=3&${cursor}`, 'collection', 0],
  ];
  for (const [method, url, id, cap] of rows) {
    const headers = method === 'PUT' ? putH(10) : getH();
    const r = cn(method, url, headers);
    assert.equal(r.kind, 'admitted', url);
    const ctx = r.context;
    assert.equal(ctx.descriptor.route.id, id);
    assert.equal(ctx.descriptor.requestCap, cap);
    assert.deepEqual(ctx.descriptor, parseNarrativeTarget(method, url));
    assert.equal(ctx.expectedTag, PTAG);
    assert.equal(ctx.cookie, null);
    assert.equal(ctx.peerIp, PEER);
    assert.ok(Object.isFrozen(ctx) && Object.isFrozen(ctx.descriptor));
    assert.ok(
      Object.isFrozen(ctx.descriptor.route) && Object.isFrozen(ctx.framing),
    );
    if (ctx.descriptor.route.cursor)
      assert.ok(Object.isFrozen(ctx.descriptor.route.cursor));
    assert.equal(JSON.stringify(ctx).includes('rawHeaders'), false);
  }
  const withCursor = cn('GET', `${P}/campaigns?limit=3&${cursor}`, getH());
  assert.equal(withCursor.context.descriptor.target.includes(':'), true);
});

test('declared lengths become cap+1 sentinels lexically; GET is exactly zero; fixture cap unaffected', () => {
  const put = (len, url = `${P}/campaign-launches/${KEY}`) =>
    cn('PUT', url, putH(len));
  const dec = `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`;
  assert.deepEqual(put(196608).context.framing, {
    kind: 'length',
    bytes: 196608,
  });
  assert.deepEqual(put(196609).context.framing, {
    kind: 'length',
    bytes: 196609,
  });
  assert.deepEqual(put('9'.repeat(400)).context.framing, {
    kind: 'length',
    bytes: 196609,
  });
  assert.deepEqual(put(2048, dec).context.framing, {
    kind: 'length',
    bytes: 2048,
  });
  assert.deepEqual(put(2049, dec).context.framing, {
    kind: 'length',
    bytes: 2049,
  });
  assert.deepEqual(put('99999999999999999999999999', dec).context.framing, {
    kind: 'length',
    bytes: 2049,
  });
  assert.deepEqual(put(0).context.framing, { kind: 'length', bytes: 0 });
  refused(put('01'), 'web_malformed');
  refused(put('1e3'), 'web_malformed');
  refused(
    cn('GET', `${P}/campaigns`, getH(['Content-Length', '1'])),
    'web_malformed',
  );
  assert.deepEqual(
    cn('GET', `${P}/campaigns`, getH(['Content-Length', '0'])).context.framing,
    { kind: 'length', bytes: 0 },
  );
  refused(
    cn('GET', `${P}/campaigns`, getH(['Transfer-Encoding', 'chunked'])),
    'web_malformed',
  );
  // Fixture classifier keeps its 1025 sentinel.
  const f = classifyD08Request(
    'POST',
    '/api/application/v1/fixtures/compute',
    [
      'Origin',
      ORIGIN,
      'Content-Type',
      'application/json',
      'Content-Length',
      '9'.repeat(30),
      ...owner,
    ],
    PEER,
    POLICY,
  );
  assert.deepEqual(f.context.framing, { kind: 'length', bytes: 1025 });
});

test('disabled, unsupported, escaped and wrong-method targets never become legacy; legacy stays legacy', () => {
  assert.deepEqual(cn('GET', '/me', getH()), { kind: 'legacy' });
  assert.deepEqual(cn('GET', '/api/stories', getH()), { kind: 'legacy' });
  assert.deepEqual(cn('GET', '/api/applications/v1/x', getH()), {
    kind: 'legacy',
  });
  assert.deepEqual(cn('GET', '/me', getH(), null), { kind: 'legacy' });
  refused(cn('GET', `${P}/campaigns`, getH(), null), 'web_not_found');
  refused(
    cn('GET', `${P}/campaigns/${CAMPAIGN}/nope`, getH()),
    'web_not_found',
  );
  refused(cn('POST', `${P}/campaigns`, getH()), 'web_not_found');
  refused(cn('DELETE', `${P}/campaigns`, getH()), 'web_not_found');
  refused(cn('PUT', `${P}/campaigns`, putH(1)), 'web_not_found');
  for (const url of [
    '/api/application/../stories',
    '/api/application/v1/../../stories',
    '/API/Application/v1/campaigns',
    '/api%2fapplication/v1/campaigns',
    '/api/application/v1/%63ampaigns',
    '/api\\application/v1/campaigns',
    '//api/application/v1/campaigns',
    'http://host/api/application/v1/campaigns',
    '/api/./application/v1/campaigns',
    `${P}/campaigns#frag`,
    `${P}/campaigns?limit=0`,
    `${P}/campaigns?limit=5&limit=6`,
  ]) {
    const r = cn('GET', url, getH());
    assert.equal(r.kind, 'refused', url);
    assert.ok(['web_not_found', 'web_malformed'].includes(r.code), url);
  }
  refused(cn('GET', '/API/Application/v1/campaigns', getH()), 'web_malformed');
  // Supported path with an unsupported query is malformed, never not-found/legacy.
  refused(cn('GET', `${P}/campaigns?limit=0`, getH()), 'web_malformed');
});

test('shared credential order and codes are preserved for narrative PUT and GET', () => {
  const url = `${P}/campaign-launches/${KEY}`;
  refused(
    cn('PUT', url, [
      ...putH(5)
        .slice(0, 2)
        .map((x, i) => (i === 1 ? 'https://evil.test' : x)),
      ...putH(5).slice(2),
    ]),
    'invalid_origin',
  );
  refused(
    cn('PUT', url, [
      'Content-Type',
      'application/json',
      'Content-Length',
      '5',
      ...owner,
    ]),
    'invalid_origin',
  );
  refused(
    cn(
      'PUT',
      url,
      putH(5).filter(
        (x, i, a) =>
          !(a[i - 1] === 'X-Offscreen-Owner' || x === 'X-Offscreen-Owner'),
      ),
    ),
    'web_owner_required',
  );
  refused(
    cn('PUT', url, putH(5, ['Cookie', 'sid=a', 'Cookie', 'sid=b'])),
    'web_malformed',
  );
  refused(cn('PUT', url, putH(5, ['Cookie', 'sid=a; sid=b'])), 'web_malformed');
  refused(
    cn('PUT', url, putH(5, ['Transfer-Encoding', 'chunked'])),
    'web_malformed',
  );
  refused(
    cn('PUT', url, putH(5, ['Content-Encoding', 'gzip'])),
    'web_malformed',
  );
  refused(cn('PUT', url, putH(5, ['Expect', '100-continue'])), 'web_malformed');
  refused(
    cn('PUT', url, putH(5, ['Authorization', 'Bearer x'])),
    'web_malformed',
  );
  refused(cn('PUT', url, putH(5, ['X-Offscreen-Other', 'y'])), 'web_malformed');
  refused(
    cn('PUT', url, [
      'Origin',
      ORIGIN,
      'Content-Type',
      'text/plain',
      'Content-Length',
      '5',
      ...owner,
    ]),
    'web_malformed',
  );
  refused(
    cn('GET', `${P}/campaigns`, ['X-Offscreen-Owner', 'v1.player.zz']),
    'web_malformed',
  );
  refused(cn('GET', `${P}/campaigns`, []), 'web_owner_required');
  refused(
    cn('GET', `${P}/campaigns`, getH(['X-Pad', 'x'.repeat(16400)])),
    'web_malformed',
  );
  const ok = cn(
    'GET',
    `${P}/campaigns`,
    getH(['Cookie', 'other=1; sid=abc; z=2']),
  );
  assert.equal(ok.context.cookie, 'sid=abc');
  // GET never requires Origin; the owner tag is the captured request header.
  assert.equal(ok.context.expectedTag, PTAG);
});

test('one private context map: reattachment across modes and cross-mode reads are refused', () => {
  const r = cn('GET', `${P}/campaigns`, getH());
  const req = new http.IncomingMessage(null);
  attachNarrativeContext(req, r.context);
  assert.equal(getNarrativeContext(req), r.context);
  assert.equal(getFixtureContext(req), undefined);
  assert.throws(() => attachNarrativeContext(req, r.context));
  assert.throws(() =>
    attachFixtureContext(req, {
      route: 'alpha',
      expectedTag: PTAG,
      cookie: null,
      framing: { kind: 'length', bytes: 0 },
      peerIp: PEER,
    }),
  );
  const req2 = new http.IncomingMessage(null);
  attachFixtureContext(req2, {
    route: 'alpha',
    expectedTag: PTAG,
    cookie: null,
    framing: { kind: 'length', bytes: 0 },
    peerIp: PEER,
  });
  assert.equal(getNarrativeContext(req2), undefined);
  assert.throws(() => attachNarrativeContext(req2, r.context));
});

// ---------- lane harness ----------

function makePorts(log, mode = {}) {
  const make = (name, immediate) => (invocation, request) => {
    const entry = { name, invocation, request, ...deferred() };
    log.push(entry);
    if (mode[name] === 'defer') return entry.promise;
    return Promise.resolve(immediate(request, invocation));
  };
  return {
    submitOpening: make('submitOpening', () => ({
      kind: 'success',
      value: receipt('preparing', { kind: 'opening' }),
    })),
    submitDecision: make('submitDecision', () => ({
      kind: 'success',
      value: receipt('running', { kind: 'decision' }),
    })),
    readOperation: make('readOperation', () => ({
      kind: 'success',
      value: receipt('held', { reason: 'capacity' }),
    })),
    readCurrent: make('readCurrent', () => ({
      kind: 'success',
      value: current(),
    })),
    readHistory: make('readHistory', () => ({
      kind: 'success',
      value: {
        campaignId: CAMPAIGN,
        items: [meta(3), meta(2), meta(1)],
        nextBefore: null,
      },
    })),
    readScene: make('readScene', () => ({
      kind: 'success',
      value: { campaignId: CAMPAIGN, scene: fullScene(4), canChoose: false },
    })),
    listCampaigns: make('listCampaigns', () => ({
      kind: 'success',
      value: {
        items: [
          {
            createdAt: '2026-03-04T05:06:07.800Z',
            openingReceipt: receipt('preparing', { kind: 'opening' }),
            campaign: null,
          },
        ],
        next: null,
      },
    })),
  };
}
function receipt(state, extra = {}) {
  return {
    clientOperationId: extra.key ?? KEY,
    kind: extra.kind ?? 'opening',
    campaignId: extra.campaign ?? CAMPAIGN,
    version: 2,
    state,
    reason: extra.reason ?? null,
    result:
      state === 'published'
        ? {
            sceneId: sceneId(extra.sequence ?? 1),
            sequence: extra.sequence ?? 1,
          }
        : null,
  };
}
const meta = (n) => ({
  sceneId: sceneId(n),
  sequence: n,
  parentSceneId: n === 1 ? null : sceneId(n - 1),
  title: `Scene ${n}`,
});
const fullScene = (n) => ({
  ...meta(n),
  paragraphs: ['The tide turns.'],
  offer: {
    offerId: OFFER,
    prompt: 'What now?',
    choices: [{ choiceId: CHOICE, label: 'Wait', description: null }],
  },
});
const current = () => ({
  campaignId: CAMPAIGN,
  viewVersion: 3,
  activeOperation: null,
  state: 'playable',
  scene: fullScene(2),
  canChoose: true,
});

const openingBody = `{"kind":"opening.v1","clientOperationId":"${KEY}","source":{"kind":"prompt","prompt":"A lantern flickers."}}`;
const decisionBody = `{"kind":"decision.v1","clientOperationId":"${KEY}","campaignId":"${CAMPAIGN}","expectedSequence":3,"sceneId":"${sceneId(3)}","offerId":"${OFFER}","choiceId":"${CHOICE}"}`;

async function withLane(fn, config = {}) {
  const clock = config.clock ?? makeClock();
  const log = [];
  const lookups = [];
  const events = { stuck: 0, drainStart: [], drainSettled: 0 };
  let wall = config.wall ?? 1_700_000_000_000;
  const lane = new FixtureLane({
    mode: 'narrative',
    clock,
    wallNow: () => wall,
    ports: makePorts(log, config.portMode ?? {}),
    lookup:
      config.lookup ??
      ((ctx) => {
        const d = deferred();
        lookups.push({ ctx, ...d });
        return config.lookupNow
          ? Promise.resolve({
              kind: 'admitted',
              accountId: 'x'.repeat(32),
              ownerTag: ctx.expectedTag,
            })
          : d.promise;
      }),
    onStuck: () => {
      events.stuck += 1;
      if (config.throwingSink) throw new Error('sink');
    },
    onDrainStart: (o) => events.drainStart.push(o),
    onDrainSettled: () => {
      events.drainSettled += 1;
    },
  });
  const handled = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    config.onRequest?.(req, res);
    const admission = classifyNarrativeRequest(
      req.method,
      req.url,
      req.rawHeaders,
      req.socket.remoteAddress ?? PEER,
      POLICY,
    );
    if (admission.kind === 'legacy') {
      res.statusCode = 418;
      res.end('legacy');
      return;
    }
    if (admission.kind === 'refused') {
      writeNarrativeHostRefusal(res, admission.code, true);
      return;
    }
    attachNarrativeContext(req, admission.context);
    handled.push(
      lane.handleNarrative(admission.context.descriptor.route.id, req, res),
    );
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const clients = [];
  const client = (raw) => {
    const sock = net.connect(port, '127.0.0.1');
    const chunks = [];
    const c = { sock, closed: false };
    sock.on('data', (d) => chunks.push(d));
    sock.on('error', () => undefined);
    sock.on('close', () => {
      c.closed = true;
    });
    if (raw) sock.write(raw);
    c.text = () => Buffer.concat(chunks).toString('utf8');
    c.status = () => {
      const m = /^HTTP\/1\.1 (\d+)/.exec(c.text());
      return m ? Number(m[1]) : null;
    };
    c.body = () => c.text().split('\r\n\r\n').slice(1).join('\r\n\r\n');
    c.header = (name) =>
      new RegExp(`^${name}: (.*)$`, 'im').exec(c.text())?.[1] ?? null;
    clients.push(c);
    return c;
  };
  const env = {
    clock,
    lane,
    log,
    lookups,
    events,
    handled,
    client,
    setWall: (v) => {
      wall = v;
    },
    admit: (i = 0, tag = PTAG) =>
      lookups[i].resolve({
        kind: 'admitted',
        accountId: 'x'.repeat(32),
        ownerTag: tag,
      }),
  };
  try {
    await fn(env);
  } finally {
    for (const c of clients) c.sock.destroy();
    for (const s of sockets) s.destroy();
    for (const l of lookups)
      l.resolve({ kind: 'refused', code: 'web_unavailable' });
    for (const e of log) e.resolve({ kind: 'not-started' });
    await new Promise((r) => server.close(r));
  }
}

const hdr = (extra = '') =>
  `Host: x\r\nX-Offscreen-Owner: ${PTAG}\r\nCookie: sid=c\r\n${extra}`;
const GETREQ = (path, extra = '') =>
  `GET ${path} HTTP/1.1\r\n${hdr(extra)}\r\n`;
const PUTREQ = (path, body, extra = '') =>
  `PUT ${path} HTTP/1.1\r\n${hdr(`Origin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n${extra}`)}\r\n${body}`;
const OPEN = `${P}/campaign-launches/${KEY}`;
const DECIDE = `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`;
const idle = (env) =>
  assert.deepEqual(env.lane.snapshot(), { draining: false, state: 'idle' });

// ---------- lane vectors ----------

test('actual opening and decision: exact original command, detached proof, literal 202/200 bodies and tag', async () => {
  await withLane(async (env) => {
    const a = env.client(PUTREQ(OPEN, openingBody));
    await until(() => env.lookups.length === 1, 'lookup');
    env.admit(0);
    await until(() => a.status() !== null, 'opening reply');
    assert.equal(a.status(), 202);
    assert.equal(
      a.body(),
      `{"clientOperationId":"${KEY}","kind":"opening","campaignId":"${CAMPAIGN}","version":2,"state":"preparing","reason":null,"result":null}`,
    );
    assert.equal(a.header('x-offscreen-owner'), PTAG);
    assert.equal(a.header('cache-control'), 'no-store');
    assert.equal(env.log.length, 1);
    const [call] = env.log;
    assert.equal(call.name, 'submitOpening');
    assert.deepEqual(call.request, JSON.parse(openingBody));
    assert.ok(
      Object.isFrozen(call.request) && Object.isFrozen(call.request.source),
    );
    assert.ok(
      Object.isFrozen(call.invocation) &&
        Object.isFrozen(call.invocation.proof) &&
        Object.isFrozen(call.invocation.deadline),
    );
    assert.equal(call.invocation.proof.ownerTag, PTAG);
    assert.equal(call.invocation.deadline.monotonicEndMs, 1000 + 4000);
    assert.equal(
      call.invocation.deadline.wallEndEpochMs,
      1_700_000_000_000 + 4000,
    );
    assert.equal(typeof call.invocation.canStart, 'function');
    await until(() => env.lane.snapshot().state === 'idle', 'idle');

    const b = env.client(PUTREQ(DECIDE, decisionBody));
    await until(() => env.lookups.length === 2, 'second lookup');
    env.admit(1);
    await until(() => b.status() !== null, 'decision reply');
    assert.equal(b.status(), 202);
    assert.equal(env.log[1].name, 'submitDecision');
    assert.deepEqual(env.log[1].request, JSON.parse(decisionBody));
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
  });
});

test('five GET callbacks receive exact request objects with absent optionals omitted', async () => {
  await withLane(async (env) => {
    const cases = [
      [
        `${P}/campaign-operations/${KEY}`,
        'readOperation',
        { clientOperationId: KEY },
      ],
      [`${P}/campaigns/${CAMPAIGN}`, 'readCurrent', { campaignId: CAMPAIGN }],
      [
        `${P}/campaigns/${CAMPAIGN}/history`,
        'readHistory',
        { campaignId: CAMPAIGN },
      ],
      [
        `${P}/campaigns/${CAMPAIGN}/history?limit=5&before=7`,
        'readHistory',
        { campaignId: CAMPAIGN, limit: 5, beforeSequence: 7 },
      ],
      [
        `${P}/campaigns/${CAMPAIGN}/scenes/4`,
        'readScene',
        { campaignId: CAMPAIGN, sequence: 4 },
      ],
      [`${P}/campaigns`, 'listCampaigns', {}],
      [`${P}/campaigns?limit=3`, 'listCampaigns', { limit: 3 }],
    ];
    let n = 0;
    for (const [path, name, request] of cases) {
      const c = env.client(GETREQ(path));
      await until(() => env.lookups.length === n + 1, 'lookup');
      env.admit(n);
      await until(() => c.status() !== null, name);
      assert.equal(c.status(), 200, name);
      assert.equal(c.header('x-offscreen-owner'), PTAG);
      assert.equal(env.log.length, n + 1);
      assert.equal(env.log[n].name, name);
      assert.deepEqual(env.log[n].request, request);
      assert.deepEqual(Object.keys(env.log[n].request), Object.keys(request)); // no explicit undefined
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
      n += 1;
    }
  });
});

test('malformed, crossed and oversize bodies, and lookup refusals: zero domain callbacks', async () => {
  await withLane(async (env) => {
    const crossed = decisionBody.replace(
      KEY,
      'edcba987-6543-4210-b1c2-d3e4f5061728',
    );
    const bad = [
      [PUTREQ(OPEN, '{"kind":"opening.v1"'), 400],
      [PUTREQ(OPEN, decisionBody), 400],
      [PUTREQ(DECIDE, crossed), 400],
      [PUTREQ(DECIDE, openingBody), 400],
      [
        `PUT ${DECIDE} HTTP/1.1\r\n${hdr(`Origin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 2049\r\n`)}\r\n`,
        413,
      ],
    ];
    for (const [raw, status] of bad) {
      const c = env.client(raw);
      await until(() => c.status() !== null, 'refusal');
      assert.equal(c.status(), status);
      assert.equal(c.header('x-offscreen-owner'), null);
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
    }
    // Chunked cap+1 for the decision route.
    const chunk = Buffer.alloc(2049, 0x78).toString();
    const c = env.client(
      `PUT ${DECIDE} HTTP/1.1\r\n${hdr(`Origin: ${ORIGIN}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n`)}\r\n${(2049).toString(16)}\r\n${chunk}\r\n0\r\n\r\n`,
    );
    await until(() => c.status() !== null, 'chunked refusal');
    assert.equal(c.status(), 413);
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
    assert.equal(
      env.lookups.length,
      0,
      'no lookup on receive or decode refusal',
    );
    assert.equal(env.log.length, 0);
  });
  // Lookup refusal, foreign owner, staff tag and rejection.
  await withLane(async (env) => {
    const run = async (resolve, status, code) => {
      const before = env.lookups.length;
      const c = env.client(GETREQ(`${P}/campaigns`));
      await until(() => env.lookups.length === before + 1, 'lookup');
      resolve(before);
      await until(() => c.status() !== null, 'reply');
      assert.equal(c.status(), status);
      assert.equal(JSON.parse(c.body()).code, code);
      assert.equal(c.header('x-offscreen-owner'), null);
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
    };
    await run(
      (i) =>
        env.lookups[i].resolve({ kind: 'refused', code: 'unauthenticated' }),
      401,
      'unauthenticated',
    );
    await run((i) => env.admit(i, OTAG), 409, 'web_owner_changed');
    await run((i) => env.admit(i, STAG), 409, 'web_owner_changed');
    await run((i) => env.admit(i, 'v1.player.xyz'), 503, 'web_unavailable');
    await run(
      (i) => env.lookups[i].reject(new Error('boom')),
      503,
      'web_unavailable',
    );
    assert.equal(env.log.length, 0);
  });
});

test('mode, missing and crossed contexts never reach lookup, port or permit', async () => {
  const lookups = [];
  const fixtureLane = new FixtureLane({
    binding: {
      slotId: 's',
      namespace: 'n',
      origin: ORIGIN,
      cookieName: 'sid',
      alphaAccountId: 'a'.repeat(32),
      betaAccountId: 'b'.repeat(32),
    },
    lookup: (c) => {
      lookups.push(c);
      return new Promise(() => undefined);
    },
  });
  await withLane(async (env) => {
    const server = http.createServer((req, res) => {
      const r = cn('GET', req.url, getH());
      const mode = req.headers['x-mode'];
      if (mode === 'fixture-lane') {
        attachNarrativeContext(req, r.context);
        void fixtureLane.handle('alpha', req, res);
      } else if (mode === 'missing') {
        void env.lane.handleNarrative('current', req, res);
      } else if (mode === 'crossed') {
        attachNarrativeContext(req, r.context);
        void env.lane.handleNarrative('scene', req, res);
      } else {
        attachFixtureContext(req, {
          route: 'alpha',
          expectedTag: PTAG,
          cookie: null,
          framing: { kind: 'length', bytes: 0 },
          peerIp: PEER,
        });
        void env.lane.handleNarrative('current', req, res);
      }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      for (const mode of [
        'fixture-lane',
        'missing',
        'crossed',
        'fixture-context',
      ]) {
        const status = await new Promise((resolve, reject) => {
          const req = http.get(
            {
              host: '127.0.0.1',
              port: server.address().port,
              path: `${P}/campaigns/${CAMPAIGN}`,
              headers: { 'X-Mode': mode },
              agent: false,
            },
            (res) => {
              res.resume();
              res.on('end', () => resolve(res.statusCode));
            },
          );
          req.on('error', reject);
        });
        assert.equal(status, 404, mode);
      }
    } finally {
      await new Promise((r) => server.close(r));
    }
    assert.equal(env.lookups.length, 0);
    assert.equal(lookups.length, 0);
    assert.equal(env.log.length, 0);
    idle(env);
    assert.deepEqual(fixtureLane.snapshot(), {
      draining: false,
      state: 'idle',
    });
  });
});

test('busy and drain: 429 while occupied, 503 when draining, one release after settlement', async () => {
  await withLane(async (env) => {
    const a = env.client(GETREQ(`${P}/campaigns`));
    await until(() => env.lookups.length === 1, 'lookup');
    assert.equal(env.lane.snapshot().state, 'busy');
    const b = env.client(GETREQ(`${P}/campaigns`));
    await until(() => b.status() !== null, 'busy reply');
    assert.equal(b.status(), 429);
    assert.equal(env.lookups.length, 1, 'no new auth while occupied');
    const drained = env.lane.drain();
    assert.deepEqual(env.events.drainStart, [true]);
    await until(() => a.status() !== null, 'drain 503');
    assert.equal(a.status(), 503);
    let settled = false;
    void drained.then(() => {
      settled = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(
      settled,
      false,
      'drain waits for the actual unresolved lookup',
    );
    const c = env.client(GETREQ(`${P}/campaigns`));
    await until(() => c.status() !== null, 'drain refusal');
    assert.equal(c.status(), 503);
    env.admit(0);
    await drained;
    assert.equal(env.events.drainSettled, 1);
    assert.equal(env.log.length, 0, 'no domain call after the drain fence');
  });
});

test('deadline and receive cutoff: delayed auth is ignored, no late invoke, chain settles before idle', async () => {
  await withLane(async (env) => {
    const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.advance(4000);
    await until(() => a.status() !== null, 'deadline reply');
    assert.equal(a.status(), 503);
    assert.equal(
      env.lane.snapshot().state,
      'busy',
      'actual lookup still occupies the permit',
    );
    env.admit(0);
    await until(
      () => env.lane.snapshot().state === 'idle',
      'idle after actual lookup',
    );
    assert.equal(env.log.length, 0, 'no invoke after the absolute fence');
  });
  await withLane(async (env) => {
    // Receive cutoff: body never completes.
    const c = env.client(
      `PUT ${OPEN} HTTP/1.1\r\n${hdr(`Origin: ${ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: 500\r\n`)}\r\n{"kind":`,
    );
    await until(() => env.clock.pendingCount() > 0, 'timers');
    await new Promise((r) => setTimeout(r, 30));
    env.clock.advance(2000);
    await until(() => c.status() !== null, 'cutoff reply');
    assert.equal(c.status(), 503);
    await until(() => c.closed, 'unsafe message closed');
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
    assert.equal(env.lookups.length, 0);
  });
});

test('both clocks clip: wall jump forward expires, backward never extends, delayed monotonic no invoke', async () => {
  // Wall time jumps forward past the end before the invocation: zero domain calls.
  await withLane(async (env) => {
    const a = env.client(GETREQ(`${P}/campaigns`));
    await until(() => env.lookups.length === 1, 'lookup');
    env.setWall(1_700_000_000_000 + 4000);
    env.admit(0);
    await until(() => a.status() !== null, 'reply');
    assert.equal(a.status(), 503);
    assert.equal(env.log.length, 0);
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
  });
  // Wall clock moves backward: the clipped end never extends.
  await withLane(async (env) => {
    const a = env.client(GETREQ(`${P}/campaigns`));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.skew(1000);
    env.setWall(1_700_000_000_000 - 100000);
    env.admit(0);
    await until(() => a.status() !== null, 'reply');
    assert.equal(a.status(), 200);
    const { deadline } = env.log[0].invocation;
    assert.equal(deadline.monotonicEndMs, 5000);
    assert.ok(deadline.wallEndEpochMs <= 1_700_000_000_000 + 4000);
    assert.ok(deadline.wallEndEpochMs - (1_700_000_000_000 - 100000) <= 3000);
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
  });
  // Delayed monotonic timer: time passes without the timer firing.
  await withLane(async (env) => {
    const a = env.client(GETREQ(`${P}/campaigns`));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.skew(4500);
    env.admit(0);
    await until(() => a.status() !== null, 'reply');
    assert.equal(a.status(), 503);
    assert.equal(env.log.length, 0);
    await until(() => env.lane.snapshot().state === 'idle', 'idle');
  });
});

test('invoked deferred outcomes: late success suppressed, ambiguity safe, busy until the actual promise', async () => {
  // Deadline while the use case is unresolved: safe ambiguity once, never late success.
  await withLane(
    async (env) => {
      const a = env.client(PUTREQ(OPEN, openingBody));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => env.log.length === 1, 'invocation');
      env.clock.advance(4000);
      await until(() => a.status() !== null, 'deadline reply');
      assert.equal(a.status(), 503);
      assert.equal(JSON.parse(a.body()).code, 'admission-unknown');
      assert.equal(env.lane.snapshot().state, 'busy');
      env.log[0].resolve({
        kind: 'success',
        value: receipt('preparing', { kind: 'opening' }),
      });
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
      assert.equal(
        (a.text().match(/HTTP\/1\.1/g) ?? []).length,
        1,
        'never a second reply',
      );
      assert.ok(!a.text().includes('"state":"preparing"'));
    },
    { portMode: { submitOpening: 'defer' } },
  );
  // GET deferred rejection: observation-unavailable.
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => env.log.length === 1, 'invocation');
      env.log[0].reject(new Error('driver'));
      await until(() => a.status() !== null, 'reply');
      assert.equal(a.status(), 503);
      assert.equal(JSON.parse(a.body()).code, 'observation-unavailable');
      assert.ok(!a.text().includes('driver'));
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
    },
    { portMode: { readCurrent: 'defer' } },
  );
  // Typed outcomes: domain refusal, not-started and invalid success.
  await withLane(
    async (env) => {
      const cases = [
        [
          { kind: 'domain', code: 'key-conflict' },
          PUTREQ(OPEN, openingBody),
          409,
          'key-conflict',
        ],
        [
          { kind: 'domain', code: 'stale-choice' },
          PUTREQ(DECIDE, decisionBody),
          409,
          'stale-choice',
        ],
        [
          { kind: 'not-started' },
          PUTREQ(OPEN, openingBody),
          503,
          'admission-unknown',
        ],
        [
          {
            kind: 'success',
            value: receipt('running', {
              key: 'edcba987-6543-4210-b1c2-d3e4f5061728',
            }),
          },
          PUTREQ(OPEN, openingBody),
          503,
          'admission-unknown',
        ],
        [
          { kind: 'success', value: { not: 'a dto' } },
          GETREQ(`${P}/campaigns/${CAMPAIGN}`),
          503,
          'observation-unavailable',
        ],
      ];
      let n = 0;
      for (const [outcome, raw, status, code] of cases) {
        const c = env.client(raw);
        await until(() => env.lookups.length === n + 1, 'lookup');
        env.admit(n);
        await until(() => env.log.length === n + 1, 'invocation');
        env.log[n].resolve(outcome);
        await until(() => c.status() !== null, 'reply');
        assert.equal(c.status(), status, code);
        assert.equal(JSON.parse(c.body()).code, code);
        assert.equal(c.header('x-offscreen-owner'), null);
        await until(() => env.lane.snapshot().state === 'idle', 'idle');
        n += 1;
      }
    },
    {
      portMode: {
        submitOpening: 'defer',
        submitDecision: 'defer',
        readCurrent: 'defer',
      },
    },
  );
});

test('client loss while invoked retains the permit until the actual promise settles', async () => {
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => env.log.length === 1, 'invocation');
      a.sock.destroy();
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(env.lane.snapshot().state, 'busy');
      const b = env.client(GETREQ(`${P}/campaigns`));
      await until(() => b.status() !== null, 'busy reply');
      assert.equal(b.status(), 429);
      env.log[0].resolve({ kind: 'success', value: current() });
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
      assert.equal(a.status(), null, 'no late success after loss');
    },
    { portMode: { readCurrent: 'defer' } },
  );
});

test('actual writer finish custody: deferred real end keeps the permit; release then finishes', async () => {
  let held;
  let endIntercepted = 0;
  const latch = deferred();
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => endIntercepted === 1, 'actual end intercepted');
      assert.equal(held.writableFinished, false);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(
        env.lane.snapshot().state,
        'busy',
        'committed logically but not finished',
      );
      const b = env.client(GETREQ(`${P}/campaigns`));
      await until(() => b.status() !== null, 'second request');
      assert.equal(b.status(), 429);
      let drained = false;
      void env.lane.drain().then(() => {
        drained = true;
      });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(drained, false);
      latch.resolve();
      await until(() => a.status() === 200, 'real finish');
      await until(
        () => env.lane.snapshot().state === 'idle' || drained,
        'idle',
      );
      await until(() => drained, 'drain settled');
      assert.equal(
        a.closed,
        false,
        'complete reusable response is not destroyed',
      );
    },
    {
      portMode: {},
      onRequest: (req, res) => {
        if (req.url.endsWith(CAMPAIGN) && held === undefined) {
          held = res;
          const realEnd = res.end.bind(res);
          res.end = (...args) => {
            endIntercepted += 1;
            void latch.promise.then(() => realEnd(...args));
            return res;
          };
        }
      },
    },
  );
});

test('deadline forces actual socket close even after logical commitment; no second end', async () => {
  let held;
  let ends = 0;
  const latch = deferred();
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => ends === 1, 'end intercepted');
      assert.equal(env.lane.snapshot().state, 'busy');
      env.clock.advance(4000);
      await until(() => a.closed, 'actual socket close');
      await until(
        () => env.lane.snapshot().state === 'idle',
        'idle after actual close',
      );
      assert.equal(held.socket?.closed ?? true, true);
      assert.equal(ends, 1, 'no second end');
      assert.ok(!a.text().includes('200 OK'));
      latch.resolve();
    },
    {
      onRequest: (req, res) => {
        if (held === undefined) {
          held = res;
          const realEnd = res.end.bind(res);
          res.end = (...args) => {
            ends += 1;
            void latch.promise.then(() => {
              try {
                realEnd(...args);
              } catch {
                // destroyed by the lane
              }
            });
            return res;
          };
        }
      },
    },
  );
});

test('writer commit gate: ineligible before any header change; lane emits one safe ambiguity', async () => {
  // Direct writer: gate false after a valid projection writes nothing.
  const descriptor = parseNarrativeTarget('GET', `${P}/campaigns/${CAMPAIGN}`);
  const server = http.createServer((req, res) => {
    writeNarrativeReply(
      res,
      descriptor,
      PTAG,
      { kind: 'success', value: current(), command: null, ownerTag: PTAG },
      false,
      () => true,
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const seen = await new Promise((resolve, reject) => {
      http
        .get(
          {
            host: '127.0.0.1',
            port: server.address().port,
            path: '/',
            agent: false,
          },
          (res) => {
            res.resume();
            res.on('end', () =>
              resolve({
                status: res.statusCode,
                tag: res.headers['x-offscreen-owner'],
              }),
            );
          },
        )
        .on('error', reject);
    });
    assert.equal(seen.status, 200);
    assert.equal(seen.tag, PTAG);
  } finally {
    await new Promise((r) => server.close(r));
  }
  const gateResults = [];
  const probe = http.createServer((req, res) => {
    gateResults.push(
      writeNarrativeReply(
        res,
        descriptor,
        PTAG,
        { kind: 'success', value: current(), command: null, ownerTag: PTAG },
        false,
        () => false,
      ),
    );
    gateResults.push(res.headersSent);
    gateResults.push(
      writeNarrativeReply(
        res,
        descriptor,
        PTAG,
        { kind: 'success', value: current(), command: null, ownerTag: PTAG },
        false,
        () => {
          throw new Error('gate');
        },
      ),
    );
    gateResults.push(res.headersSent);
    res.statusCode = 503;
    res.end('');
  });
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  try {
    await new Promise((resolve, reject) => {
      http
        .get(
          {
            host: '127.0.0.1',
            port: probe.address().port,
            path: '/',
            agent: false,
          },
          (res) => {
            res.resume();
            res.on('end', resolve);
          },
        )
        .on('error', reject);
    });
  } finally {
    await new Promise((r) => probe.close(r));
  }
  assert.deepEqual(gateResults, ['ineligible', false, 'invalid', false]);

  // Lane: the monotonic clock is delayed past the end exactly at the write.
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns/${CAMPAIGN}`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.admit(0);
      await until(() => env.log.length === 1, 'invocation');
      env.clock.skew(4500);
      env.log[0].resolve({ kind: 'success', value: current() });
      await until(() => a.status() !== null, 'reply');
      assert.equal(a.status(), 503);
      assert.equal(JSON.parse(a.body()).code, 'observation-unavailable');
      assert.ok(!a.text().includes('The tide turns'));
      assert.equal(a.header('x-offscreen-owner'), null);
      await until(() => env.lane.snapshot().state === 'idle', 'idle');
    },
    { portMode: { readCurrent: 'defer' } },
  );
});

test('stuck diagnostic, throwing sink, no new permit while unresolved, drain after exact retirement', async () => {
  await withLane(
    async (env) => {
      const a = env.client(GETREQ(`${P}/campaigns`));
      await until(() => env.lookups.length === 1, 'lookup');
      env.clock.advance(20000);
      assert.equal(env.events.stuck, 1);
      assert.equal(env.lane.snapshot().state, 'stuck');
      const b = env.client(GETREQ(`${P}/campaigns`));
      await until(() => b.status() !== null, 'refusal while stuck');
      assert.equal(b.status(), 503);
      assert.equal(env.lookups.length, 1);
      let drained = false;
      void env.lane.drain().then(() => {
        drained = true;
      });
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(drained, false);
      env.admit(0);
      await until(() => drained, 'drain resolved after retirement');
      assert.equal(env.events.stuck, 1, 'stuck diagnostic once');
      assert.equal(a.status(), 503);
      assert.equal((a.text().match(/HTTP\/1\.1/g) ?? []).length, 1);
    },
    { throwingSink: true },
  );
});
