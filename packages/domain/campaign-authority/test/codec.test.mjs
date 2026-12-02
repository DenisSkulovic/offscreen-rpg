// D04-E1-17.T01: actual compiled server codec / tuple parsers / bounds, offline, no database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { decodeExact, encodeExact, captureDecoded } from '../dist/server/codec.js';
import { CampaignAuthorityFailure, fail } from '../dist/server/errors.js';
import {
  COLUMN_PREFIX_BYTES,
  EVENT_MAX_ORDINAL,
  checkProspectiveRow,
  checkRow,
  logicalRowBytes,
  precheckHeadroom,
  prospectiveRowBytes,
  recoverySlotAdditions,
} from '../dist/server/bounds.js';
import * as T from '../dist/server/tuples.js';

// ---- vectors (valid UUIDv4 / lowercase sha) ----
const u = (n) => `${String(n).padStart(8, '0')}-1111-4111-8111-${String(n).padStart(12, '0')}`;
const sha = (c) => c.repeat(64);
const OWNER = 'user_abc123';
const scope = [OWNER, u(1), u(2), u(3)];
const F = (n, c) => [u(n), sha(c)];
const D = (n) => [u(n), u(n + 1), sha('d'), 1];
const R = (n) => [u(n), u(n + 1), sha('e'), 'library.root.v1'];
const member = (n, path = 'world/fixture-map.md') => [R(n), path, 'map', u(n + 2), u(n + 3), D(n + 4)];
const choice = (id) => [id, 'inspect-latch', 'Look at the latch', 'Inspect the latch', null];
const decisionBase = (id = u(9)) => ['decision', 1, u(7), u(8), id, D(20), choice(id)];
const openingPlan = () => ['narrative.fixture-plan.v1', scope, sha('a'), u(4), 'opening', ['opening', 0], null, null, null];
const latchPlan = () => [
  'narrative.fixture-plan.v1', scope, sha('a'), u(4), 'inspect-latch', decisionBase(), ['local', member(30)],
  [u(40), u(41), u(42), 'world/fixture-latch.md'], null,
];

const expectFail = (fn, code) =>
  assert.throws(fn, (e) => e instanceof CampaignAuthorityFailure && e.code === code && e.name === 'CampaignAuthorityFailure');
const sha256Of = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

// ---- captureDecoded ----
test('captureDecoded: detached null-prototype copy of plain data', () => {
  const input = { a: [1, 'x', null, true], b: { c: 'd' } };
  const out = captureDecoded(input, 1024);
  assert.equal(Object.getPrototypeOf(out), null);
  assert.equal(Object.getPrototypeOf(out.b), null);
  assert.deepEqual(JSON.parse(JSON.stringify(out)), input);
  input.a.push(9);
  assert.equal(out.a.length, 4);
  assert.notEqual(out.a, input.a);
  assert.deepEqual(captureDecoded(Object.assign(Object.create(null), { k: 1 }), 64).k, 1);
});

test('captureDecoded: getter is refused and never invoked', () => {
  let calls = 0;
  const o = {};
  Object.defineProperty(o, 'g', { enumerable: true, get() { calls += 1; return 1; } });
  expectFail(() => captureDecoded(o, 1024), 'unsafe-input');
  const arr = [1];
  Object.defineProperty(arr, 0, { enumerable: true, get() { calls += 1; return 1; } });
  expectFail(() => captureDecoded(arr, 1024), 'unsafe-input');
  assert.equal(calls, 0);
});

test('captureDecoded: proxy (object and array) refused with no trap invoked', () => {
  let traps = 0;
  const handler = new Proxy({}, { get() { traps += 1; return undefined; } });
  expectFail(() => captureDecoded(new Proxy({ a: 1 }, handler), 1024), 'unsafe-input');
  expectFail(() => captureDecoded(new Proxy([1], handler), 1024), 'unsafe-input');
  expectFail(() => captureDecoded({ nested: new Proxy({}, handler) }, 1024), 'unsafe-input');
  assert.equal(traps, 0);
});

test('captureDecoded: toJSON/function/symbol/undefined/bigint/non-plain are refused, toJSON not called', () => {
  let calls = 0;
  expectFail(() => captureDecoded({ toJSON() { calls += 1; return 1; } }, 1024), 'unsafe-input');
  expectFail(() => captureDecoded({ [Symbol('s')]: 1 }, 1024), 'unsafe-input');
  expectFail(() => captureDecoded({ a: undefined }, 1024), 'unsafe-input');
  expectFail(() => captureDecoded(1n, 1024), 'unsafe-input');
  expectFail(() => captureDecoded(new Date(0), 1024), 'unsafe-input');
  expectFail(() => captureDecoded(new Map(), 1024), 'unsafe-input');
  expectFail(() => captureDecoded(Object.create({ inherited: 1 }), 1024), 'unsafe-input');
  const hidden = {};
  Object.defineProperty(hidden, 'h', { value: 1, enumerable: false });
  expectFail(() => captureDecoded(hidden, 1024), 'unsafe-input');
  const extra = [1];
  extra.tag = 'x';
  expectFail(() => captureDecoded(extra, 1024), 'unsafe-input');
  assert.equal(calls, 0);
});

test('captureDecoded: holes, -0, NaN/Infinity, unsafe integers, lone surrogates', () => {
  expectFail(() => captureDecoded([1, , 3], 1024), 'unsafe-input'); // eslint-disable-line no-sparse-arrays
  expectFail(() => captureDecoded(new Array(3), 1024), 'unsafe-input');
  expectFail(() => captureDecoded(-0, 1024), 'unsafe-input');
  expectFail(() => captureDecoded({ a: -0 }, 1024), 'unsafe-input');
  expectFail(() => captureDecoded(NaN, 1024), 'unsafe-input');
  expectFail(() => captureDecoded(Infinity, 1024), 'unsafe-input');
  expectFail(() => captureDecoded(2 ** 53, 1024), 'unsafe-input');
  expectFail(() => captureDecoded('\ud800', 1024), 'unsafe-input');
  expectFail(() => captureDecoded('\udc00x', 1024), 'unsafe-input');
  expectFail(() => captureDecoded({ ['\ud800']: 1 }, 1024), 'unsafe-input');
  assert.equal(captureDecoded(0, 8), 0);
  assert.equal(captureDecoded(1.5, 8), 1.5);
  assert.equal(captureDecoded('\u{1f600}', 16), '\u{1f600}');
});

test('captureDecoded: cycles, depth and node caps, byte cap boundary', () => {
  const a = {};
  a.self = a;
  expectFail(() => captureDecoded(a, 1024), 'unsafe-input');
  const arr = [];
  arr.push([arr]);
  expectFail(() => captureDecoded(arr, 1024), 'unsafe-input');
  const shared = { k: 1 }; // a DAG (not a cycle) is allowed
  assert.deepEqual(JSON.parse(JSON.stringify(captureDecoded([shared, shared], 1024))), [{ k: 1 }, { k: 1 }]);
  const nest = (n) => { let v = null; for (let i = 0; i < n; i += 1) v = [v]; return v; };
  captureDecoded(nest(16), 1024); // depth 16 levels (0..15) accepted
  expectFail(() => captureDecoded(nest(17), 1024), 'over-cap');
  expectFail(() => captureDecoded(new Array(10000).fill(null), 1e7), 'over-cap'); // 10001 nodes with the root
  assert.equal(captureDecoded(new Array(9999).fill(null), 1e7).length, 9999);
  assert.equal(captureDecoded('abcd', 6), 'abcd'); // `"abcd"` is 6 bytes
  expectFail(() => captureDecoded('abcd', 5), 'over-cap');
  expectFail(() => captureDecoded('ééé', 6), 'over-cap'); // 6 UTF-8 + 2 quotes = 8 > 6
  for (const bad of [0, -1, 1.5, NaN, undefined, '8']) expectFail(() => captureDecoded(1, bad), 'refused-shape');
});

// ---- encodeExact / decodeExact against independent canonical + UTF-8 + SHA-256 ----
test('encodeExact/decodeExact: exact independent canonical string, UTF-8 length and SHA-256', () => {
  const f = [u(1), sha('c')];
  const independent = `["${u(1)}","${sha('c')}"]`;
  const e = encodeExact(f, T.parseF, 1024);
  assert.equal(e.canonical, independent);
  assert.equal(e.sha256, sha256Of(independent));
  assert.deepEqual(e.value, f);
  assert.deepEqual(decodeExact({ canonical: independent, sha256: sha256Of(independent) }, T.parseF, 1024), e);

  // Non-ASCII member path: digest is over UTF-8 octets, not UTF-16 units.
  const path = '世界/\u{1f600}/é.md';
  const m = member(50, path);
  const mc = `[["${u(50)}","${u(51)}","${sha('e')}","library.root.v1"],"${path}","map","${u(52)}","${u(53)}",["${u(54)}","${u(55)}","${sha('d')}",1]]`;
  const me = encodeExact(m, T.parseMember, 4096);
  assert.equal(me.canonical, mc);
  assert.equal(me.sha256, sha256Of(mc));
  assert.ok(Buffer.byteLength(mc, 'utf8') > mc.length);
  assert.deepEqual(decodeExact({ canonical: mc, sha256: me.sha256 }, T.parseMember, 4096).value, m);

  // Byte cap is on UTF-8 octets, exact boundary.
  const n = Buffer.byteLength(mc, 'utf8');
  assert.equal(encodeExact(m, T.parseMember, n).canonical, mc);
  expectFail(() => encodeExact(m, T.parseMember, n - 1), 'over-cap');
  expectFail(() => decodeExact({ canonical: mc, sha256: me.sha256 }, T.parseMember, n - 1), 'corrupt-retained');
});

test('encodeExact: parser refusal is refused-shape; parser result is recomputed, not the caller object', () => {
  expectFail(() => encodeExact([u(1)], T.parseF, 1024), 'refused-shape');
  expectFail(() => encodeExact(undefined, () => undefined, 1024), 'refused-shape');
  expectFail(() => encodeExact(1, T.parseF, 0), 'refused-shape');
  const out = encodeExact([u(1), sha('c')], (v) => [v[0], v[1]], 1024);
  assert.equal(out.sha256, sha256Of(out.canonical));
});

test('decodeExact: corrupt, non-canonical, wrong or uppercase digest, wrong-shape and non-pair inputs', () => {
  const canonical = `["${u(1)}","${sha('c')}"]`;
  const good = sha256Of(canonical);
  const bads = [
    { canonical, sha256: sha('0') },
    { canonical, sha256: good.toUpperCase() },
    { canonical: ` ${canonical}`, sha256: sha256Of(` ${canonical}`) }, // valid digest, non-canonical bytes
    { canonical: `["${u(1)}", "${sha('c')}"]`, sha256: sha256Of(`["${u(1)}", "${sha('c')}"]`) },
    { canonical: '[', sha256: sha256Of('[') },
    { canonical: `["${u(1)}"]`, sha256: sha256Of(`["${u(1)}"]`) },
    { canonical: `["${u(1)}","${sha('c')}","x"]`, sha256: sha256Of(`["${u(1)}","${sha('c')}","x"]`) },
    { canonical, sha256: 5 },
    { canonical: 5, sha256: good },
    null,
    undefined,
    'str',
    42,
  ];
  for (const b of bads) expectFail(() => decodeExact(b, T.parseF, 1024), 'corrupt-retained');
});

test('raw errors are not mistaken for known refusals; parser throw in decode is corrupt-retained', () => {
  const boom = new TypeError('driver exploded');
  let caught;
  try { encodeExact([u(1), sha('c')], () => { throw boom; }, 1024); } catch (e) { caught = e; }
  assert.equal(caught, boom);
  assert.ok(!(caught instanceof CampaignAuthorityFailure));
  assert.equal(caught.code, undefined);
  const canonical = `["${u(1)}","${sha('c')}"]`;
  expectFail(() => decodeExact({ canonical, sha256: sha256Of(canonical) }, () => { throw boom; }, 1024), 'corrupt-retained');
  // A look-alike (same name/code, not the class) is not the typed failure.
  const lookalike = Object.assign(new Error('x'), { name: 'CampaignAuthorityFailure', code: 'over-cap' });
  assert.ok(!(lookalike instanceof CampaignAuthorityFailure));
  // Typed failure: fixed redacted message, no leakage of input.
  try { fail('over-cap'); } catch (e) {
    assert.ok(e instanceof CampaignAuthorityFailure && e instanceof Error);
    assert.equal(e.message, 'campaign authority input exceeds its bound');
  }
  const secret = 'PRIVATE-SECRET-TEXT';
  try { decodeExact({ canonical: secret, sha256: sha('0') }, T.parseF, 1024); } catch (e) {
    assert.ok(e instanceof CampaignAuthorityFailure);
    assert.ok(!String(e.message).includes(secret) && !JSON.stringify(e).includes(secret));
  }
});

// ---- tuple parsers ----
const encodes = (parser, v, max = 1 << 20) => encodeExact(v, parser, max);
const refused = (parser, v) => assert.equal(parser(v), null);

test('plan/source/fact shape: valid opening and inspect-latch plans round-trip with digest', () => {
  for (const plan of [openingPlan(), latchPlan()]) {
    const e = encodes(T.parsePlan, plan, 8192);
    assert.equal(e.canonical, JSON.stringify(plan));
    assert.equal(e.sha256, sha256Of(JSON.stringify(plan)));
    assert.deepEqual(decodeExact(e, T.parsePlan, 8192).value, plan);
  }
  const mounted = ['mounted', member(60), F(61, 'f'), member(62), [u(70), u(71), 1, u(72), 2]];
  assert.deepEqual(T.parseSource(mounted), mounted);
  const mountedPlan = latchPlan();
  mountedPlan[6] = mounted;
  assert.deepEqual(T.parsePlan(mountedPlan), mountedPlan);
});

test('plan: optional absence (undefined/missing) differs from explicit null; kind/base/source/fact pairs enforced', () => {
  const p = openingPlan();
  assert.deepEqual(T.parsePlan(p), p); // explicit null accepted
  const missing = p.slice(0, 8); // absent continuity slot
  refused(T.parsePlan, missing);
  const undef = [...p];
  undef[8] = undefined;
  refused(T.parsePlan, undef);
  refused(T.parsePlan, p.slice(0, 6));
  refused(T.parsePlan, [...p, null]);
  // kind/base crossed
  const crossed = openingPlan();
  crossed[4] = 'continue';
  refused(T.parsePlan, crossed);
  const crossed2 = latchPlan();
  crossed2[4] = 'opening';
  refused(T.parsePlan, crossed2);
  // inspect-latch needs source; other kinds forbid source/fact
  const noSource = latchPlan();
  noSource[6] = null;
  refused(T.parsePlan, noSource);
  const ask = latchPlan();
  ask[4] = 'ask-caretaker';
  refused(T.parsePlan, ask);
  const openingWithSource = openingPlan();
  openingWithSource[6] = ['local', member(30)];
  refused(T.parsePlan, openingWithSource);
  // continuity only for continue
  const cont = latchPlan();
  cont[8] = member(80);
  refused(T.parsePlan, cont);
  const continueOk = ['narrative.fixture-plan.v1', scope, sha('a'), u(4), 'continue', decisionBase(), null, null, member(80)];
  assert.deepEqual(T.parsePlan(continueOk), continueOk);
  // fact: fixed path, distinct from null
  const badFact = latchPlan();
  badFact[7] = [u(40), u(41), u(42), 'world/other.md'];
  refused(T.parsePlan, badFact);
  const factNull = latchPlan();
  factNull[7] = null;
  assert.deepEqual(T.parsePlan(factNull), factNull);
  const factUndef = latchPlan();
  factUndef[7] = undefined;
  refused(T.parsePlan, factUndef);
});

test('forged tags, pairs, ids and crossed members are refused (null, never thrown)', () => {
  const tag = openingPlan();
  tag[0] = 'narrative.fixture-plan.v2';
  refused(T.parsePlan, tag);
  const badSha = openingPlan();
  badSha[2] = sha('a').toUpperCase();
  refused(T.parsePlan, badSha);
  const badUuid = openingPlan();
  badUuid[3] = u(4).replace('-4111-', '-1111-');
  refused(T.parsePlan, badUuid);
  const badOwner = openingPlan();
  badOwner[1] = ['', u(1), u(2), u(3)];
  refused(T.parsePlan, badOwner);
  // base: choice id must equal the choice tuple id; opening ordinal must be 0
  const forgedBase = decisionBase(u(9));
  forgedBase[6] = choice(u(10));
  refused(T.parseBase, forgedBase);
  refused(T.parseBase, ['opening', 1]);
  refused(T.parseBase, ['opening']);
  refused(T.parseBase, ['decision', 1, u(7)]);
  // D/R pairs
  refused(T.parseD, [u(1), u(2), sha('a'), 0]);
  refused(T.parseR, [u(1), u(2), sha('e'), 'library.root.v2']);
  refused(T.parseF, [u(1), sha('a'), null]);
  // grants must be strictly ordered by first id
  const g1 = [u(5), u(6), 1, u(7), 1];
  const g2 = [u(4), u(6), 1, u(7), 1];
  assert.deepEqual(T.parseG([g2, g1]), [g2, g1]);
  refused(T.parseG, [g1, g2]);
  refused(T.parseG, [g1, g1]);
  refused(T.parseG, new Array(5).fill(g1));
  // crossed members: path/role oversized or empty; private extra column
  refused(T.parseMember, member(1, ''));
  refused(T.parseMember, member(1, 'p'.repeat(257)));
  refused(T.parseMember, [...member(1), 'private']);
  const roleMissing = member(1);
  roleMissing[2] = '';
  refused(T.parseMember, roleMissing);
  // lone surrogate / NUL in text
  refused(T.parseMember, member(1, 'a\ud800'));
  refused(T.parseMember, member(1, 'a\0b'));
  // parser shapes that are not arrays or are objects with private fields
  refused(T.parsePlan, { 0: 'x' });
  refused(T.parsePlan, null);
  refused(T.parsePlan, 'narrative.fixture-plan.v1');
  refused(T.parseSource, ['remote', member(1)]);
  refused(T.parseSource, ['local']);
  refused(T.parseSource, ['mounted', member(1), F(1, 'a'), member(2)]);
});

test('plan byte cap is exact on UTF-8 canonical size', () => {
  // Valid-size members stay under 8KiB, so oversize can only come from the cap on the serialized plan.
  const p = latchPlan();
  p[6] = ['mounted', member(60, 'p'.repeat(256)), F(61, 'f'), member(62, 'q'.repeat(256)), [u(70), u(71), 1, u(72), 2]];
  assert.ok(T.parsePlan(p) !== null && JSON.stringify(p).length < 8192); // sanity: below cap => accepted
  const capped = encodeExact(p, T.parsePlan, JSON.stringify(p).length);
  assert.equal(capped.canonical, JSON.stringify(p));
  expectFail(() => encodeExact(p, T.parsePlan, JSON.stringify(p).length - 1), 'over-cap');
});

test('settlement / body fence pairs and null variants are exact', () => {
  const obs = ['narrative.fixture-settle.v1', scope, sha('a'), u(4), u(5), F(6, 'b'), u(7), 'observed', F(8, 'c'), null, 'Selected fixture plan observed'];
  assert.deepEqual(T.parseSettlement(obs), obs);
  const und = ['narrative.fixture-settle.v1', scope, sha('a'), u(4), u(5), F(6, 'b'), u(7), 'not-dispatched', null, F(9, 'd'), null];
  assert.deepEqual(T.parseSettlement(und), und);
  const swap = [...obs];
  swap[7] = 'not-dispatched';
  refused(T.parseSettlement, swap);
  const nullTerminal = [...und];
  nullTerminal[9] = null;
  refused(T.parseSettlement, nullTerminal);
  const undefResult = [...obs];
  undefResult[10] = undefined;
  refused(T.parseSettlement, undefResult);
  const wrongText = [...obs];
  wrongText[10] = 'Selected fixture plan observed.';
  refused(T.parseSettlement, wrongText);
  const both = [...obs];
  both[9] = F(9, 'd');
  refused(T.parseSettlement, both);
});

test('result fence/settlement pair and mark reason absent-vs-null', () => {
  const res = (fence, settle) => ['narrative.fixture-result.v1', scope, sha('a'), u(4), fence, u(5), F(6, 'b'), F(7, 'c'), u(8), u(9), F(10, 'd'), settle];
  assert.deepEqual(T.parseResult(res(1, F(11, 'e'))), res(1, F(11, 'e')));
  assert.deepEqual(T.parseResult(res(0, null)), res(0, null));
  refused(T.parseResult, res(1, null));
  refused(T.parseResult, res(0, F(11, 'e')));
  refused(T.parseResult, res(0, undefined));
  refused(T.parseResult, res(2, null));
  const mark = (reason) => ['narrative.fixture-mark.v1', scope, sha('a'), null, F(1, 'b'), 'capacity', reason];
  assert.deepEqual(T.parseMark(mark(null)), mark(null));
  assert.deepEqual(T.parseMark(mark('reason')), mark('reason'));
  refused(T.parseMark, mark(undefined));
  refused(T.parseMark, mark(''));
  refused(T.parseMark, mark('x'.repeat(65)));
  const noStage = mark(null);
  noStage[3] = undefined;
  refused(T.parseMark, noStage);
});

const event = (kind, evidence, stage = null) => ['narrative.fixture-event.v1', scope, sha('a'), stage, u(1), kind, evidence];

test('event evidence: every kind variant, nulls vs absence, forged pairs', () => {
  const ok = [
    ['bound', [F(1, 'b')]],
    ['completed', [F(1, 'b')]],
    ['authority-revoked', ['owner', 3, null, null, null, null]],
    ['authority-revoked', ['owner', 3, 4, true, false, true]],
    ['authority-revoked', ['mount', [u(5), u(6), 1, u(7), 1], null, null]],
    ['authority-revoked', ['mount', [u(5), u(6), 1, u(7), 1], [u(5), u(6), 2, u(7), 1], false]],
    ['capacity', [F(1, 'b'), 'queue', 10, 5]],
    ['deadline', [F(1, 'b'), u(2), 5, 5]],
    ['preparation-unavailable', [F(1, 'b'), 'prepare-opening', u(2), 'confirmed-rollback']],
    ['execution-unavailable', [F(1, 'b'), 'bind', u(2), 'denied-dispatch']],
    ['publication-unavailable', [F(1, 'b'), 'publish', u(2), 'confirmed-rollback']],
    ['effect-unsettled', [F(1, 'b'), u(2), 'commit-unknown']],
    ['custody-conflict', [F(1, 'b'), u(2), F(3, 'c')]],
    ['observation-unavailable', [F(1, 'b'), u(2)]],
    ['terminal', [F(1, 'b'), u(2), u(3), u(4), 'stopped']],
    ['terminal-reconciled', [F(1, 'b'), null, null]],
    ['terminal-reconciled', [F(1, 'b'), F(2, 'c'), F(3, 'd')]],
    ['invalid-result', [F(1, 'b'), u(2), 'candidate-invalid']],
    ['unsupported-input', [F(1, 'b'), u(2), 'unsupported-profile']],
    ['authority-denied', [F(1, 'b'), u(2), 'denied-before-admission']],
  ];
  assert.deepEqual(new Set(ok.map((x) => x[0])), new Set(T.EVENT_KINDS));
  for (const [kind, ev] of ok) {
    const e = encodes(T.parseEvent, event(kind, ev), 4096);
    assert.equal(e.sha256, sha256Of(e.canonical), kind);
    assert.deepEqual(decodeExact(e, T.parseEvent, 4096).value, event(kind, ev));
  }
  const bad = [
    ['bound', [F(1, 'b'), null]],
    ['bound', []],
    ['bound', undefined],
    ['authority-revoked', ['owner', 3, 4, null, null, null]], // partially null: pair crossed (parsed as booleans, 4 is not bool)
    ['authority-revoked', ['owner', 3, null, null, null, true]],
    ['authority-revoked', ['mount', [u(5), u(6), 1, u(7), 1], null, false]],
    ['authority-revoked', ['mount', [u(5), u(6), 1, u(7), 1], [u(5), u(6), 2, u(7), 1], null]],
    ['authority-revoked', ['tenant', 3]],
    ['capacity', [F(1, 'b'), 'queue', 5, 10]], // actual <= limit
    ['capacity', [F(1, 'b'), u(2), 10, 5]], // dimension is a uuid
    ['deadline', [F(1, 'b'), u(2), 6, 5]], // observed < deadline
    ['preparation-unavailable', [F(1, 'b'), 'publish', u(2), 'confirmed-rollback']], // crossed action
    ['execution-unavailable', [F(1, 'b'), 'prepare-opening', u(2), 'confirmed-rollback']],
    ['publication-unavailable', [F(1, 'b'), 'bind', u(2), 'confirmed-rollback']],
    ['effect-unsettled', [F(1, 'b'), u(2), 'ok']],
    ['custody-conflict', [F(1, 'b'), u(2), F(1, 'b')]], // identical pair is not a conflict
    ['terminal', [F(1, 'b'), u(2), u(3), u(4), 'running']],
    ['terminal-reconciled', [F(1, 'b'), undefined, null]],
    ['invalid-result', [F(1, 'b'), u(2), 'unsupported-profile']], // crossed failure family
    ['unsupported-input', [F(1, 'b'), u(2), 'candidate-invalid']],
    ['authority-denied', [F(1, 'b'), u(2), 'saved-binding-invalid']],
    ['made-up', [F(1, 'b')]],
  ];
  for (const [kind, ev] of bad) refused(T.parseEvent, event(kind, ev));
  const withPrivate = event('bound', [F(1, 'b')]);
  refused(T.parseEvent, [...withPrivate, { diagnostics: 'raw' }]);
  const tag = event('bound', [F(1, 'b')]);
  tag[0] = 'narrative.fixture-event.v2';
  refused(T.parseEvent, tag);
  assert.equal(T.EVENT_KINDS.length, EVENT_MAX_ORDINAL);
});

test('permit/retirement purpose-stage pairs and generations', () => {
  const permit = (purpose, stage, gen) => ['narrative.fixture-recovery.v1', purpose, scope, sha('a'), stage, F(1, 'b'), u(2), gen, u(3), 4, 1000];
  assert.ok(T.parsePermit(permit('opening-admit', null, 1)) !== null);
  assert.ok(T.parsePermit(permit('publication', u(9), 2)) !== null);
  refused(T.parsePermit, permit('opening-admit', u(9), 1));
  refused(T.parsePermit, permit('publication', null, 1));
  refused(T.parsePermit, permit('publication', undefined, 1));
  refused(T.parsePermit, permit('opening-admit', null, 3)); // no third generation
  refused(T.parsePermit, permit('opening-admit', null, 0));
  refused(T.parsePermit, permit('other', null, 1));
  const ret = (purpose, stage, last) => ['narrative.fixture-retirement.v1', purpose, scope, sha('a'), stage, F(1, 'b'), F(2, 'c'), 1, u(3), u(4), last];
  assert.ok(T.parseRetirement(ret('opening-admit', null, 'reaped')) !== null);
  refused(T.parseRetirement, ret('opening-admit', null, 'alive'));
  refused(T.parseRetirement, ret('publication', null, 'reaped'));
  const forged = permit('opening-admit', null, 1);
  forged[0] = 'narrative.fixture-retirement.v1';
  refused(T.parsePermit, forged);
});

// ---- bounds ----
test('logicalRowBytes: prefix + UTF-8 octets, null, boolean, integer, Date', () => {
  assert.equal(COLUMN_PREFIX_BYTES, 4);
  const cols = ['ab', null, true, false, 12345, new Date(0), 'é\u{1f600}'];
  const expected = (4 + 2) + 4 + (4 + 4) + (4 + 5) + (4 + 5) + (4 + 24) + (4 + 2 + 4);
  assert.equal(logicalRowBytes(cols), expected);
  expectFail(() => logicalRowBytes([1.5]), 'refused-shape');
  expectFail(() => logicalRowBytes([{}]), 'refused-shape');
  expectFail(() => logicalRowBytes([new Date(NaN)]), 'refused-shape');
  expectFail(() => logicalRowBytes(['\ud800']), 'unsafe-input');
});

const evRow = (n) => ({ a: 'x'.repeat(n), b: null, c: 'y' });

test('checkRow: declared-column rows, unknown/missing keys, per-column and whole-row caps', () => {
  assert.equal(checkRow('fx_event', evRow(100)), 4 + 100 + 4 + 4 + 1);
  assert.equal(checkRow('fx_event', evRow(4096 - 13)), 4096); // exactly at the cap
  expectFail(() => checkRow('fx_event', evRow(4096 - 12)), 'over-cap'); // one byte over the whole row
  expectFail(() => checkRow('fx_event', { a: undefined }), 'refused-shape');
  expectFail(() => checkRow('narrative_campaign', {}), 'refused-shape'); // no stated cap, none supplied
  expectFail(() => checkRow('narrative_campaign', {}, 0), 'refused-shape');
  const campaign = {
    id: u(1), ownerId: OWNER, openingOperationId: u(2), profile: 'p', headSceneId: null, headSequence: 0, activeOperationId: null,
    viewVersion: 1, createdAt: new Date(0),
  };
  assert.equal(checkRow('narrative_campaign', campaign, 1024), logicalRowBytes(Object.values(campaign)));
  expectFail(() => checkRow('narrative_campaign', { ...campaign, extra: 'private' }, 1024), 'refused-shape');
  const { createdAt, ...missing } = campaign;
  void createdAt;
  expectFail(() => checkRow('narrative_campaign', missing, 1024), 'refused-shape');
  expectFail(() => checkRow('narrative_campaign', { ...campaign, ownerId: 'o'.repeat(257) }, 1 << 20), 'over-cap'); // column cap
  expectFail(() => checkRow('narrative_campaign', { ...campaign, ownerId: '' }, 1 << 20), 'over-cap'); // empty non-null text
  expectFail(() => checkRow('narrative_campaign', campaign, 10), 'over-cap');
  const scene = {
    id: u(1), campaignId: u(2), sequence: 1, operationId: u(3), parentSceneId: null, postViewCanonical: 'p', postViewSha: sha('a'),
    passageCanonical: 'p', passageSha: sha('a'), adoptionCanonical: 'a', adoptionSha: sha('a'), offerId: u(4), offerCanonical: 'o',
    offerSha: sha('a'), title: 'T', createdAt: new Date(0),
  };
  checkRow('narrative_scene', scene);
  expectFail(() => checkRow('narrative_scene', { ...scene, title: 't'.repeat(201) }), 'over-cap');
  expectFail(() => checkRow('narrative_scene', { ...scene, passageCanonical: 'p'.repeat(4097) }), 'over-cap');
  const { title, ...noTitle } = scene;
  void title;
  expectFail(() => checkRow('narrative_scene', noTitle), 'refused-shape');
  // Crossed table: an operation-shaped row is not a scene row.
  expectFail(() => checkRow('narrative_operation', scene), 'refused-shape');
});

const slotCols = (n) => ({ permit: `rec${n}_permit_canonical`, permitSha: `rec${n}_permit_sha`, status: `rec${n}_status`, retirement: `rec${n}_retire_canonical`, retirementSha: `rec${n}_retire_sha` });
const bothSlots = () => recoverySlotAdditions([slotCols(1), slotCols(2)]);
const openingRow = (blob, fill = null) => ({
  operation_id: u(1), blob, ...Object.fromEntries(Object.values(slotCols(1)).concat(Object.values(slotCols(2))).map((c) => [c, fill])),
});

test('recoverySlotAdditions: both permit slots at declared maxima', () => {
  const adds = bothSlots();
  assert.equal(adds.length, 10);
  assert.deepEqual(adds.slice(0, 5).map((a) => a.maxOctets), [4096, 64, 8, 4096, 64]);
  assert.deepEqual(adds.slice(5).map((a) => a.maxOctets), [4096, 64, 8, 4096, 64]);
  expectFail(() => recoverySlotAdditions([slotCols(1)]), 'refused-shape');
  expectFail(() => recoverySlotAdditions([slotCols(1), slotCols(2), slotCols(1)]), 'refused-shape');
});

test('prospective row: base + both slots + event headroom; whole-row cap exact boundary', () => {
  const slotBytes = 2 * ((4 + 4096) * 2 + (4 + 64) * 2 + (4 + 8));
  const cap = 512 * 1024;
  const baseOf = (blob) => (4 + 36) + (4 + blob.length) + 10 * 4; // nulls cost the prefix
  const blob = 'z'.repeat(1000);
  const expected = baseOf(blob) + slotBytes - 10 * 4;
  assert.equal(prospectiveRowBytes('fx_opening', openingRow(blob), { fixed: bothSlots(), alternatives: [] }), expected);
  // Alternatives: max over alternatives only; the larger one decides.
  const small = [{ column: 'extra_a', maxOctets: 10 }];
  const large = [{ column: 'extra_a', maxOctets: 500 }, { column: 'extra_b', maxOctets: 20 }];
  const plan = { fixed: bothSlots(), alternatives: [small, large] };
  assert.equal(prospectiveRowBytes('fx_opening', openingRow(blob), plan), expected + (4 + 500) + (4 + 20));
  // A column filled larger than the plan is not shrunk.
  assert.equal(
    prospectiveRowBytes('fx_opening', openingRow(blob, 'q'.repeat(5000)), { fixed: bothSlots(), alternatives: [] }),
    (4 + 36) + (4 + 1000) + 4 * 0 + 10 * (4 + 5000),
  );
  // Exact boundary against the stated 512KiB whole-row cap.
  const fitBlob = 'z'.repeat(cap - slotBytes - (4 + 36) - 4 - 0);
  assert.equal(checkProspectiveRow('fx_opening', openingRow(fitBlob), { fixed: bothSlots(), alternatives: [] }), cap);
  expectFail(() => checkProspectiveRow('fx_opening', openingRow(`${fitBlob}z`), { fixed: bothSlots(), alternatives: [] }), 'over-cap');
  // Actual row alone fits but only the largest alternative overflows: refused.
  expectFail(
    () => checkProspectiveRow('fx_opening', openingRow(fitBlob), { fixed: bothSlots(), alternatives: [small, [{ column: 'extra_z', maxOctets: 1 }]] }),
    'over-cap',
  );
  // Actual row that is oversized already is refused before planning.
  expectFail(() => checkProspectiveRow('fx_opening', openingRow('z'.repeat(cap)), { fixed: [], alternatives: [] }), 'over-cap');
  // Malformed plans.
  expectFail(() => prospectiveRowBytes('fx_opening', openingRow('x'), { fixed: [{ column: 'c', maxOctets: -1 }], alternatives: [] }), 'refused-shape');
  expectFail(() => prospectiveRowBytes('fx_opening', openingRow('x'), { fixed: [{ column: 'c', maxOctets: 1.5 }], alternatives: [] }), 'refused-shape');
});

test('event headroom: ordinals 1..16, recovery slots, corrupt slot order', () => {
  assert.equal(EVENT_MAX_ORDINAL, 16);
  assert.equal(precheckHeadroom({ eventsUsed: 15, eventsNeeded: 1, slots: [null, null], needNewSlot: false }), undefined);
  expectFail(() => precheckHeadroom({ eventsUsed: 15, eventsNeeded: 2, slots: [null, null], needNewSlot: false }), 'over-cap');
  expectFail(() => precheckHeadroom({ eventsUsed: 16, eventsNeeded: 1, slots: [null, null], needNewSlot: false }), 'over-cap');
  precheckHeadroom({ eventsUsed: 0, eventsNeeded: 16, slots: [null, null], needNewSlot: false });
  for (const bad of [-1, 1.5, NaN]) {
    expectFail(() => precheckHeadroom({ eventsUsed: bad, eventsNeeded: 0, slots: [null, null], needNewSlot: false }), 'refused-shape');
    expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: bad, slots: [null, null], needNewSlot: false }), 'refused-shape');
  }
  // slot availability
  precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: [null, null], needNewSlot: true });
  precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['retired', null], needNewSlot: true });
  expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['reserved', null], needNewSlot: true }), 'over-cap');
  expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['consumed', null], needNewSlot: true }), 'over-cap');
  expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['retired', 'retired'], needNewSlot: true }), 'over-cap'); // no generation 3
  expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['retired', 'reserved'], needNewSlot: true }), 'over-cap');
  precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: ['retired', 'reserved'], needNewSlot: false });
  expectFail(() => precheckHeadroom({ eventsUsed: 0, eventsNeeded: 1, slots: [null, 'reserved'], needNewSlot: false }), 'corrupt-retained');
});

test('event row compatible with the whole-row cap uses the actual event tuple size', () => {
  const e = encodes(T.parseEvent, event('bound', [F(1, 'b')]), 4096);
  const row = { canonical: e.canonical, sha: e.sha256, ordinal: 1 };
  assert.equal(checkRow('fx_event', row), logicalRowBytes([e.canonical, e.sha256, 1]));
  expectFail(() => checkRow('fx_event', { ...row, canonical: 'c'.repeat(4096) }), 'over-cap');
});
