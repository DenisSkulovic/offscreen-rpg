// LIB-E1-12 T01R Part A: reference successor pre-origin selection, exact count and bounds.
// Recording stub query path; no SQL executed (native A3/A6 pending). Part B (admission/replay) below.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { commitmentNamespace, commitmentReferencePrepare, commitmentRoot, originalReference } from '../dist/server/identity-codec.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import {
  assertReferenceStructuralBounds, precheckReferenceRetainedRows, referenceResultingMemberCount,
  makeReference, reserveAuthoredReference,
} from '../dist/server/reference-releases.js';
import {
  libraryCollection, libraryFixtureBudget, libraryMemberSlot, libraryMemberVersion, libraryReferencePreparation,
  libraryRelease, libraryRoot, libraryScope,
} from '../dist/persistence/schema.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hex = (c) => c.repeat(64);
const LIB = id(1), SCOPE = id(2), INTENT = id(3), BUDGET = id(4);
const NS = { deploymentId: id(5), endpoint: 'http://127.0.0.1:19000', region: 'us-east-1', bucket: 'lib-fixture-01' };
const nsCommit = commitmentNamespace(NS);
const config = { scopeId: SCOPE, ...NS, credentials: { accessKeyId: 'a', secretAccessKey: 'b' } };
const PARENT = { libraryId: LIB, rootId: id(6), digest: hex('c'), format: 'library.root.v1' };
const meta = (title, role = 'world-reference') => ({ role, authority: 'source', visibility: 'storyteller-private', title, provenance: [] });
const REV = { documentId: id(12), revisionId: hex('d'), generation: 2 };
const revised = (over = {}) => ({
  slotId: id(10), versionId: id(11), documentId: id(12), path: 'a.md', metadata: meta('A'), body: 'a',
  base: { versionId: id(13), revision: REV }, ...over,
});
const fresh = (over = {}) => ({
  slotId: id(20), versionId: id(21), documentId: id(22), path: 'b.md', metadata: meta('B'), body: 'b', base: null, ...over,
});
const permission = { permissionId: id(7), epoch: 1, ownerId: 'owner', libraryId: LIB, purpose: 'world' };
function makeBinding(entries, over = {}) {
  const parent = 'predecessor' in over ? over.predecessor : PARENT;
  const c = originalReference({
    intentId: INTENT, authorId: 'owner', clientKey: 'k', budgetId: BUDGET, libraryId: LIB,
    namespace: { scopeId: SCOPE, namespaceDigest: nsCommit.digest }, purpose: 'world', parent,
    rootId: id(8), releaseId: id(9), label: 'L', permission, entries,
  });
  return {
    intentId: INTENT, authorId: 'owner', clientKey: 'k', budgetId: BUDGET, libraryId: LIB,
    namespace: { storageScopeId: SCOPE, namespaceDigest: nsCommit.digest }, purpose: 'world',
    predecessor: PARENT, rootId: id(8), releaseId: id(9), label: 'L', requestDigest: c.digest,
    requestCanonical: c.canonical, permission, entries, ...over,
  };
}

const goodRows = () => ({
  collection: { id: LIB, kind: 'reference', referencePurpose: 'world', ownerId: 'owner', scopeId: SCOPE },
  scope: { kind: 'reference', namespaceDigest: nsCommit.digest, namespaceDescriptor: nsCommit.canonical },
  head: { libraryId: LIB, id: id(6), digest: hex('c'), ordinal: 3, memberCount: 5 },
  slot: { scopeId: SCOPE, path: 'a.md', documentId: id(12), bornOrdinal: 0 },
  version: { id: id(13), ordinal: 3, scopeId: SCOPE, documentId: id(12), revisionId: hex('d'), generation: 2n, role: 'world-reference', authority: 'source', visibility: 'storyteller-private' },
  slotCollision: [], versionCollision: [],
});

/** Per-table queues: slot -> [revision lookup..., collision]; version -> [greatest..., collision]. */
function run(binding, rows) {
  const log = [];
  const queues = new Map([
    [libraryCollection, [[rows.collection]]], [libraryScope, [[rows.scope]]], [libraryRoot, [[rows.head]]],
    [libraryMemberSlot, [...binding.entries.filter((e) => e.base).map(() => [rows.slot]), ...(binding.entries.some((e) => !e.base) ? [rows.slotCollision] : [])]],
    [libraryMemberVersion, [...binding.entries.filter((e) => e.base).map(() => [rows.version]), rows.versionCollision]],
  ]);
  const chain = (rs) => { const q = { where: () => q, orderBy: () => q, limit: () => q, for: () => q, then: (a, b) => Promise.resolve(rs).then(a, b) }; return q; };
  const tx = {
    select() { return { from(table) {
      const name = table === libraryFixtureBudget ? 'BUDGET' : 'other';
      log.push(name === 'BUDGET' ? 'budget' : 'select');
      const q = queues.get(table);
      return chain(q && q.length > 0 ? q.shift() : []);
    } }; },
    insert() { log.push('insert'); throw new Error('insert'); },
    update() { log.push('update'); throw new Error('update'); },
  };
  const deps = {
    database: { transaction: async (_p, fn) => fn(tx) }, namespaces: [config],
    authority: { lockReference: async () => binding },
  };
  return { log, call: () => reserveAuthoredReference(deps, INTENT, 10_000) };
}
const refusesBeforeOrigin = async (binding, rows, code) => {
  const r = run(binding, rows);
  await assert.rejects(r.call(), (e) => e instanceof LibraryError && e.code === code, `expected ${code}`);
  assert.ok(!r.log.includes('budget') && !r.log.includes('insert') && !r.log.includes('update'), r.log.join());
};

describe('T01R-A successor acceptance', () => {
  it('mixed successor (one revised, one new) passes every pre-origin check and reaches the charge step', async () => {
    const r = run(makeBinding([revised(), fresh()]), goodRows());
    await assert.rejects(r.call(), (e) => e instanceof LibraryError && e.code === 'not-found'); // budget row absent in stub
    assert.ok(r.log.includes('budget') && !r.log.includes('insert'));
  });
  it('all-new successor accepted; genesis with a base still refused', async () => {
    const r = run(makeBinding([fresh()]), goodRows());
    await assert.rejects(r.call(), (e) => e.code === 'not-found');
    const g = makeBinding([revised()], { predecessor: null });
    await refusesBeforeOrigin(g, goodRows(), 'invalid-input');
  });
  it('exact count = parent + null-base entries; root digest differs from old-head count', () => {
    const b = makeBinding([revised(), fresh()]);
    assert.equal(referenceResultingMemberCount(b, 5), 6);
    assert.equal(referenceResultingMemberCount(makeBinding([revised()]), 5), 5);
    assert.equal(referenceResultingMemberCount({ predecessor: null, entries: [fresh(), fresh({ slotId: id(30) })] }, null), 2);
    const mk = (n) => commitmentRoot({ libraryId: LIB, rootId: id(8), ordinal: 4, parent: PARENT, kind: 'reference-world', scopeId: SCOPE, resultingMemberCount: n,
      members: b.entries.map((e) => ({ memberId: e.slotId, versionId: e.versionId, path: e.path, scopeId: SCOPE, revision: { documentId: e.documentId, revisionId: hex('e'), generation: 1 }, metadata: e.metadata, baseVersionId: e.base ? e.base.versionId : null })) });
    assert.notEqual(mk(6).digest, mk(5).digest);
    assert.throws(() => referenceResultingMemberCount(b, null), (e) => e.code === 'corrupt');
  });
});

describe('T01R-A refusals before permit/origin (zero origin/charge/insert statements)', () => {
  const both = () => makeBinding([revised(), fresh()]);
  it('stale base version', () => refusesBeforeOrigin(both(), { ...goodRows(), version: { ...goodRows().version, id: id(99) } }, 'conflict'));
  it('wrong base revision SHA', () => refusesBeforeOrigin(both(), { ...goodRows(), version: { ...goodRows().version, revisionId: hex('f') } }, 'conflict'));
  it('wrong generation', () => refusesBeforeOrigin(both(), { ...goodRows(), version: { ...goodRows().version, generation: 3n } }, 'conflict'));
  it('wrong slot path', () => refusesBeforeOrigin(both(), { ...goodRows(), slot: { ...goodRows().slot, path: 'other.md' } }, 'conflict'));
  it('foreign slot scope', () => refusesBeforeOrigin(both(), { ...goodRows(), slot: { ...goodRows().slot, scopeId: id(77) } }, 'conflict'));
  it('missing retained slot', () => refusesBeforeOrigin(both(), { ...goodRows(), slot: undefined }, 'conflict'));
  it('stale predecessor (head moved)', () => refusesBeforeOrigin(both(), { ...goodRows(), head: { ...goodRows().head, digest: hex('9') } }, 'conflict'));
  it('stored base role wrong for purpose', () => refusesBeforeOrigin(both(), { ...goodRows(), version: { ...goodRows().version, role: 'rule-reference' } }, 'conflict'));
  it('entry role wrong for purpose (shape, before any query)', () => refusesBeforeOrigin(makeBinding([fresh({ metadata: meta('B', 'rule-reference') })]), goodRows(), 'invalid-input'));
  it('new entry collides with retained slot/path/document', () => refusesBeforeOrigin(both(), { ...goodRows(), slotCollision: [{ id: id(50) }] }, 'conflict'));
  it('new entry reserved version id already retained', () => refusesBeforeOrigin(both(), { ...goodRows(), versionCollision: [{ id: id(21) }] }, 'conflict'));
});

describe('T01R-A bounds', () => {
  const cfgArgs = (b, pOrd, pCount) => [b, INTENT, b.requestCanonical, b.requestDigest, pOrd, nsCommit.canonical, config, pCount];
  const b = makeBinding([fresh()]);
  it('64 releases: ordinal 63 ok, 64 refused', () => {
    precheckReferenceRetainedRows(...cfgArgs(b, 62, 5));
    assert.throws(() => precheckReferenceRetainedRows(...cfgArgs(b, 63, 5)), (e) => e.code === 'limit-exceeded');
  });
  it('16384 slots: cap ok, cap+1 refused', () => {
    precheckReferenceRetainedRows(...cfgArgs(b, 3, 16383));
    assert.throws(() => precheckReferenceRetainedRows(...cfgArgs(b, 3, 16384)), (e) => e.code === 'limit-exceeded');
  });
  it('root canonical 500 KiB cap/cap+1, discriminated from the 512 KiB complete-row bound', () => {
    assertReferenceStructuralBounds(0, 1, 'x'.repeat(500 * 1024));
    assert.throws(() => assertReferenceStructuralBounds(0, 1, 'x'.repeat(500 * 1024 + 1)), (e) => e.code === 'limit-exceeded');
    const row = { libraryId: LIB, ordinal: 0, id: id(8), digest: hex('a'), format: 'library.root.v1', parentOrdinal: null, parentId: null, memberCount: 1, deltaMetadata: 'x'.repeat(500 * 1024 + 1) };
    assert.ok(measureRowBytes('library_root', row) <= 512 * 1024); // row bound alone would accept
  });
  it('opening precheck enforces canonical guard independently (source structure)', () => {
    const pub = readFileSync(new URL('../src/server/publication.ts', import.meta.url), 'utf8');
    const body = pub.slice(pub.indexOf('export function precheckOpeningRetainedRows'));
    const g = body.indexOf('MAX_ROOT_COMMITMENT_CANONICAL_BYTES');
    assert.ok(g > 0 && g < body.indexOf("precheckMaxShape('library_root'"));
  });
});

// ---------------------------------------------------------------------------------------------
// T01R Part B: exact retained replay, historical admitted verification, admission of a mixed successor.
// Recording stub only (no SQL): row-lock ordering, jsonb round-trip and unique constraints are NOT
// behaviorally covered here (native A3). The origin is unreachable: no DocumentVersioning is supplied.
// ---------------------------------------------------------------------------------------------
const CONF = [{ documentId: id(12), revisionId: hex('e'), generation: 3 }, { documentId: id(22), revisionId: hex('f'), generation: 1 }];
function scenario(over = {}) {
  const entries = [revised(), fresh()];
  const binding = makeBinding(entries, over.bindingOver);
  const members = entries.map((e, i) => ({
    memberId: e.slotId, versionId: e.versionId, path: e.path, scopeId: SCOPE, revision: CONF[i], metadata: e.metadata,
    baseVersionId: e.base ? e.base.versionId : null,
  }));
  const rootCommit = commitmentRoot({ libraryId: LIB, rootId: id(8), ordinal: 4, parent: PARENT, kind: 'reference-world', scopeId: SCOPE, resultingMemberCount: over.count ?? 6, members });
  const nextRoot = { libraryId: LIB, rootId: id(8), digest: rootCommit.digest, format: 'library.root.v1' };
  const prep = commitmentReferencePrepare({
    intentId: INTENT, authorId: 'owner', libraryId: LIB, scopeId: SCOPE, purpose: 'world', requestDigest: binding.requestDigest,
    namespaceDigest: nsCommit.digest, parent: PARENT, nextRoot, releaseId: id(9), label: 'L', members,
  });
  return { entries, binding, rootCommit, nextRoot, prep };
}
const prepRow = (sc, status, over = {}) => ({
  id: INTENT, authorId: 'owner', clientKey: 'k', libraryId: LIB, referencePurpose: 'world', scopeId: SCOPE,
  namespaceDigest: nsCommit.digest, parentLibraryId: LIB, parentOrdinal: 3, parentRootId: id(6), reservedRootId: id(8),
  reservedReleaseId: id(9), releaseLabel: 'L', requestCanonical: sc.binding.requestCanonical, requestDigest: sc.binding.requestDigest,
  expectedAuthorBinding: [id(7), 1, 'owner', LIB, 'world'], budgetId: BUDGET, status,
  verifiedReceiptDigest: status === 'reserved' ? null : sc.prep.digest, attemptCount: 1,
  permitState: sc.entries.map((e, i) => ({ originalItemId: e.documentId, originalCanonical: JSON.stringify([1, 2, 3, 4, 5, e.body]), originalDigest: hex('a'), attemptCount: 1, attempts: [{ state: 'verified', confirmedRef: CONF[i] }] })),
  ...over,
});
const rootRow = (sc, over = {}) => ({ libraryId: LIB, ordinal: 4, id: id(8), digest: sc.rootCommit.digest, format: 'library.root.v1', parentOrdinal: 3, parentId: id(6), memberCount: 6, deltaMetadata: JSON.parse(sc.rootCommit.canonical), ...over });
const releaseRow = (over = {}) => ({ id: id(9), libraryId: LIB, ordinal: 4, rootId: id(8), label: 'L', eligibility: 'active', epoch: 1, ...over });
const PRED = { libraryId: LIB, id: id(6), digest: hex('c'), ordinal: 3, memberCount: 5 };
const NEWER_HEAD = { libraryId: LIB, id: id(60), digest: hex('9'), ordinal: 5, memberCount: 7 };

/** q.<table> = queue of row-arrays (last repeats). root: {ordered: rows, byId: queue}. */
function stub(sc, status, q) {
  const log = [], inserts = [];
  const names = new Map([[libraryReferencePreparation, 'prep'], [libraryScope, 'scope'], [libraryCollection, 'collection'], [libraryRoot, 'root'],
    [libraryMemberSlot, 'slot'], [libraryMemberVersion, 'version'], [libraryRelease, 'release'], [libraryFixtureBudget, 'budget']]);
  const queues = { prep: [[prepRow(sc, status)]], scope: [[goodRows().scope, ]], collection: [[goodRows().collection]], slot: [], version: [], release: [], root: [], ...q };
  queues.scope = [[{ ...goodRows().scope, deploymentId: NS.deploymentId, bucket: NS.bucket }]];
  const pop = (name) => { const a = queues[name]; return a.length > 1 ? a.shift() : a.length === 1 ? a[0] : []; };
  const chain = (rs) => { const c = { where: () => c, orderBy: () => { c.ordered = true; return c; }, limit: () => c, for: () => c,
    then: (a, b) => Promise.resolve(c.ordered && rs.orderedRows ? rs.orderedRows : rs.rows).then(a, b) }; return c; };
  const tx = {
    select() { return { from(table) {
      const name = names.get(table); log.push('select:' + name);
      if (name === 'root') return chain({ rows: pop('root'), orderedRows: q.ordered ?? [PRED] });
      return chain({ rows: pop(name) });
    } }; },
    insert(table) { const name = names.get(table); log.push('insert:' + name); return { values: (v) => { inserts.push({ name, v }); return Promise.resolve(); } }; },
    update(table) { log.push('update:' + names.get(table)); return { set: () => ({ where: () => Promise.resolve() }) }; },
  };
  const deps = { database: { transaction: async (_p, fn) => fn(tx) }, namespaces: [config], authority: { lockReference: async () => sc.binding },
    resolver: {}, executor: { deadlineEpochMs: Date.now() + 60_000, executorId: id(40), stoppedExecutors: [] } };
  return { log, inserts, deps, tx, api: makeReference(deps) };
}
const mutating = (log) => log.filter((l) => /^(insert|update):/.test(l) || l === 'select:budget');
const refuses = (p, code) => assert.rejects(p, (e) => e instanceof LibraryError && (code === undefined || e.code === code));
const admittedQ = (sc, over = {}) => ({
  root: [[PRED], [rootRow(sc, over.root)]], slot: [[goodRows().slot]], version: [[goodRows().version]], release: [[releaseRow(over.release)]], ...over.q,
});
const freshQ = () => ({ ordered: [PRED], slot: [[goodRows().slot], [], [goodRows().slot], []], version: [[goodRows().version], []], root: [[]], release: [[]] });

describe('T01R-B verified and admitted prepare replay', () => {
  it('verified prepare replay returns the retained receipt with zero charge/permit/insert/update', async () => {
    const sc = scenario(); const s = stub(sc, 'verified', freshQ());
    const ref = await s.api.prepareReference(INTENT);
    assert.equal(ref.digest, sc.prep.digest);
    assert.deepEqual(mutating(s.log), []);
  });
  it('verified (not admitted) replay still requires the current head: moved head refuses', async () => {
    const sc = scenario(); const s = stub(sc, 'verified', { ...freshQ(), ordered: [NEWER_HEAD] });
    await refuses(s.api.prepareReference(INTENT), 'conflict');
    assert.deepEqual(mutating(s.log), []);
  });
  it('admitted successor replay after its own commit returns the original receipt, no write', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', { ...admittedQ(sc), ordered: [{ ...PRED, id: id(8), digest: sc.rootCommit.digest, ordinal: 4, memberCount: 6 }] });
    const ref = await s.api.prepareReference(INTENT);
    assert.equal(ref.digest, sc.prep.digest);
    assert.deepEqual(mutating(s.log), []);
  });
  it('admitted replay after ANOTHER successor became head still returns the original (head ignored)', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', { ...admittedQ(sc), ordered: [NEWER_HEAD] });
    const ref = await s.api.prepareReference(INTENT);
    assert.equal(ref.digest, sc.prep.digest);
    assert.deepEqual(mutating(s.log), []);
  });
  it('quarantined retained row is refused on reserve replay', async () => {
    const sc = scenario(); const s = stub(sc, 'quarantined', {});
    await refuses(s.api.prepareReference(INTENT), 'conflict');
    assert.deepEqual(mutating(s.log), []);
  });
  it('reserve replay of admitted row reports its actual status without charge', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', {});
    const r = await reserveAuthoredReference(s.deps, INTENT, 10_000);
    assert.equal(r.status, 'admitted');
    assert.deepEqual(mutating(s.log), []);
  });
  it('changed permission on a retained row is refused', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', {});
    s.deps.authority.lockReference = async () => ({ ...sc.binding, permission: { ...permission, epoch: 2 } });
    await refuses(s.api.prepareReference(INTENT));
  });
  it('changed body (different request) is refused', async () => {
    const sc = scenario(); const other = makeBinding([revised({ body: 'zzz' }), fresh()]);
    const s = stub(sc, 'admitted', {});
    s.deps.authority.lockReference = async () => other;
    await refuses(s.api.prepareReference(INTENT), 'conflict');
  });
  it('changed namespace (untrusted digest) is refused', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', {});
    s.deps.authority.lockReference = async () => ({ ...sc.binding, namespace: { ...sc.binding.namespace, namespaceDigest: hex('1') } });
    await refuses(s.api.prepareReference(INTENT));
  });
  it('tampered stored receipt digest is refused', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', { ...admittedQ(sc), prep: [[prepRow(sc, 'admitted', { verifiedReceiptDigest: hex('1') })]] });
    await refuses(s.api.prepareReference(INTENT), 'corrupt');
  });
  for (const [name, over] of [
    ['forged root digest', { root: { digest: hex('1') } }],
    ['forged root member count', { root: { memberCount: 5 } }],
    ['forged root parent', { root: { parentId: id(61) } }],
    ['forged root delta', { root: { deltaMetadata: [] } }],
    ['release bound to another root', { release: { rootId: id(62) } }],
    ['release label differs', { release: { label: 'X' } }],
    ['release ordinal differs', { release: { ordinal: 9 } }],
    ['release epoch invalid', { release: { epoch: 0 } }],
    ['release invalid state', { release: { eligibility: 'bogus' } }],
  ]) {
    it('admitted replay refuses ' + name, async () => {
      const sc = scenario(); const s = stub(sc, 'admitted', admittedQ(sc, over));
      await refuses(s.api.prepareReference(INTENT), 'conflict');
      assert.deepEqual(mutating(s.log), []);
    });
  }
});

describe('T01R-B admission of a mixed successor', () => {
  it('fresh admission inserts a slot only for the null-base entry, versions for both, exact count and release, one tx', async () => {
    const sc = scenario(); const s = stub(sc, 'verified', freshQ());
    const root = await s.api.admitReference(s.tx, INTENT, { id: INTENT, digest: sc.prep.digest });
    assert.deepEqual(root, sc.nextRoot);
    const slotIns = s.inserts.filter((i) => i.name === 'slot');
    assert.deepEqual(slotIns.map((i) => i.v.id), [id(20)]);
    assert.equal(slotIns[0].v.bornOrdinal, 4);
    assert.deepEqual(s.inserts.filter((i) => i.name === 'version').map((i) => i.v.id), [id(11), id(21)]);
    const r = s.inserts.find((i) => i.name === 'root').v;
    assert.equal(r.memberCount, 6); assert.equal(r.ordinal, 4); assert.equal(r.parentOrdinal, 3); assert.equal(r.digest, sc.rootCommit.digest);
    assert.equal(s.inserts.filter((i) => i.name === 'release').length, 1);
    assert.ok(s.log.includes('update:prep'));
  });
  it('admitted retry after another head returns the original root with no write', async () => {
    const sc = scenario(); const s = stub(sc, 'admitted', { ...admittedQ(sc), ordered: [NEWER_HEAD] });
    const root = await s.api.admitReference(s.tx, INTENT, { id: INTENT, digest: sc.prep.digest });
    assert.deepEqual(root, sc.nextRoot);
    assert.deepEqual(mutating(s.log), []);
  });
  it('admitted retry with forged association or wrong receipt is refused', async () => {
    const sc = scenario();
    const a = stub(sc, 'admitted', admittedQ(sc, { release: { rootId: id(62) } }));
    await refuses(a.api.admitReference(a.tx, INTENT, { id: INTENT, digest: sc.prep.digest }), 'conflict');
    const b = stub(sc, 'admitted', admittedQ(sc));
    await refuses(b.api.admitReference(b.tx, INTENT, { id: INTENT, digest: hex('1') }), 'conflict');
    assert.deepEqual(mutating(a.log).concat(mutating(b.log)), []);
  });
  it('structural bound at admission: 16385th member (locked 16384 + 1 new) with the MATCHING receipt is refused as exactly limit-exceeded, no write', async () => {
    // Root commitment and preparation receipt are built from the ACTUAL locked predecessor count + one null-base member.
    const sc = scenario({ count: 16385 });
    assert.equal(referenceResultingMemberCount(sc.binding, 16384), 16385);
    const s = stub(sc, 'verified', { ...freshQ(), ordered: [{ ...PRED, memberCount: 16384 }] });
    // matching receipt: the stored (stubbed verifiedReceiptDigest) and presented digests equal the computed preparation digest.
    assert.equal(prepRow(sc, 'verified').verifiedReceiptDigest, sc.prep.digest);
    await refuses(s.api.admitReference(s.tx, INTENT, { id: INTENT, digest: sc.prep.digest }), 'limit-exceeded');
    assert.equal(s.inserts.length, 0);
    assert.deepEqual(mutating(s.log), []);
    // Discriminator: a WRONG receipt on the same over-cap state is a distinct conflict refusal, not the cap error.
    const w = stub(sc, 'verified', { ...freshQ(), ordered: [{ ...PRED, memberCount: 16384 }] });
    await refuses(w.api.admitReference(w.tx, INTENT, { id: INTENT, digest: hex('1') }), 'conflict');
    assert.equal(w.inserts.length, 0);
  });
  it('adjacent 16384-member successor (locked 16383 + 1 new) passes the bound and exercises admission with the matching receipt', async () => {
    const sc = scenario({ count: 16384 });
    assert.equal(referenceResultingMemberCount(sc.binding, 16383), 16384);
    const s = stub(sc, 'verified', { ...freshQ(), ordered: [{ ...PRED, memberCount: 16383 }] });
    const root = await s.api.admitReference(s.tx, INTENT, { id: INTENT, digest: sc.prep.digest });
    assert.deepEqual(root, sc.nextRoot);
    assert.equal(s.inserts.find((i) => i.name === 'root').v.memberCount, 16384);
    assert.equal(s.inserts.find((i) => i.name === 'root').v.digest, sc.rootCommit.digest);
  });
  it('NOT behaviorally covered (stub): constraint/unique violations, jsonb round-trip, real row locks and rollback atomicity of the one tx; native A3', () => {});
});
