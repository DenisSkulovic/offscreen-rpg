// D04-E1-17.T01: pure fixture contract checks, offline: no database driver, no connection, no fake PG.
// The fixture sources are TypeScript; they are emitted once by the package's own tsconfig.fixture.json into a
// unique package-local directory (their relative '../../dist/server' imports require that depth) and removed after.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { CampaignAuthorityFailure } from '../dist/server/errors.js';
import { ELIGIBILITY_MATRIX } from '../dist/server/transitions.js';
import * as persistence from '../dist/persistence/index.js';
import * as T from '../dist/server/tuples.js';
import { encodeExact } from '../dist/server/codec.js';

const pkg = dirname(dirname(fileURLToPath(import.meta.url)));
const outName = `.fx-contract-${process.pid}-${randomUUID().slice(0, 8)}`;
const outDir = join(pkg, outName);
let C; let M; let S; let R_; let D_; let RD; let SC; // codec, membership, stage, recovery, dispatch, reads, schema

before(async () => {
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.fixture.json', '--outDir', outName], { cwd: pkg, stdio: 'pipe' });
  const load = (n) => import(pathToFileURL(join(outDir, 'fixture', `${n}.js`)).href);
  [C, M, S, R_, D_, RD, SC] = await Promise.all(['codec', 'membership', 'stage', 'recovery', 'dispatch', 'reads', 'schema'].map(load));
});
after(() => rmSync(outDir, { recursive: true, force: true }));

const u = (n) => `${String(n).padStart(8, '0')}-2222-4222-9222-${String(n).padStart(12, '0')}`;
const sha = (c) => c.repeat(64);
const sha256Of = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
const OWNER = 'user_abc123';
const scope = [OWNER, u(1), u(2), u(3)];
const F = (n, c) => [u(n), sha(c)];
const D = (n) => [u(n), u(n + 1), sha('d'), 1];
const R = (n) => [u(n), u(n + 1), sha('e'), 'library.root.v1'];
const refusedShape = (fn) => assert.throws(fn, (e) => e instanceof CampaignAuthorityFailure && e.code === 'refused-shape');
const failCode = (fn, code) => assert.throws(fn, (e) => e instanceof CampaignAuthorityFailure && e.code === code);
const deepFreeze = (v) => { if (v && typeof v === 'object') { Object.values(v).forEach(deepFreeze); Object.freeze(v); } return v; };

describe('fixture digest layouts (CUSTODY 4.2)', () => {
  const L = u(10); const SS = u(11); const doc = u(12); const slot = u(13); const ver = u(14);
  const path = 'passages/é.md';
  const payload = '["fixture-passage.v1",["T",["p"],"q",[["k","label","intent",null]]]]';

  test('revision digest is SHA-256 of the exact 10-element tuple; D binds [scope,doc,digest,1]', () => {
    const e = C.buildRevision({ libraryId: L, storageScopeId: SS, documentId: doc, versionId: ver, slotId: slot, role: 'passage', path, payload });
    const independent = `["narrative.fixture-revision.v1","${SS}","${L}","${doc}",1,"${slot}","${ver}","passage",${JSON.stringify(path)},${JSON.stringify(payload)}]`;
    assert.equal(e.canonical, independent);
    assert.equal(e.sha256, sha256Of(independent));
    assert.equal(e.revisionId, e.sha256);
    assert.deepEqual(e.d, [SS, doc, e.sha256, 1]);
    assert.equal(JSON.parse(e.canonical).length, 10);
    // order matters: swapping library and storage scope changes the digest
    const swapped = C.buildRevision({ libraryId: SS, storageScopeId: L, documentId: doc, versionId: ver, slotId: slot, role: 'passage', path, payload });
    assert.notEqual(swapped.sha256, e.sha256);
    assert.equal(C.parseRevision(JSON.parse(e.canonical)) !== null, true);
    for (const bad of [['x', ...JSON.parse(e.canonical).slice(1)], JSON.parse(e.canonical).slice(0, 9), [...JSON.parse(e.canonical), null]]) {
      assert.equal(C.parseRevision(bad), null);
    }
    const gen2 = JSON.parse(e.canonical); gen2[4] = 2;
    assert.equal(C.parseRevision(gen2), null);
    const role = JSON.parse(e.canonical); role[7] = 'secret';
    assert.equal(C.parseRevision(role), null);
  });

  test('root digest is SHA-256 of the 6-element tuple, members sorted by path, parent ref F or null', () => {
    const d1 = D(20); const d2 = D(30);
    const members = [['b/two.md', 'fact', u(21), u(22), d2], ['a/one.md', 'passage', u(23), u(24), d1]];
    const sorted = `[["a/one.md","passage","${u(23)}","${u(24)}",${JSON.stringify(d1)}],["b/two.md","fact","${u(21)}","${u(22)}",${JSON.stringify(d2)}]]`;
    const root0 = C.buildRoot(L, u(40), members);
    assert.equal(root0.canonical, sorted);
    assert.equal(root0.sha256, sha256Of(sorted));
    const tuple0 = `["narrative.fixture-root.v1","${L}",0,"${u(40)}",null,${sorted}]`;
    assert.equal(root0.rootTuple.canonical, tuple0);
    assert.equal(root0.rootTuple.sha256, sha256Of(tuple0));
    assert.deepEqual(root0.r, [L, u(40), sha256Of(tuple0), 'library.root.v1']);
    assert.notEqual(root0.r[2], root0.sha256); // R carries the root tuple digest, never the members digest
    const parent = [u(40), root0.r[2]];
    const root1 = C.buildRoot(L, u(41), members, { ordinal: 1, parent });
    const tuple1 = `["narrative.fixture-root.v1","${L}",1,"${u(41)}",${JSON.stringify(parent)},${sorted}]`;
    assert.equal(root1.rootTuple.canonical, tuple1);
    assert.equal(root1.r[2], sha256Of(tuple1));
    assert.notEqual(root1.r[2], root0.r[2]);
    // ordinal 0 must have no parent, ordinal >0 must; duplicate path refused
    refusedShapeOrNull(() => C.buildRoot(L, u(42), members, { ordinal: 0, parent }));
    refusedShapeOrNull(() => C.buildRoot(L, u(42), members, { ordinal: 1, parent: null }));
    refusedShapeOrNull(() => C.buildRoot(L, u(42), [members[0], members[0]]));
  });

  test('builders are deterministic and pure (input untouched)', () => {
    const input = deepFreeze({ libraryId: L, storageScopeId: SS, documentId: doc, versionId: ver, slotId: slot, role: 'passage', path, payload });
    assert.deepEqual(C.buildRevision(input), C.buildRevision(input));
    const members = deepFreeze([['b.md', 'fact', u(21), u(22), D(30)], ['a.md', 'passage', u(23), u(24), D(20)]]);
    assert.deepEqual(C.buildRoot(L, u(40), members), C.buildRoot(L, u(40), members));
    assert.equal(members[0][0], 'b.md'); // sorted copy, not in place
  });
});

function refusedShapeOrNull(fn) {
  assert.throws(fn, (e) => e instanceof CampaignAuthorityFailure && e.code === 'refused-shape');
}

describe('stage plan selection (pure)', () => {
  const capture = (base, n = 1) => encodeExact(['narrative.capture.v1', scope, u(50), sha('a'), sha('b'), 1, [R(60), F(62, 'c')], [], base], T.parseCapture, 64 * 1024);
  const ask = (seq = 1, id = u(70)) => ['decision', seq, u(71), u(72), id, D(73), [id, 'ask-caretaker', 'Ask the caretaker', 'Ask the caretaker about the greenhouse', null]];
  const ids = (fact = null) => ({ stageId: u(80), planId: u(81), fact });
  const input = (cap, over = {}) => ({
    reader: { readRoot() { throw new Error('reader must not be called'); }, readRevision() { throw new Error('reader must not be called'); } },
    ctx: null, capture: cap, effective: C.BROAD_MATRIX, ids: ids(), usedIds: new Set(), source: null, scene2: null, storedChoices: null, ...over,
  });

  test('opening: ok, deterministic, stage/plan bind the exact capture and plan digest; inputs not mutated', () => {
    const cap = capture(['opening', 0]);
    const frozen = deepFreeze(input(cap));
    const a = S.selectStagePlan(frozen);
    const b = S.selectStagePlan(frozen);
    assert.equal(a.status, 'ok');
    assert.deepEqual(a, b);
    const { stage, plan } = a.value;
    assert.equal(plan.value[4], 'opening');
    assert.deepEqual(plan.value[5], ['opening', 0]);
    assert.equal(plan.value[2], cap.sha256);
    assert.equal(plan.value[3], u(80));
    assert.deepEqual(stage.value[7], [u(81), plan.sha256]);
    assert.equal(stage.value[3], cap.sha256);
    assert.equal(stage.sha256, sha256Of(stage.canonical));
    assert.equal(plan.sha256, sha256Of(plan.canonical));
    assert.deepEqual(S.buildStage(cap, u(80), [u(81), plan.sha256]), stage);
  });

  test('decision ask-caretaker: ok only for the exact stored offer; refusals are typed, not thrown', () => {
    const base = ask();
    const cap = capture(base);
    const stored = [base[6]];
    const ok = S.selectStagePlan(input(cap, { storedChoices: stored }));
    assert.equal(ok.status, 'ok');
    assert.equal(ok.value.plan.value[4], 'ask-caretaker');
    assert.equal(ok.value.plan.value[6], null);
    assert.equal(ok.value.plan.value[7], null);
    assert.deepEqual(S.selectStagePlan(input(cap)), { status: 'refused', reason: 'choice' }); // no stored offer
    assert.deepEqual(S.selectStagePlan(input(cap, { storedChoices: [['other', 'x', 'y', 'z', null]] })), { status: 'refused', reason: 'choice' });
    assert.deepEqual(S.selectStagePlan(input(cap, { storedChoices: stored, source: ['local', null] })), { status: 'refused', reason: 'source' });
    assert.deepEqual(S.selectStagePlan(input(cap, { storedChoices: stored, ids: ids({ documentId: u(90), slotId: u(91), versionId: u(92) }) })), { status: 'refused', reason: 'policy' });
    const wrongIntent = ask();
    wrongIntent[6][3] = 'Ask something else';
    const cap2 = capture(wrongIntent);
    assert.deepEqual(S.selectStagePlan(input(cap2, { storedChoices: [wrongIntent[6]] })), { status: 'refused', reason: 'refused-shape' });
  });

  test('opening refuses any source or fact ids (forged selection)', () => {
    const cap = capture(['opening', 0]);
    assert.equal(S.selectStagePlan(input(cap, { source: ['local', null] })).reason, 'source');
    assert.equal(S.selectStagePlan(input(cap, { ids: ids({ documentId: u(90), slotId: u(91), versionId: u(92) }) })).reason, 'policy');
  });

  test('reserveFromPlan: consistent pair passes; crossed capture/plan/stage/digest refuses', () => {
    const cap = capture(['opening', 0]);
    const sel = S.selectStagePlan(input(cap)).value;
    const out = S.reserveFromPlan(cap, { stage: sel.stage, plan: sel.plan });
    assert.deepEqual(out.planF, [u(81), sel.plan.sha256]);
    assert.equal(out.stage, sel.stage);
    assert.deepEqual(S.reserveFromPlan(cap, { stage: sel.stage, plan: sel.plan }), out); // deterministic
    const other = encodeExact(['narrative.capture.v1', scope, u(50), sha('f'), sha('b'), 1, [R(60), F(62, 'c')], [], ['opening', 0]], T.parseCapture, 64 * 1024);
    refusedShape(() => S.reserveFromPlan(other, { stage: sel.stage, plan: sel.plan }));
    refusedShape(() => S.reserveFromPlan(cap, { stage: sel.stage, plan: { ...sel.plan, sha256: sha('9') } }));
    const otherStage = S.buildStage(cap, u(88), [u(81), sel.plan.sha256]);
    refusedShape(() => S.reserveFromPlan(cap, { stage: otherStage, plan: sel.plan })); // stageId != plan.stageId
    const badPlanF = S.buildStage(cap, u(80), [u(81), sha('7')]);
    refusedShape(() => S.reserveFromPlan(cap, { stage: badPlanF, plan: sel.plan }));
    // retained bytes tampered but still matching shape: decode fails closed
    failCode(() => S.reserveFromPlan(cap, { stage: sel.stage, plan: { ...sel.plan, canonical: `${sel.plan.canonical} ` } }), 'corrupt-retained');
  });
});

describe('recovery slots (pure)', () => {
  const permit = (gen, id, purpose = 'opening-admit') => encodeExact(
    ['narrative.fixture-recovery.v1', purpose, scope, sha('a'), purpose === 'publication' ? u(9) : null, F(1, 'b'), u(id), gen, u(3), 4, 1000], T.parsePermit, 4096);
  const retire = (p, purpose = 'opening-admit') => encodeExact(
    ['narrative.fixture-retirement.v1', purpose, scope, sha('a'), purpose === 'publication' ? u(9) : null, F(1, 'b'), [p.value[6], p.sha256], p.value[7], u(7), u(8), 'reaped'], T.parseRetirement, 4096);
  const slot = (p, status, r = null) => ({ permit: p, status, retirement: r });
  const p1 = permit(1, 21); const p2 = permit(2, 22);
  const r1 = retire(p1);

  test('slotState classifies every legal combination and holds anything structurally wrong', () => {
    const none = { s1: null, s2: null };
    assert.equal(R_.slotState(none), 'none');
    assert.equal(R_.slotState({ s1: slot(p1, 'reserved'), s2: null }), 'reserved1');
    assert.equal(R_.slotState({ s1: slot(p1, 'consumed'), s2: null }), 'consumed1');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', r1), s2: null }), 'retired1');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', r1), s2: slot(p2, 'reserved') }), 'reserved2');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', r1), s2: slot(p2, 'consumed') }), 'consumed2');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', r1), s2: slot(p2, 'retired', retire(p2)) }), 'retired2');
    // held: s2 without s1, s2 while s1 not retired, retired without record, record without retired,
    // wrong generation, retirement bound to another permit, no generation 3 by construction
    assert.equal(R_.slotState({ s1: null, s2: slot(p2, 'reserved') }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'consumed'), s2: slot(p2, 'reserved') }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', null), s2: null }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'reserved', r1), s2: null }), 'held');
    assert.equal(R_.slotState({ s1: slot(p2, 'reserved'), s2: null }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', retire(p2)), s2: null }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', retire(permit(1, 23))), s2: null }), 'held');
    assert.equal(R_.slotState({ s1: slot(p1, 'retired', r1), s2: slot(p1, 'reserved') }), 'held');
  });

  test('adverse observations hold even legal slots (never cleaned automatically)', () => {
    const ok = { s1: slot(p1, 'retired', r1), s2: null };
    assert.equal(R_.slotState(ok, { child: 'reaped', parentEvidence: 'retained', crossed: false }), 'retired1');
    for (const obs of [{ child: 'alive' }, { child: 'unknown' }, { parentEvidence: 'lost' }, { crossed: true }]) assert.equal(R_.slotState(ok, obs), 'held');
    assert.equal(R_.slotState({ s1: null, s2: null }, { crossed: true }), 'held');
  });

  test('reserveDecision: write1, write2, replay, conflict; refuses held, skipped and third generations', () => {
    assert.equal(R_.reserveDecision({ s1: null, s2: null }, p1.value), 'write1');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'reserved'), s2: null }, p1.value), 'replay');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'consumed'), s2: null }, p1.value), 'replay');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'reserved'), s2: null }, permit(1, 29).value), 'conflict');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'retired', r1), s2: null }, p2.value), 'write2');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'retired', r1), s2: slot(p2, 'reserved') }, p2.value), 'replay');
    assert.equal(R_.reserveDecision({ s1: slot(p1, 'retired', r1), s2: slot(p2, 'reserved') }, permit(2, 28).value), 'conflict');
    refusedShape(() => R_.reserveDecision({ s1: null, s2: null }, p2.value)); // generation 2 before generation 1
    refusedShape(() => R_.reserveDecision({ s1: slot(p1, 'reserved'), s2: null }, p2.value)); // s1 not retired
    refusedShape(() => R_.reserveDecision({ s1: slot(p1, 'consumed'), s2: null }, p2.value));
    refusedShape(() => R_.reserveDecision({ s1: slot(p1, 'retired', r1), s2: null }, permit(2, 21).value)); // permit ids are unique
    refusedShape(() => R_.reserveDecision({ s1: slot(p1, 'retired', null), s2: null }, p2.value)); // held slots never reserve
    assert.equal(R_.subjectKey([u(1), sha('a')]), `${u(1)}:${sha('a')}`);
  });
});

describe('dispatch inspection and completion eligibility (pure)', () => {
  const member = (n, path) => [R(n), path, 'map', u(n + 2), u(n + 3), D(n + 4)];
  const plan = (src, cont = null) => ['narrative.fixture-plan.v1', scope, sha('a'), u(4), cont === null ? 'inspect-latch' : 'continue',
    ['decision', 1, u(7), u(8), u(9), D(20), [u(9), cont === null ? 'inspect-latch' : 'continue', 'L', 'I', null]], src, null, cont];
  const TEXT = 'Selected fixture plan observed';

  test('inspectPlan: constant deterministic text, only the plan\'s own members, no mutation', () => {
    const local = member(30, 'world/a.md'); const pointer = member(40, 'world/ptr.md'); const src = member(50, 'world/src.md');
    const p = deepFreeze(plan(['local', local]));
    assert.equal(D_.DISPATCH_TEXT, TEXT);
    assert.equal(D_.inspectPlan(p, null), TEXT);
    assert.equal(D_.inspectPlan(p, local), TEXT);
    assert.equal(D_.inspectPlan(p, local), D_.inspectPlan(p, local));
    refusedShape(() => D_.inspectPlan(p, member(31, 'world/a.md')));
    const mp = deepFreeze(plan(['mounted', pointer, F(60, 'f'), src, [u(61), u(62), 1, u(63), 1]]));
    assert.equal(D_.inspectPlan(mp, pointer), TEXT);
    assert.equal(D_.inspectPlan(mp, src), TEXT);
    refusedShape(() => D_.inspectPlan(mp, local));
    const cont = member(70, 'world/fixture-latch.md');
    const cp = deepFreeze(plan(null, cont));
    assert.equal(D_.inspectPlan(cp, cont), TEXT);
    refusedShape(() => D_.inspectPlan(cp, local));
    const wrong = [...p]; wrong[0] = 'narrative.fixture-plan.v2';
    refusedShape(() => D_.inspectPlan(wrong, null));
  });

  const E = (tuple, parser) => encodeExact(tuple, parser, 4096);
  const inv = E(['narrative.fixture-invoke.v1', scope, sha('a'), u(4), u(5), F(6, 'b'), u(7), 'inspect-fixture', F(8, 'c'), 'Read selected fixture plan', u(9), 1, 1000], T.parseInvocation);
  const dsp = E(['narrative.fixture-dispatch.v1', scope, sha('a'), u(4), u(5), F(6, 'b'), [u(7), inv.sha256], F(8, 'c'), u(10), u(9), 1, TEXT], T.parseDispatch);
  const set = (over = {}) => E(['narrative.fixture-settle.v1', scope, sha('a'), u(4), u(5), [u(7), inv.sha256], u(11), 'observed', [u(10), dsp.sha256], null, TEXT].map((x, i) => (i in over ? over[i] : x)), T.parseSettlement);
  const settled = (over = {}) => {
    const st = set(over.set ?? {});
    return {
      effectState: 'settled', fence: 1, settlementOutcome: 'observed',
      invocationId: u(7), invocationCanonical: inv.canonical, invocationSha: inv.sha256,
      dispatchId: u(10), dispatchCanonical: dsp.canonical, dispatchSha: dsp.sha256,
      settlementId: u(11), settlementCanonical: st.canonical, settlementSha: st.sha256, ...over.row,
    };
  };
  const none = { effectState: 'none', fence: 0, invocationId: null, dispatchId: null, settlementId: null };

  test('completionEligible: only none or exact observed settlement chain', () => {
    assert.equal(D_.completionEligible(none), true);
    assert.equal(D_.completionEligible({ ...none, fence: 1 }), false);
    assert.equal(D_.completionEligible({ ...none, invocationId: u(7) }), false);
    for (const effectState of ['reserved', 'dispatched', 'closed-undispatched']) {
      assert.equal(D_.completionEligible({ ...settled(), effectState, fence: 0 }), false, effectState);
    }
    assert.equal(D_.completionEligible(settled()), true);
    assert.equal(D_.completionEligible(settled({ row: { fence: 0 } })), false);
    assert.equal(D_.completionEligible(settled({ row: { settlementOutcome: 'not-dispatched' } })), false);
    assert.equal(D_.completionEligible(settled({ row: { dispatchId: null, dispatchCanonical: null, dispatchSha: null } })), false); // no dispatch is not observed
    assert.equal(D_.completionEligible(settled({ set: { 5: F(1, '1') } })), false); // settlement bound to another invocation
    assert.equal(D_.completionEligible(settled({ set: { 8: [u(10), sha('0')] } })), false); // settlement bound to another dispatch digest
    // malformed or partially-retained evidence fails closed with a typed failure, never true
    failCode(() => D_.completionEligible(settled({ row: { dispatchCanonical: null } })), 'corrupt-retained');
    failCode(() => D_.completionEligible(settled({ row: { invocationSha: sha('0') } })), 'corrupt-retained');
    failCode(() => D_.completionEligible(settled({ row: { settlementCanonical: `${settled().settlementCanonical} ` } })), 'corrupt-retained');
  });
});

describe('selected passage validation (pure)', () => {
  const L = u(10); const SS = u(11); const doc = u(12); const slot = u(13); const ver = u(14); const rootId = u(15);
  const path = 'passages/p1.md';
  const content = (title) => JSON.stringify(['fixture-passage.v1', [title, ['One', 'Two'], 'What now?', [['k1', 'Look', 'Look closely', null], ['k2', 'Leave', 'Walk away', 'Quietly']]]]);
  const build = (title = 'The Latch', over = {}) => {
    const rev = C.buildRevision({ libraryId: L, storageScopeId: SS, documentId: doc, versionId: ver, slotId: slot, role: 'passage', path, payload: content(title) });
    const root = C.buildRoot(L, rootId, [[path, 'passage', slot, ver, rev.d]]);
    const record = {
      root: { libraryId: L, ordinal: 0, rootId, rootDigest: root.r[2], parentRootId: null, parentRootDigest: null, membersCanonical: root.canonical, membersSha: root.sha256 },
      revision: { libraryId: L, documentId: doc, revisionId: rev.sha256, generation: 1, versionId: ver, storageScopeId: SS, slotId: slot, role: 'passage', path, tupleCanonical: rev.canonical, tupleSha: rev.sha256 },
      adoption: null,
    };
    const ref = { libraryId: L, storageScopeId: SS, rootId, rootDigest: root.r[2], member: { documentId: doc, slotId: slot, versionId: ver, role: 'passage', path }, d: rev.d, title: 'The Latch', ...over };
    return { record, ref };
  };
  const unavailable = (r) => { assert.equal(r.status, 'unavailable'); assert.deepEqual(Object.keys(r), ['status']); return r; };

  test('valid exact rows give a deep-frozen detached passage', () => {
    const { record, ref } = build();
    const r = RD.validatePassage(record, ref);
    assert.equal(r.status, 'ok');
    assert.equal(r.passage.title, 'The Latch');
    assert.deepEqual(r.passage.paragraphs, ['One', 'Two']);
    assert.deepEqual(r.passage.choices[1], ['k2', 'Leave', 'Walk away', 'Quietly']);
    assert.deepEqual(r.passage.refs, { rootId, d: ref.d, slotId: slot, versionId: ver, path });
    for (const v of [r, r.passage, r.passage.paragraphs, r.passage.choices, r.passage.choices[0], r.passage.refs, r.passage.refs.d]) assert.ok(Object.isFrozen(v));
    assert.throws(() => { r.passage.paragraphs.push('x'); }, TypeError);
    assert.throws(() => { r.passage.title = 'x'; }, TypeError);
    assert.notEqual(r.passage.refs.d, ref.d); // detached from the caller's ref
    assert.deepEqual(RD.validatePassage(record, ref), r); // deterministic
  });

  test('wrong title, crossed member, crossed root/revision or tampered bytes are unavailable and frozen', () => {
    const base = build();
    const un = unavailable(RD.validatePassage(base.record, { ...base.ref, title: 'Another Title' }));
    assert.ok(Object.isFrozen(un));
    assert.equal(RD.validatePassage(base.record, { ...base.ref, title: 'Another Title' }), un); // shared sentinel, nothing row-derived
    const ref = base.ref;
    for (const crossed of [
      { ...ref, member: { ...ref.member, versionId: u(99) } },
      { ...ref, member: { ...ref.member, slotId: u(99) } },
      { ...ref, member: { ...ref.member, path: 'passages/other.md' } },
      { ...ref, member: { ...ref.member, documentId: u(99) } },
      { ...ref, rootId: u(99) },
      { ...ref, rootDigest: sha('0') },
      { ...ref, libraryId: u(99) },
      { ...ref, d: [ref.d[0], ref.d[1], sha('0'), 1] },
      { ...ref, d: [ref.d[0], ref.d[1], ref.d[2], 2] },
      { ...ref, d: [u(99), ref.d[1], ref.d[2], 1] },
    ]) unavailable(RD.validatePassage(base.record, crossed));
    const rec = (mut) => { const r = structuredClone(base.record); mut(r); return r; };
    for (const mut of [
      (r) => { r.revision.tupleCanonical += ' '; },
      (r) => { r.revision.tupleSha = sha('0'); },
      (r) => { r.revision.versionId = u(99); },
      (r) => { r.revision.role = 'fact'; },
      (r) => { r.revision.storageScopeId = u(99); },
      (r) => { r.root.membersCanonical = '[]'; },
      (r) => { r.root.membersSha = sha('0'); },
      (r) => { r.root.ordinal = 1; },
      (r) => { r.root.parentRootId = u(98); r.root.parentRootDigest = sha('1'); },
      (r) => { r.root.rootDigest = sha('0'); },
    ]) unavailable(RD.validatePassage(rec(mut), base.ref));
    // adoption requested but absent
    unavailable(RD.validatePassage(base.record, { ...base.ref, adoption: [u(77), sha('7')] }));
    // payload that does not carry the title/shape
    const { record: bad, ref: badRef } = build('The Latch');
    const other = build('Different');
    unavailable(RD.validatePassage(other.record, { ...badRef, d: other.ref.d, rootDigest: other.ref.rootDigest }));
    assert.equal(bad.root.rootId, rootId);
  });

  test('never throws on garbage records', () => {
    const { ref } = build();
    for (const rec of [null, undefined, {}, { root: null, revision: null, adoption: null }, 'x']) unavailable(RD.validatePassage(rec, ref));
  });
});

describe('eligibility matrix and schema identity', () => {
  test('ELIGIBILITY_MATRIX has 216 unique frozen rows with the declared verdicts', () => {
    assert.equal(ELIGIBILITY_MATRIX.length, 3 * 6 * 3 * 2 * 2);
    assert.equal(ELIGIBILITY_MATRIX.length, 216);
    assert.equal(new Set(ELIGIBILITY_MATRIX.map((r) => `${r.action}|${r.phase}|${r.obstruction}|${r.fence}|${r.permit}`)).size, 216);
    assert.ok(Object.isFrozen(ELIGIBILITY_MATRIX));
    assert.ok(ELIGIBILITY_MATRIX.every(Object.isFrozen));
    assert.deepEqual([...new Set(ELIGIBILITY_MATRIX.map((r) => r.action))].sort(), ['bind', 'recordLateBind', 'reserveStart']);
    assert.deepEqual([...new Set(ELIGIBILITY_MATRIX.map((r) => r.obstruction))], [null, 'held', 'uncertain']);
    const row = (action, phase, obstruction, fence, permit) => ELIGIBILITY_MATRIX.find((r) => r.action === action && r.phase === phase && r.obstruction === obstruction && r.fence === fence && r.permit === permit);
    assert.deepEqual([row('bind', 'admitted', null, false, false).verdict, row('bind', 'admitted', null, false, false).reason], ['fresh', null]);
    assert.equal(row('bind', 'admitted', null, true, false).verdict, 'late-only');
    assert.equal(row('bind', 'admitted', 'held', false, false).reason, 'obstructed');
    assert.equal(row('reserveStart', 'admitted', null, false, true).reason, 'permit-outstanding');
    assert.equal(row('reserveStart', 'admitted', null, true, false).verdict, 'refused');
    assert.equal(row('reserveStart', 'running', null, false, false).reason, 'wrong-phase');
    assert.equal(row('recordLateBind', 'admitted', 'uncertain', true, true).verdict, 'fresh');
    for (const a of ['bind', 'reserveStart', 'recordLateBind']) for (const ph of ['published', 'rejected']) assert.equal(row(a, ph, null, false, false).reason, 'terminal');
    const fresh = ELIGIBILITY_MATRIX.filter((r) => r.verdict === 'fresh');
    assert.ok(fresh.every((r) => r.phase === 'admitted'));
    assert.equal(fresh.length, 1 + 1 + 12); // bind and reserveStart: only the clean admitted row; recordLateBind: all 12 admitted rows
  });

  const sql = readFileSync(join(pkg, 'test/fixture/ddl.sql'), 'utf8');
  const FX = ['fx_permission', 'fx_catalogue', 'fx_mount', 'fx_budget', 'fx_opening', 'fx_revision', 'fx_root', 'fx_custody', 'fx_adoption', 'fx_event'];

  test('ten fx_* relations live only in schema campaign_authority_fixture and match the DDL', () => {
    const cfgs = SC.fixtureRelations.map((t) => getTableConfig(t));
    assert.equal(SC.fixtureRelations.length, 10);
    assert.deepEqual(cfgs.map((c) => c.name).sort(), [...FX].sort());
    assert.ok(cfgs.every((c) => c.schema === 'campaign_authority_fixture'));
    assert.equal(SC.fixtureSchema.schemaName, 'campaign_authority_fixture');
    const created = [...sql.matchAll(/^CREATE TABLE "([^"]+)"\."([^"]+)"/gm)];
    assert.equal(created.length, 10);
    assert.ok(created.every((m) => m[1] === 'campaign_authority_fixture'));
    assert.deepEqual(created.map((m) => m[2]).sort(), [...FX].sort());
    assert.equal([...sql.matchAll(/^CREATE SCHEMA /gm)].length, 1);
    // each Drizzle column has its SQL column in the matching DDL table
    for (const c of cfgs) {
      const block = sql.slice(sql.indexOf(`"${c.name}" (`));
      for (const col of c.columns) assert.ok(block.includes(`"${col.name}"`), `${c.name}.${col.name}`);
    }
    assert.ok(!/synthetic/i.test(sql));
    assert.ok(!cfgs.some((c) => /synthetic/i.test(c.name)));
    assert.ok(!SC.fixtureRelations.some((t) => getTableConfig(t).name === 'synthetic_effect'));
  });

  test('exactly three permanent narrative tables, none in the fixture schema, no fx_/synthetic tables', () => {
    assert.deepEqual(Object.keys(persistence).sort(), ['narrativeCampaign', 'narrativeOperation', 'narrativeScene']);
    const names = Object.values(persistence).map((t) => getTableConfig(t));
    assert.deepEqual(names.map((c) => c.name).sort(), ['narrative_campaign', 'narrative_operation', 'narrative_scene']);
    assert.ok(names.every((c) => c.schema === undefined || c.schema === 'public'));
    assert.ok(names.every((c) => !c.name.startsWith('fx_') && !/synthetic/i.test(c.name)));
    for (const f of readdirSyncSafe(join(pkg, 'src/persistence'))) assert.ok(!/campaign_authority_fixture|synthetic_effect/.test(readFileSync(join(pkg, 'src/persistence', f), 'utf8')), f);
  });
});

import { readdirSync } from 'node:fs';
function readdirSyncSafe(d) { return readdirSync(d).filter((f) => f.endsWith('.ts')); }
