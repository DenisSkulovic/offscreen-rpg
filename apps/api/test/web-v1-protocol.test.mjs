import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchWebV1,
} from '../dist/src/modules/auth/web-v1-protocol.js';
import {
  derivePlayerOwnerTag,
  deriveStaffOwnerTag,
  webOwnerTagPurpose,
  webOwnerTagsEqual,
} from '../dist/src/modules/auth/web-owner-tag.js';
import {
  admitOwner,
  attachWebV1Context,
  getWebV1Context,
  setTransitionOwnerTag,
} from '../dist/src/modules/auth/web-v1-context.js';

const HEX = 'a'.repeat(64);
const PTAG = `v1.player.${HEX}`;
const STAG = `v1.staff.${HEX}`;
const OWNER = 'x-offscreen-owner';
const hdr = (tag) => (tag === undefined ? [] : ['X-Offscreen-Owner', tag]);
const m = (method, url, headers = []) => matchWebV1(method, url, headers);

// [method, template path, purpose, mode]
const ADMITTED = [
  ['GET', '/me', 'player', 'bootstrap'],
  ['GET', '/admin/me', 'staff', 'bootstrap'],
  ['POST', '/session/refresh', 'player', 'refresh'],
  ['POST', '/session/sign-out', 'player', 'sign-out'],
  ['GET', '/stories', 'player', 'ordinary'],
  ['GET', '/stories/s1', 'player', 'ordinary'],
  ['GET', '/stories/s1/settings', 'player', 'ordinary'],
  ['GET', '/stories/s1/history', 'player', 'ordinary'],
  ['GET', '/stories/s1/scenes/3', 'player', 'ordinary'],
  ['GET', '/stories/s1/resolutions/op1/receipt', 'player', 'ordinary'],
  ['GET', '/stories/launch/op1', 'player', 'ordinary'],
  ['PUT', '/stories/launch/op1', 'player', 'ordinary'],
  ['GET', '/stories/presets/catalogue', 'player', 'ordinary'],
  ['GET', '/stories/presets', 'player', 'ordinary'],
  ['PUT', '/stories/presets/p1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/start', 'player', 'ordinary'],
  ['PUT', '/stories/s1/forks/f1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/resolutions/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/controls/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/retries/r1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/settings/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/actions/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/activity-controls/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/action-execution-controls/op1', 'player', 'ordinary'],
  ['PUT', '/stories/s1/accepted-plan-controls/op1', 'player', 'ordinary'],
  ['GET', '/drafts', 'player', 'ordinary'],
  ['GET', '/drafts/d1', 'player', 'ordinary'],
  ['GET', '/drafts/d1/openings/latest', 'player', 'ordinary'],
  ['GET', '/drafts/d1/openings/catalogue', 'player', 'ordinary'],
  ['PUT', '/drafts/d1', 'player', 'ordinary'],
  ['PUT', '/drafts/d1/openings/o1', 'player', 'ordinary'],
  ['GET', '/storytellers', 'player', 'ordinary'],
  ['GET', '/terminal-auth/pairings/p1/consent', 'player', 'ordinary'],
  ['POST', '/terminal-auth/pairings/p1/approve', 'player', 'ordinary'],
  ['POST', '/admin/session/enter', 'player', 'staff-enter'],
  ['POST', '/admin/session/exit', 'staff', 'staff-exit'],
  ['GET', '/admin/players', 'staff', 'ordinary'],
  ['GET', '/admin/players/p1', 'staff', 'ordinary'],
  ['GET', '/admin/players/p1/campaigns', 'staff', 'ordinary'],
  ['GET', '/admin/campaigns/c1/operations', 'staff', 'ordinary'],
  ['GET', '/admin/operations/op1', 'staff', 'ordinary'],
  ['GET', '/admin/usage/status', 'staff', 'ordinary'],
  ['GET', '/admin/staff/st1/access', 'staff', 'ordinary'],
  ['GET', '/admin/audit', 'staff', 'ordinary'],
  ['GET', '/admin/cases', 'staff', 'ordinary'],
  ['GET', '/admin/cases/k1/campaigns/c1/situation', 'staff', 'ordinary'],
  ['POST', '/admin/cases', 'staff', 'ordinary'],
  ['PUT', '/stories/s1/chamber', 'player', 'ordinary'],
  ['PUT', '/stories/s1/responses/op1', 'player', 'ordinary'],
  ['GET', '/chamber-tools/stories/s1', 'player', 'ordinary'],
  ['GET', '/chamber-tools/qa/cases', 'player', 'ordinary'],
  ['GET', '/chamber-tools/qa/runs', 'player', 'ordinary'],
  ['GET', '/chamber-tools/qa/runs/r1', 'player', 'ordinary'],
  ['GET', '/chamber-tools/qa/runs/r1/evidence', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/qa/runs/r1', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/qa/runs/r1/stages/g1', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/qa/runs/r1/finalization', 'player', 'ordinary'],
  ['GET', '/chamber-tools/lab/commands', 'player', 'ordinary'],
  ['GET', '/chamber-tools/lab/scenarios', 'player', 'ordinary'],
  ['GET', '/chamber-tools/lab/runs/r1', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/lab/runs', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/lab/runs/r1/commands/c1', 'player', 'ordinary'],
  ['PUT', '/chamber-tools/lab/runs/r1/replay/op1', 'player', 'ordinary'],
];

for (const [method, path, purpose, mode] of ADMITTED) {
  test(`admits ${method} ${path}`, () => {
    const tag = purpose === 'staff' ? STAG : PTAG;
    const r = m(method, `/api/web/v1${path}`, hdr(tag));
    assert.equal(r.kind, 'admitted');
    assert.equal(r.canonicalUrl, `/api${path}`);
    assert.equal(r.purpose, purpose);
    assert.equal(r.mode, mode);
    assert.equal(r.expectedTag, tag);
  });
}

test('admitted rows have no wrong-method alias', () => {
  const others = { GET: ['POST', 'PUT', 'DELETE', 'PATCH'], POST: ['GET', 'PUT', 'DELETE'], PUT: ['GET', 'POST', 'DELETE'] };
  for (const [method, path] of ADMITTED) {
    for (const wrong of others[method]) {
      const has = ADMITTED.some(([mm, pp]) => mm === wrong && pp === path);
      if (has) continue;
      // Literal GET sibling paths legitimately match a dynamic PUT template.
      if (wrong === 'PUT' && ['/stories/presets/catalogue', '/drafts/d1/openings/latest', '/drafts/d1/openings/catalogue'].includes(path)) continue;
      const r = m(wrong, `/api/web/v1${path}`, hdr(PTAG));
      assert.notEqual(r.kind, 'admitted', `${wrong} ${path}`);
      assert.notEqual(r.kind, 'legacy', `${wrong} ${path}`);
    }
  }
});

// Deliberate exclusions: existing routes not in the alias map.
const EXCLUDED = [
  ['POST', '/stories'],
  ['DELETE', '/stories/s1'],
  ['POST', '/auth/login'],
  ['GET', '/auth/login'],
  ['GET', '/terminal-auth/pairings'],
  ['POST', '/terminal-auth/pairings'],
  ['POST', '/terminal-auth/pairings/p1/token'],
  ['GET', '/health'],
  ['GET', '/admin/session/enter'],
  ['GET', '/session/refresh'],
  ['PUT', '/me'],
  ['GET', '/stories/s1/unknown'],
  ['GET', '/stories/s1/updates/extra'],
];
for (const [method, path] of EXCLUDED) {
  test(`excludes ${method} ${path}`, () => {
    const r = m(method, `/api/web/v1${path}`, hdr(PTAG));
    assert.equal(r.kind, 'refused');
    assert.equal(r.status, 404);
    assert.equal(r.code, 'web_not_found');
  });
}

test('namespace root and empty/trailing/double slash are not found', () => {
  for (const url of ['/api/web/v1', '/api/web/v1/', '/api/web/v1/stories/', '/api/web/v1//stories']) {
    const r = m('GET', url, hdr(PTAG));
    assert.equal(r.kind, 'refused', url);
    assert.equal(r.status, 404, url);
  }
});

test('legacy paths are unchanged', () => {
  const legacy = [
    '/api/stories', '/api/me', '/health', '/', '/api/web', '/api/web/v10/stories',
    '/api/web/v1x/stories', '/api/web/v2/stories', '/api/webv1/stories',
    '/api/stories?ownerTag=zzz', '/x/api/web/v1/stories',
  ];
  for (const url of legacy) {
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      assert.deepEqual(m(method, url, []), { kind: 'legacy' }, `${method} ${url}`);
    }
  }
  // Even with a bearer header, legacy remains legacy.
  assert.deepEqual(m('GET', '/api/stories', ['Authorization', 'Bearer x']), { kind: 'legacy' });
});

test('no alias from encoded, cased, nested or dotted namespace spellings', () => {
  const urls = [
    '/api/web/v1%2Fstories',
    '/api%2Fweb%2Fv1/stories',
    '/api/web/%76%31/stories',
    '/API/WEB/V1/stories',
    '/api/Web/v1/stories',
    '/api//web/v1/stories',
    '/api/./web/v1/stories',
    '/api/x/../web/v1/stories',
    '/api\\web\\v1\\stories',
    '/api/web/v1/../v1/stories',
    '/api/%2e%2e/api/web/v1/stories',
    'http://host/api/web/v1/stories',
    '//api/web/v1/stories',
  ];
  for (const url of urls) {
    const r = m('GET', url, hdr(PTAG));
    assert.notEqual(r.kind, 'admitted', url);
    assert.notEqual(r.kind, 'legacy', url);
  }
});

test('nested/near prefix without normalization to the namespace stays legacy', () => {
  for (const url of ['/api/web/v1x', '/api/web/v1-stories', '/prefix/api/web/v1/stories']) {
    assert.equal(m('GET', url, hdr(PTAG)).kind, 'legacy', url);
  }
});

test('encoded slash, dot and traversal in dynamic segment are malformed', () => {
  for (const seg of ['a%2Fb', 'a%2fb', '%2e', '%2E%2E', '..', '.', 'a%5Cb', 'a%00b', '%', '%zz', 'a%252Fb', 'a b', 'a;b']) {
    const r = m('GET', `/api/web/v1/stories/${seg}`, hdr(PTAG));
    assert.equal(r.kind, 'refused', seg);
    assert.equal(r.status, 400, seg);
    assert.equal(r.code, 'web_malformed', seg);
  }
});

test('benign percent-encoded dynamic segment is preserved raw', () => {
  const r = m('GET', '/api/web/v1/stories/caf%C3%A9', hdr(PTAG));
  assert.equal(r.kind, 'admitted');
  assert.equal(r.canonicalUrl, '/api/stories/caf%C3%A9');
});

test('literal routes win over dynamic siblings', () => {
  assert.equal(m('GET', '/api/web/v1/stories/presets', hdr(PTAG)).canonicalUrl, '/api/stories/presets');
  assert.equal(m('GET', '/api/web/v1/stories/launch/o1', hdr(PTAG)).canonicalUrl, '/api/stories/launch/o1');
  // 'launch' with no operation id is the dynamic story id, not the launch route.
  assert.equal(m('GET', '/api/web/v1/stories/launch', hdr(PTAG)).mode, 'ordinary');
});

test('query bytes are preserved for non-stream routes', () => {
  const q = 'a=1&b=%7Efoo&c&d=x+y&a=2&e=%20';
  const r = m('GET', `/api/web/v1/stories?${q}`, hdr(PTAG));
  assert.equal(r.kind, 'admitted');
  assert.equal(r.canonicalUrl, `/api/stories?${q}`);
  assert.equal(m('GET', '/api/web/v1/stories?', hdr(PTAG)).canonicalUrl, '/api/stories');
});

test('ownerTag in query on a non-stream route is malformed, including encoded name', () => {
  for (const q of [`ownerTag=${PTAG}`, `x=1&ownerTag=${PTAG}`, `owner%54ag=${PTAG}`, 'ownerTag']) {
    const r = m('GET', `/api/web/v1/stories?${q}`, hdr(PTAG));
    assert.equal(r.status, 400, q);
    assert.equal(r.code, 'web_malformed', q);
  }
});

test('SSE takes the tag from the query only and preserves other query bytes', () => {
  const r = m('GET', `/api/web/v1/stories/s1/updates?a=%7E1&ownerTag=${PTAG}&b=2&c`, []);
  assert.equal(r.kind, 'admitted');
  assert.equal(r.mode, 'stream');
  assert.equal(r.purpose, 'player');
  assert.equal(r.expectedTag, PTAG);
  assert.equal(r.canonicalUrl, '/api/stories/s1/updates?a=%7E1&b=2&c');
  const only = m('GET', `/api/web/v1/stories/s1/updates?ownerTag=${PTAG}`, []);
  assert.equal(only.canonicalUrl, '/api/stories/s1/updates');
});

test('SSE refusals: missing tag, duplicate tag, mixed header/query, bad tag', () => {
  const base = '/api/web/v1/stories/s1/updates';
  let r = m('GET', base, []);
  assert.deepEqual([r.kind, r.status, r.code], ['refused', 428, 'web_owner_required']);
  r = m('GET', `${base}?a=1`, []);
  assert.equal(r.status, 428);
  r = m('GET', `${base}?ownerTag=${PTAG}&ownerTag=${PTAG}`, []);
  assert.deepEqual([r.status, r.code], [400, 'web_malformed']);
  r = m('GET', `${base}?ownerTag=${PTAG}`, hdr(PTAG));
  assert.deepEqual([r.status, r.code], [400, 'web_malformed']);
  r = m('GET', base, hdr(PTAG));
  assert.deepEqual([r.status, r.code], [400, 'web_malformed']);
  r = m('GET', `${base}?ownerTag=nope`, []);
  assert.deepEqual([r.status, r.code], [400, 'web_malformed']);
  r = m('GET', `${base}?ownerTag=`, []);
  assert.deepEqual([r.status, r.code], [400, 'web_malformed']);
});

test('non-bootstrap routes without header refuse 428; bootstrap admits without tag', () => {
  for (const [method, path, , mode] of ADMITTED) {
    if (mode === 'stream') continue;
    const r = m(method, `/api/web/v1${path}`, []);
    if (mode === 'bootstrap') {
      assert.equal(r.kind, 'admitted', path);
      assert.equal(r.expectedTag, undefined, path);
    } else {
      assert.deepEqual([r.kind, r.status, r.code], ['refused', 428, 'web_owner_required'], path);
    }
  }
});

test('bootstrap with a presented valid tag keeps it as expectedTag', () => {
  assert.equal(m('GET', '/api/web/v1/me', hdr(PTAG)).expectedTag, PTAG);
});

test('duplicate owner header (any case, any value) is rejected', () => {
  for (const headers of [
    ['X-Offscreen-Owner', PTAG, 'X-Offscreen-Owner', PTAG],
    ['x-offscreen-owner', PTAG, 'X-OFFSCREEN-OWNER', STAG],
    ['X-Offscreen-Owner', PTAG, 'x-offscreen-owner', ''],
  ]) {
    for (const path of ['/stories', '/me']) {
      const r = m('GET', `/api/web/v1${path}`, headers);
      assert.deepEqual([r.kind, r.status, r.code], ['refused', 400, 'web_malformed']);
    }
  }
});

test('malformed owner tag values are rejected', () => {
  const bad = ['', 'v1.player.', `v2.player.${HEX}`, `v1.admin.${HEX}`, `v1.player.${'A'.repeat(64)}`,
    `v1.player.${'a'.repeat(63)}`, `v1.player.${'a'.repeat(65)}`, ` ${PTAG}`, `${PTAG} `, `${PTAG}\n`, `${PTAG},${PTAG}`, 'Bearer x'];
  for (const tag of bad) {
    const r = m('GET', '/api/web/v1/stories', ['X-Offscreen-Owner', tag]);
    assert.deepEqual([r.status, r.code], [400, 'web_malformed'], JSON.stringify(tag));
  }
});

test('bearer authorization is refused on admitted routes, any case, any count', () => {
  for (const headers of [
    ['Authorization', 'Bearer abc', 'X-Offscreen-Owner', PTAG],
    ['authorization', 'x', 'X-Offscreen-Owner', PTAG],
    ['AUTHORIZATION', '', 'X-Offscreen-Owner', PTAG],
    ['Authorization', 'a', 'Authorization', 'b', 'X-Offscreen-Owner', PTAG],
  ]) {
    const r = m('GET', '/api/web/v1/stories', headers);
    assert.deepEqual([r.kind, r.status, r.code], ['refused', 400, 'web_malformed']);
  }
  const r = m('GET', '/api/web/v1/me', ['Authorization', 'Bearer abc']);
  assert.equal(r.status, 400);
});

test('fragment in target is malformed', () => {
  assert.equal(m('GET', '/api/web/v1/stories#x', hdr(PTAG)).status, 400);
});

test('rawHeaders values are not confused with names', () => {
  // A value that equals the owner header name must not count as a header.
  const r = m('GET', '/api/web/v1/stories', ['X-Other', OWNER, 'X-Offscreen-Owner', PTAG]);
  assert.equal(r.kind, 'admitted');
});

test('match results are frozen', () => {
  assert.ok(Object.isFrozen(m('GET', '/api/web/v1/stories', hdr(PTAG))));
  assert.ok(Object.isFrozen(m('GET', '/api/web/v1/stories', [])));
});

// ---- tag primitives ----
const SECRET = 'synthetic-test-secret-not-real';
const P = { userId: 'user-SRC-1', sessionId: 'sess-SRC-1' };
const S = {
  authUserId: 'user-SRC-1',
  authSessionId: 'sess-SRC-1',
  adminSessionId: 'admin-SRC-1',
  staffPrincipalId: 'staff-SRC-1',
  accessEpoch: 4,
};

test('player tag is deterministic, shaped and matches the protocol pattern', () => {
  const a = derivePlayerOwnerTag(SECRET, P);
  assert.equal(a, derivePlayerOwnerTag(SECRET, { ...P }));
  assert.match(a, /^v1\.player\.[0-9a-f]{64}$/);
  assert.equal(webOwnerTagPurpose(a), 'player');
  assert.equal(m('GET', '/api/web/v1/stories', hdr(a)).kind, 'admitted');
});

test('staff tag is deterministic, shaped and purposed', () => {
  const a = deriveStaffOwnerTag(SECRET, S);
  assert.equal(a, deriveStaffOwnerTag(SECRET, { ...S }));
  assert.match(a, /^v1\.staff\.[0-9a-f]{64}$/);
  assert.equal(webOwnerTagPurpose(a), 'staff');
  assert.equal(webOwnerTagPurpose('v2.player.x'), undefined);
});

test('purpose, user, session, admin session, principal, epoch and rotation differentiate tags', () => {
  const base = derivePlayerOwnerTag(SECRET, P);
  const variants = [
    derivePlayerOwnerTag(SECRET, { ...P, userId: 'user-2' }),
    derivePlayerOwnerTag(SECRET, { ...P, sessionId: 'sess-2' }),
    derivePlayerOwnerTag('rotated-secret', P),
  ];
  const sbase = deriveStaffOwnerTag(SECRET, S);
  const svariants = [
    deriveStaffOwnerTag(SECRET, { ...S, authUserId: 'u2' }),
    deriveStaffOwnerTag(SECRET, { ...S, authSessionId: 's2' }),
    deriveStaffOwnerTag(SECRET, { ...S, adminSessionId: 'a2' }),
    deriveStaffOwnerTag(SECRET, { ...S, staffPrincipalId: 'p2' }),
    deriveStaffOwnerTag(SECRET, { ...S, accessEpoch: 5 }),
    deriveStaffOwnerTag('rotated-secret', S),
  ];
  const all = [base, ...variants, sbase, ...svariants];
  assert.equal(new Set(all).size, all.length);
  // Same digest input must not collide across purposes.
  assert.notEqual(base.split('.')[2], sbase.split('.')[2]);
});

test('tuple encoding is unambiguous across field boundaries', () => {
  assert.notEqual(
    derivePlayerOwnerTag(SECRET, { userId: 'ab', sessionId: 'c' }),
    derivePlayerOwnerTag(SECRET, { userId: 'a', sessionId: 'bc' }),
  );
});

test('tags never contain source identifiers or the secret', () => {
  const tags = [derivePlayerOwnerTag(SECRET, P), deriveStaffOwnerTag(SECRET, S)];
  const needles = [...Object.values(P), ...Object.values(S).filter((v) => typeof v === 'string'), SECRET, 'SRC'];
  for (const tag of tags) {
    for (const n of needles) assert.ok(!tag.includes(n), `${tag} contains ${n}`);
  }
});

test('missing secret or identifiers throw', () => {
  assert.throws(() => derivePlayerOwnerTag('', P));
  assert.throws(() => derivePlayerOwnerTag(undefined, P));
  assert.throws(() => derivePlayerOwnerTag(SECRET, { ...P, userId: '' }));
  assert.throws(() => derivePlayerOwnerTag(SECRET, { ...P, sessionId: undefined }));
  assert.throws(() => deriveStaffOwnerTag(SECRET, { ...S, accessEpoch: 1.5 }));
  assert.throws(() => deriveStaffOwnerTag(SECRET, { ...S, accessEpoch: NaN }));
  assert.throws(() => deriveStaffOwnerTag(SECRET, { ...S, adminSessionId: '' }));
});

test('webOwnerTagsEqual compares exactly', () => {
  const a = derivePlayerOwnerTag(SECRET, P);
  assert.equal(webOwnerTagsEqual(a, a), true);
  assert.equal(webOwnerTagsEqual(a, derivePlayerOwnerTag(SECRET, { ...P, sessionId: 'z' })), false);
  assert.equal(webOwnerTagsEqual(a, a.slice(0, -1)), false);
  assert.equal(webOwnerTagsEqual('', a), false);
});

// ---- context ----
function ctx(init) {
  const headers = {};
  const written = [];
  const context = attachWebV1Context(headers, { ...init, setOwnerHeader: (v) => written.push(v) });
  return { headers, written, context };
}

test('context is keyed by the actual headers object only', () => {
  const { headers, context } = ctx({ purpose: 'player', mode: 'ordinary' });
  assert.equal(getWebV1Context(headers), context);
  assert.equal(getWebV1Context({}), undefined);
  // Attacker-set header lookalike on another object cannot create context.
  assert.equal(getWebV1Context({ 'x-offscreen-owner': PTAG, 'x-offscreen-web-context': '1' }), undefined);
  assert.throws(() => attachWebV1Context(headers, { purpose: 'player', mode: 'ordinary', setOwnerHeader() {} }));
});

test('admitOwner writes one header on match and refuses mismatch with 409 and no header', () => {
  const tag = derivePlayerOwnerTag(SECRET, P);
  const ok = ctx({ purpose: 'player', mode: 'ordinary', expectedTag: tag });
  admitOwner(ok.context, tag);
  admitOwner(ok.context, tag);
  assert.deepEqual(ok.written, [tag]);
  assert.equal(ok.context.admittedTag(), tag);

  const other = derivePlayerOwnerTag(SECRET, { ...P, sessionId: 'new' });
  const bad = ctx({ purpose: 'player', mode: 'ordinary', expectedTag: tag });
  assert.throws(() => admitOwner(bad.context, other), (e) => e.getStatus() === 409 && e.getResponse().code === 'web_owner_changed' && !JSON.stringify(e.getResponse()).includes(other));
  assert.deepEqual(bad.written, []);
  assert.equal(bad.context.admittedTag(), undefined);
});

test('staff re-entry (new admin session) changes the tag and is refused against the old one', () => {
  const old = deriveStaffOwnerTag(SECRET, S);
  const reentry = deriveStaffOwnerTag(SECRET, { ...S, adminSessionId: 'admin-2' });
  const c = ctx({ purpose: 'staff', mode: 'ordinary', expectedTag: old });
  assert.throws(() => admitOwner(c.context, reentry), (e) => e.getStatus() === 409);
  assert.deepEqual(c.written, []);
});

test('wrong-purpose derived tag is refused', () => {
  const c = ctx({ purpose: 'staff', mode: 'bootstrap' });
  assert.throws(() => admitOwner(c.context, derivePlayerOwnerTag(SECRET, P)), (e) => e.getStatus() === 409);
  assert.deepEqual(c.written, []);
});

test('bootstrap admits without expected tag and writes derived tag', () => {
  const tag = derivePlayerOwnerTag(SECRET, P);
  const c = ctx({ purpose: 'player', mode: 'bootstrap' });
  admitOwner(c.context, tag);
  assert.deepEqual(c.written, [tag]);
});

test('transition modes do not auto-write; override writes once; ordinary cannot override', () => {
  const tag = derivePlayerOwnerTag(SECRET, P);
  const next = derivePlayerOwnerTag(SECRET, { ...P, sessionId: 'next' });
  const c = ctx({ purpose: 'player', mode: 'refresh', expectedTag: tag });
  admitOwner(c.context, tag);
  assert.deepEqual(c.written, []);
  setTransitionOwnerTag(c.context, next);
  assert.deepEqual(c.written, [next]);
  assert.throws(() => setTransitionOwnerTag(c.context, next));
  const o = ctx({ purpose: 'player', mode: 'ordinary' });
  assert.throws(() => setTransitionOwnerTag(o.context, next));
  assert.deepEqual(o.written, []);
});

test('resolve single-flights per slot and per request', async () => {
  const a = ctx({ purpose: 'player', mode: 'ordinary' });
  const b = ctx({ purpose: 'player', mode: 'ordinary' });
  let calls = 0;
  const f = async () => ++calls;
  const [x, y] = await Promise.all([a.context.resolve('player', f), a.context.resolve('player', f)]);
  assert.equal(x, y);
  assert.equal(calls, 1);
  await a.context.resolve('staff', f);
  assert.equal(calls, 2);
  await b.context.resolve('player', f);
  assert.equal(calls, 3);
});
