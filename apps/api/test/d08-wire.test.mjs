/* global Buffer, TextEncoder */
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { classifyD08Request } from '../dist/src/application/http/route-policy.js';
import {
  statusForRefusal,
  writeFixtureReply,
} from '../dist/src/application/http/response.js';
import {
  decodeCompute,
  projectFixture,
} from '../dist/src/application/fixtures/contract.js';

const HEX = 'a'.repeat(64);
const PTAG = `v1.player.${HEX}`;
const STAG = `v1.staff.${HEX}`;
const ORIGIN = 'https://app.example.test';
const POLICY = Object.freeze({ origin: ORIGIN, cookieName: 'sid' });
const BASE = '/api/application/v1/fixtures';
const PEER = '127.0.0.1';

const cls = (method, url, headers = [], policy = POLICY) =>
  classifyD08Request(method, url, headers, PEER, policy);
const getHeaders = (extra = []) => ['X-Offscreen-Owner', PTAG, ...extra];
const postHeaders = (extra = [], len = '24') => [
  'Origin',
  ORIGIN,
  'Content-Type',
  'application/json',
  'Content-Length',
  len,
  'X-Offscreen-Owner',
  PTAG,
  ...extra,
];
const refused = (r, code) => {
  assert.equal(r.kind, 'refused');
  assert.equal(r.code, code);
};

test('legacy paths are never claimed', () => {
  for (const url of [
    '/',
    '/me',
    '/api/stories',
    '/api',
    '/api/applications/v1/x',
    '/health',
  ]) {
    assert.deepEqual(cls('GET', url), { kind: 'legacy' }, url);
  }
  // Legacy stays legacy even when policy is disabled.
  assert.deepEqual(cls('GET', '/me', [], null), { kind: 'legacy' });
});

test('exact route table admits with detached context', () => {
  for (const [method, path, route] of [
    ['GET', `${BASE}/alpha`, 'alpha'],
    ['GET', `${BASE}/beta`, 'beta'],
    ['POST', `${BASE}/compute`, 'compute'],
  ]) {
    const r = cls(
      method,
      path,
      method === 'GET' ? getHeaders() : postHeaders(),
    );
    assert.equal(r.kind, 'admitted', path);
    assert.equal(r.context.route, route);
    assert.equal(r.context.expectedTag, PTAG);
    assert.equal(r.context.cookie, null);
    assert.equal(r.context.peerIp, PEER);
    assert.ok(Object.isFrozen(r.context));
  }
  const g = cls('GET', `${BASE}/alpha`, getHeaders());
  assert.deepEqual(g.context.framing, { kind: 'length', bytes: 0 });
  const p = cls('POST', `${BASE}/compute`, postHeaders());
  assert.deepEqual(p.context.framing, { kind: 'length', bytes: 24 });
  const c = cls('POST', `${BASE}/compute`, [
    'Origin',
    ORIGIN,
    'Content-Type',
    'application/json',
    'Transfer-Encoding',
    'chunked',
    'X-Offscreen-Owner',
    PTAG,
  ]);
  assert.deepEqual(c.context.framing, { kind: 'chunked' });
  const big = cls('POST', `${BASE}/compute`, postHeaders([], '99999'));
  assert.equal(big.context.framing.bytes, 1025);
});

test('unknown, wrong-method and disabled refuse not_found; non-canonical spellings of a supported route refuse malformed, never legacy', () => {
  for (const [m, u] of [
    ['GET', `${BASE}/gamma`],
    ['GET', `${BASE}/compute`],
    ['POST', `${BASE}/alpha`],
    ['HEAD', `${BASE}/alpha`],
    ['DELETE', `${BASE}/alpha`],
    ['GET', '/api/application'],
    ['GET', '/api/application/v1/fixtures'],
    ['GET', '/API/Application/v1/fixtures/gamma'],
    ['GET', '/api/%61pplication/v1/fixtures/gamma'],
    ['GET', '/api/%2561pplication/v1/fixtures/gamma'],
  ]) {
    refused(cls(m, u, getHeaders()), 'web_not_found');
  }
  refused(cls('GET', `${BASE}/alpha`, getHeaders(), null), 'web_not_found');
  // These normalize onto a supported route but are not its exact spelling.
  for (const u of [
    `${BASE}/alpha/`,
    '/API/Application/v1/fixtures/alpha',
    '/api/application/v1/fixtures/ALPHA',
    '/api/%61pplication/v1/fixtures/alpha',
    '/api/application/v1/fixtures/al%70ha',
    '/api/application%2Fv1/fixtures/alpha',
    '/api/%2561pplication/v1/fixtures/alpha',
    '/api\\application/v1/fixtures/alpha',
    '/api//application/v1/fixtures/alpha',
    '/api/./application/v1/fixtures/alpha',
    '/x/../api/application/v1/fixtures/alpha',
    'http://h/api/application/v1/fixtures/alpha',
  ]) {
    const r = cls('GET', u, getHeaders());
    assert.equal(r.kind, 'refused', u);
    assert.equal(r.code, 'web_malformed', u);
  }
});

test('supported route with query, fragment or oversize target is malformed', () => {
  for (const u of [
    `${BASE}/alpha?x=1`,
    `${BASE}/alpha?`,
    `${BASE}/alpha#f`,
    `${BASE}/alpha?${'a'.repeat(200)}`,
  ]) {
    refused(cls('GET', u, getHeaders()), 'web_malformed');
  }
});

test('header shape, duplicates, identity headers, bearer and expect refuse', () => {
  const route = `${BASE}/alpha`;
  const bad = [
    ['odd array', ['X-Offscreen-Owner']],
    ['duplicate owner', getHeaders(['x-offscreen-owner', PTAG])],
    ['duplicate cookie', getHeaders(['Cookie', 'sid=1', 'cookie', 'sid=1'])],
    ['duplicate origin', getHeaders(['Origin', ORIGIN, 'origin', ORIGIN])],
    ['bearer', getHeaders(['Authorization', 'Bearer x'])],
    ['expect', getHeaders(['Expect', '100-continue'])],
    ['identity header', getHeaders(['X-Offscreen-User', 'u'])],
    ['bad header name', getHeaders(['Bad Name', 'x'])],
    ['control char in owner', ['X-Offscreen-Owner', `${PTAG}\u0001`]],
    ['CR in value', getHeaders(['X-Other', 'a\r\nb'])],
    ['GET body length', getHeaders(['Content-Length', '3'])],
    ['GET transfer-encoding', getHeaders(['Transfer-Encoding', 'chunked'])],
    ['content-encoding gzip', getHeaders(['Content-Encoding', 'gzip'])],
    ['duplicate cookie pair', getHeaders(['Cookie', 'sid=1; sid=2'])],
    ['cookie without equals', getHeaders(['Cookie', 'sid'])],
    ['cookie empty', getHeaders(['Cookie', ''])],
    ['cookie bad octet', getHeaders(['Cookie', 'sid=a b'])],
    ['cookie quote', getHeaders(['Cookie', 'sid="x"y,'])],
    ['oversize aggregate', getHeaders(['X-Big', 'a'.repeat(17000)])],
  ];
  for (const [label, headers] of bad) {
    const r = cls('GET', route, headers);
    assert.equal(r.kind, 'refused', label);
    assert.equal(r.code, 'web_malformed', label);
  }
  // Content-Encoding identity is accepted.
  assert.equal(
    cls('GET', route, getHeaders(['Content-Encoding', 'identity'])).kind,
    'admitted',
  );
});

test('owner tag precedence and shape', () => {
  const route = `${BASE}/alpha`;
  refused(cls('GET', route, []), 'web_owner_required');
  refused(cls('GET', route, ['X-Offscreen-Owner', 'nope']), 'web_malformed');
  refused(
    cls('GET', route, ['X-Offscreen-Owner', `v1.player.${'A'.repeat(64)}`]),
    'web_malformed',
  );
  refused(
    cls('GET', route, ['X-Offscreen-Owner', `v1.player.${'a'.repeat(63)}`]),
    'web_malformed',
  );
  // Staff tag is syntactically captured by the classifier (writer rejects it).
  assert.equal(cls('GET', route, ['X-Offscreen-Owner', STAG]).kind, 'admitted');
});

test('cookie capture keeps only the exact configured pair', () => {
  const r = cls(
    'GET',
    `${BASE}/alpha`,
    getHeaders(['Cookie', 'other=1; sid=abc; x=2']),
  );
  assert.equal(r.kind, 'admitted');
  assert.equal(r.context.cookie, 'sid=abc');
  const none = cls('GET', `${BASE}/alpha`, getHeaders(['Cookie', 'other=1']));
  assert.equal(none.kind, 'admitted');
  assert.equal(none.context.cookie, null);
  // Name matching is exact, not prefix or case-folded.
  assert.equal(
    cls('GET', `${BASE}/alpha`, getHeaders(['Cookie', 'SID=abc'])).context
      .cookie,
    null,
  );
});

test('POST origin, content-type and framing refusals', () => {
  const route = `${BASE}/compute`;
  const mk = (over) => {
    const h = new Map([
      ['Origin', ORIGIN],
      ['Content-Type', 'application/json'],
      ['Content-Length', '24'],
      ['X-Offscreen-Owner', PTAG],
    ]);
    for (const [k, v] of Object.entries(over)) {
      if (v === null) h.delete(k);
      else h.set(k, v);
    }
    return [...h].flat();
  };
  refused(cls('POST', route, mk({ Origin: null })), 'invalid_origin');
  refused(
    cls('POST', route, mk({ Origin: 'https://evil.test' })),
    'invalid_origin',
  );
  refused(cls('POST', route, mk({ Origin: ORIGIN + '/' })), 'invalid_origin');
  refused(cls('POST', route, mk({ 'Content-Type': null })), 'web_malformed');
  refused(
    cls('POST', route, mk({ 'Content-Type': 'text/plain' })),
    'web_malformed',
  );
  refused(
    cls(
      'POST',
      route,
      mk({ 'Content-Type': 'application/json; charset=utf-8' }),
    ),
    'web_malformed',
  );
  refused(cls('POST', route, mk({ 'Content-Length': null })), 'web_malformed');
  refused(cls('POST', route, mk({ 'Content-Length': '01' })), 'web_malformed');
  refused(cls('POST', route, mk({ 'Content-Length': '-1' })), 'web_malformed');
  refused(cls('POST', route, mk({ 'Content-Length': '1e2' })), 'web_malformed');
  refused(cls('POST', route, mk({ 'Content-Length': '' })), 'web_malformed');
  refused(
    cls('POST', route, [...mk({}), 'Transfer-Encoding', 'chunked']),
    'web_malformed',
  );
  refused(
    cls(
      'POST',
      route,
      mk({ 'Content-Length': null, 'Transfer-Encoding': 'gzip, chunked' }),
    ),
    'web_malformed',
  );
  refused(
    cls(
      'POST',
      route,
      mk({ 'Content-Length': null, 'Transfer-Encoding': 'identity' }),
    ),
    'web_malformed',
  );
  // Origin is checked before owner tag.
  refused(
    cls('POST', route, mk({ Origin: 'x', 'X-Offscreen-Owner': null })),
    'invalid_origin',
  );
  refused(
    cls('POST', route, mk({ 'X-Offscreen-Owner': null })),
    'web_owner_required',
  );
  // Zero length is canonical.
  assert.deepEqual(
    cls('POST', route, mk({ 'Content-Length': '0' })).context.framing,
    { kind: 'length', bytes: 0 },
  );
});

test('compute grammar accepts only exact compact canonical bytes', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.deepEqual(decodeCompute(enc('{"left":1,"right":2}')), {
    left: 1,
    right: 2,
  });
  assert.deepEqual(decodeCompute(enc('{"left":0,"right":999}')), {
    left: 0,
    right: 999,
  });
  const invalid = [
    '',
    '{}',
    '{"right":2,"left":1}',
    '{"left":1,"right":2,"x":3}',
    '{"left": 1,"right":2}',
    '{"left":1,"right":2}\n',
    ' {"left":1,"right":2}',
    '{"left":01,"right":2}',
    '{"left":-1,"right":2}',
    '{"left":1000,"right":2}',
    '{"left":1.0,"right":2}',
    '{"left":1e1,"right":2}',
    '{"left":"1","right":2}',
    '{"left":1,"right":2}{"left":1,"right":2}',
    '﻿{"left":1,"right":2}',
    '{"left":1,"left":1,"right":2}',
    '{"left":1,"right":2} ',
  ];
  for (const s of invalid)
    assert.equal(decodeCompute(enc(s)), null, JSON.stringify(s));
  assert.equal(decodeCompute(new Uint8Array([0xff, 0xfe])), null);
  assert.equal(
    decodeCompute(
      new Uint8Array([0xef, 0xbb, 0xbf, ...enc('{"left":1,"right":2}')]),
    ),
    null,
  );
  assert.equal(decodeCompute(new Uint8Array(1025)), null);
  assert.equal(decodeCompute(enc('x'.repeat(2000))), null);
  assert.equal(decodeCompute('{"left":1,"right":2}'), null);
});

test('projection is exact and mismatches throw', () => {
  assert.deepEqual(projectFixture('alpha', null), {
    fixtureId: 'alpha',
    label: 'Alpha fixture',
  });
  assert.deepEqual(projectFixture('beta', null), {
    fixtureId: 'beta',
    label: 'Beta fixture',
  });
  assert.deepEqual(projectFixture('compute', { left: 400, right: 599 }), {
    sum: 999,
  });
  assert.throws(() => projectFixture('alpha', { left: 1, right: 1 }));
  assert.throws(() => projectFixture('compute', null));
});

test('refusal status table is exact', () => {
  const table = {
    web_malformed: 400,
    unauthenticated: 401,
    invalid_origin: 403,
    web_forbidden: 403,
    web_not_found: 404,
    web_owner_changed: 409,
    web_body_too_large: 413,
    web_owner_required: 428,
    web_rate_limited: 429,
    web_unavailable: 503,
  };
  for (const [code, status] of Object.entries(table))
    assert.equal(statusForRefusal(code), status, code);
});

// Loopback contrast: real node writer, raw client so headers are observed as sent.
function withServer(handler, fn) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', async () => {
      try {
        resolve(await fn(server.address().port));
      } catch (e) {
        reject(e);
      } finally {
        server.closeAllConnections?.();
        server.close();
      }
    });
  });
}
function request(port, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: '/', headers, agent: false },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            raw: res.rawHeaders,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

test('loopback 200: exact status, body bytes and headers; conditional GET ignored', async () => {
  const dto = { fixtureId: 'alpha', label: 'Alpha fixture' };
  const expected = Buffer.from('{"fixtureId":"alpha","label":"Alpha fixture"}');
  await withServer(
    (req, res) => {
      // Pre-seeded forbidden headers must be stripped.
      res.setHeader('Set-Cookie', 'a=b');
      res.setHeader('ETag', '"x"');
      res.setHeader('Location', '/x');
      res.setHeader('Last-Modified', 'Mon, 01 Jan 2024 00:00:00 GMT');
      assert.equal(writeFixtureReply(res, { dto, ownerTag: PTAG }), true);
    },
    async (port) => {
      for (const cond of [
        {},
        { 'If-None-Match': '*' },
        { 'If-None-Match': '"x"' },
        { 'If-Modified-Since': 'Mon, 01 Jan 2099 00:00:00 GMT' },
        { 'If-Match': '"z"' },
      ]) {
        const r = await request(port, { headers: cond });
        assert.equal(r.status, 200, JSON.stringify(cond));
        assert.deepEqual(r.body, expected);
        assert.equal(
          r.headers['content-type'],
          'application/json; charset=utf-8',
        );
        assert.equal(r.headers['content-length'], String(expected.byteLength));
        assert.equal(r.headers['cache-control'], 'no-store');
        assert.equal(r.headers['x-offscreen-web-protocol'], '1');
        assert.equal(r.headers['x-offscreen-owner'], PTAG);
        for (const h of ['set-cookie', 'location', 'etag', 'last-modified'])
          assert.equal(r.headers[h], undefined, h);
      }
    },
  );
});

test('loopback compute 200 length is byte-exact', async () => {
  await withServer(
    (req, res) => {
      writeFixtureReply(res, {
        dto: projectFixture('compute', { left: 999, right: 999 }),
        ownerTag: PTAG,
      });
    },
    async (port) => {
      const r = await request(port);
      assert.equal(r.body.toString(), '{"sum":1998}');
      assert.equal(r.headers['content-length'], '12');
    },
  );
});

test('loopback refusals: {code} body, mapped status, no owner tag, connection close', async () => {
  const codes = [
    'web_malformed',
    'unauthenticated',
    'invalid_origin',
    'web_forbidden',
    'web_not_found',
    'web_owner_changed',
    'web_body_too_large',
    'web_owner_required',
    'web_rate_limited',
    'web_unavailable',
  ];
  let i = 0;
  await withServer(
    (req, res) => {
      const code = codes[i++];
      res.setHeader('X-Offscreen-Owner', PTAG);
      res.setHeader('Set-Cookie', 'a=b');
      writeFixtureReply(res, { code }, code === 'web_body_too_large');
    },
    async (port) => {
      for (const code of codes) {
        const r = await request(port);
        assert.equal(r.status, statusForRefusal(code), code);
        assert.deepEqual(r.body, Buffer.from(JSON.stringify({ code })));
        assert.equal(
          r.headers['content-type'],
          'application/json; charset=utf-8',
        );
        assert.equal(r.headers['content-length'], String(r.body.byteLength));
        assert.equal(r.headers['cache-control'], 'no-store');
        assert.equal(r.headers['x-offscreen-web-protocol'], '1');
        assert.equal(
          r.headers['x-offscreen-owner'],
          undefined,
          `${code} owner tag`,
        );
        assert.equal(r.headers['set-cookie'], undefined);
        if (code === 'web_body_too_large')
          assert.equal(r.headers.connection, 'close');
      }
    },
  );
});

test('writer rejects bad status/tag/dto and never emits a tag on error', async () => {
  const cases = [
    { dto: { fixtureId: 'alpha', label: 'Alpha fixture' }, ownerTag: STAG },
    {
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
      ownerTag: 'v1.player.' + 'A'.repeat(64),
    },
    {
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
      ownerTag: PTAG + '\n',
    },
    {
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
      ownerTag: undefined,
    },
    { dto: { sum: 1, pad: 'x'.repeat(5000) }, ownerTag: PTAG },
    { code: 'not_a_code' },
  ];
  let i = 0;
  await withServer(
    (req, res) => {
      assert.equal(writeFixtureReply(res, cases[i++]), true);
    },
    async (port) => {
      for (let n = 0; n < cases.length; n += 1) {
        const r = await request(port);
        assert.equal(r.status, 503, `case ${n}`);
        assert.deepEqual(
          r.body.length > 0 && JSON.parse(r.body.toString()).code !== undefined,
          true,
        );
        assert.equal(
          r.headers['x-offscreen-owner'],
          undefined,
          `case ${n} tag`,
        );
        assert.equal(r.headers.etag, undefined);
      }
    },
  );
});

test('writer never writes a second status once committed or lost', async () => {
  let results;
  await withServer(
    (req, res) => {
      const first = writeFixtureReply(res, { dto: { sum: 1 }, ownerTag: PTAG });
      const second = writeFixtureReply(res, { code: 'web_forbidden' });
      results = [first, second];
    },
    async (port) => {
      const r = await request(port);
      assert.equal(r.status, 200);
      assert.equal(r.body.toString(), '{"sum":1}');
      assert.deepEqual(results, [true, false]);
    },
  );
  let partial;
  await withServer(
    (req, res) => {
      res.writeHead(200);
      res.write('x');
      partial = writeFixtureReply(res, { code: 'web_forbidden' });
    },
    async (port) => {
      await request(port).catch(() => undefined);
      assert.equal(partial, false);
    },
  );
  let lost;
  await withServer(
    (req, res) => {
      res.destroy();
      lost = writeFixtureReply(res, { dto: { sum: 1 }, ownerTag: PTAG });
    },
    async (port) => {
      await request(port).catch(() => undefined);
      assert.equal(lost, false);
    },
  );
});
