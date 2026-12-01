// LIB-E1-12 T01R Part A: reference successor pre-origin selection, exact count and bounds.
// Recording stub query path; no SQL executed (native A3/A6 pending). Part B (admission/replay) not covered.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { commitmentNamespace, commitmentRoot, originalReference } from '../dist/server/identity-codec.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import {
  assertReferenceStructuralBounds, precheckReferenceRetainedRows, referenceResultingMemberCount,
  reserveAuthoredReference,
} from '../dist/server/reference-releases.js';
import {
  libraryCollection, libraryFixtureBudget, libraryMemberSlot, libraryMemberVersion, libraryRoot, libraryScope,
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
