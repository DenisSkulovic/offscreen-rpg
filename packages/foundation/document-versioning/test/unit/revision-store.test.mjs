// DV-E1-03 T03 (DV-A2 + H01/M02 consumers): normal path, bounded origin, delta anchors, refusal families.
// Invented data; expected refs are SHA-256 over hand-authored canonical record text, never derived from the service.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { DocumentVersioning, DocumentVersioningError } from '../../dist/index.js';
import {
  DOC, DOC2, DOC3, FORMAT, MAX_PHYSICAL, SCHEMA_A, SCHEMA_B,
  createMemoryOrigin, deltaObject, installChain, jsonRecord, keyOf, largeBody, mdRecord, rejectsWith, sha,
  snapshotBaseline, snapshotObject,
} from '../fixtures/memory-origin.mjs';

const fresh = () => {
  const origin = createMemoryOrigin();
  return { origin, svc: new DocumentVersioning(origin.store) };
};
const md = (body) => ({ kind: 'markdown', body });
const gk = (doc = DOC) => `document-versioning/v1/${doc}/genesis.bin`;

/** Earlier objects must survive byte for byte (immutability). */
function assertPrefix(before, after) {
  for (const [k, v] of before) assert.equal(after.get(k), v, `object ${k} changed`);
}

test('create: one GET one PUT, fixed key/type, independent ref, snapshot tag, exact stored bytes', async () => {
  const { origin, svc } = fresh();
  const hand = `{"content":{"body":"Alpha lore.","kind":"markdown"},"documentId":"${DOC}","format":"${FORMAT}","generation":1,"parent":null}`;
  const expected = { documentId: DOC, revisionId: sha(Buffer.from(hand, 'utf8')), generation: 1 };
  const ref = await svc.create({ documentId: DOC, content: md('Alpha lore.') });
  assert.deepEqual(ref, expected);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].contentType, 'application/octet-stream');
  assert.equal(origin.trace[1].maxBytes, MAX_PHYSICAL);
  assert.equal(origin.tag(gk()), 0);
  assert.deepEqual(inflateSync(origin.raw(gk()).subarray(13)), Buffer.from(hand, 'utf8'));
  origin.assertNoExists();
});

test('create repeat converges; other genesis for the same UUID is identity-conflict with original untouched', async () => {
  const { origin, svc } = fresh();
  const ref = await svc.create({ documentId: DOC, content: md('Alpha lore.') });
  const before = origin.snapshot();
  origin.resetTrace();
  assert.deepEqual(await svc.create({ documentId: DOC, content: md('Alpha lore.') }), ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].result, 'already-exists');
  assert.deepEqual(origin.snapshot(), before);
  origin.resetTrace();
  await rejectsWith(svc.create({ documentId: DOC, content: md('Different genesis.') }), 'identity-conflict');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual(origin.snapshot(), before);
  origin.assertNoExists();
});

test('read: snapshot is one GET, returns only copied record and bytes, no anchor or path', async () => {
  const { origin, svc } = fresh();
  const g1 = mdRecord(DOC, 1, null, 'Alpha lore.');
  const ref = await svc.create({ documentId: DOC, content: md('Alpha lore.') });
  origin.resetTrace();
  const out = await new DocumentVersioning(origin.store).read(ref);
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
  assert.deepEqual(Object.keys(out), ['record', 'bytes']);
  assert.deepEqual(Buffer.from(out.bytes), g1.bytes);
  assert.deepEqual(out.record, {
    format: FORMAT, documentId: DOC, generation: 1, parent: null, content: md('Alpha lore.'),
  });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('document-versioning/') && !text.includes('anchor') && !text.includes('.bin'));
});

test('canonical JSON content: key order, schema, independent ref', async () => {
  const { svc } = fresh();
  const rec = jsonRecord(DOC, 1, null, SCHEMA_A, '{"a":1,"b":[true,null]}', { a: 1, b: [true, null] });
  const ref = await svc.create({ documentId: DOC, content: { kind: 'json', schemaId: SCHEMA_A, data: { b: [true, null], a: 1 } } });
  assert.deepEqual(ref, rec.ref);
  assert.deepEqual(Buffer.from((await svc.read(ref)).bytes), rec.bytes);
});

test('large incremental history: delta tags persisted, exact GET/PUT maxima, immutable priors, fresh-instance history/compare', async () => {
  const { origin, svc } = fresh();
  const recs = [mdRecord(DOC, 1, null, largeBody(0))];
  for (let v = 1; v <= 3; v += 1) recs.push(mdRecord(DOC, v + 1, recs[v - 1].ref, largeBody(v)));
  const [g1, g2, g3, g4] = recs;

  assert.deepEqual(await svc.create({ documentId: DOC, content: md(largeBody(0)) }), g1.ref);
  assert.deepEqual(origin.ops(), [`put ${keyOf(g1.ref)}`, `get ${keyOf(g1.ref)}`]);
  assert.equal(origin.tag(keyOf(g1.ref)), 0);
  let before = origin.snapshot();

  // gen 2: parent is a snapshot. 1 parent GET, 1 PUT, readback child + its anchor.
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: g1.ref, content: md(largeBody(1)) }), g2.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g1.ref)}`, `put ${keyOf(g2.ref)}`, `get ${keyOf(g2.ref)}`, `get ${keyOf(g1.ref)}`,
  ]);
  assert.equal(origin.tag(keyOf(g2.ref)), 1);
  assert.deepEqual(origin.anchorOf(keyOf(g2.ref)), { generation: 1, revisionId: g1.ref.revisionId });
  assert.ok(100 * origin.raw(keyOf(g2.ref)).length <= 65 * snapshotBaseline(g2.bytes), 'delta within 65% of independent baseline');
  assertPrefix(before, origin.snapshot());
  before = origin.snapshot();

  // gen 3 and 4: parent is a delta. Parent GET + anchor GET, 1 PUT, readback child + anchor = 4 GET / 1 PUT.
  for (const [parent, child] of [[g2, g3], [g3, g4]]) {
    origin.resetTrace();
    const content = md(child.content.body);
    assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: parent.ref, content }), child.ref);
    assert.deepEqual(origin.ops(), [
      `get ${keyOf(parent.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(child.ref)}`,
      `get ${keyOf(child.ref)}`, `get ${keyOf(g1.ref)}`,
    ]);
    assert.equal(origin.count('get'), 4);
    assert.equal(origin.count('put'), 1);
    assert.equal(origin.tag(keyOf(child.ref)), 1);
    assert.equal(origin.anchorOf(keyOf(child.ref)).revisionId, g1.ref.revisionId);
    assertPrefix(before, origin.snapshot());
    before = origin.snapshot();
  }

  // No-op revise on a delta parent: two GETs, zero PUT, same ref.
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: g4.ref, content: md(largeBody(3)) }), g4.ref);
  assert.deepEqual(origin.ops(), [`get ${keyOf(g4.ref)}`, `get ${keyOf(g1.ref)}`]);
  assert.equal(origin.count('put'), 0);

  // Fresh instance: history, read, compare with exact GET counts.
  const other = new DocumentVersioning(origin.store);
  for (const r of recs) {
    origin.resetTrace();
    const out = await other.read(r.ref);
    assert.deepEqual(Buffer.from(out.bytes), r.bytes);
    assert.equal(origin.count('get'), r.ref.generation === 1 ? 1 : 2);
  }
  origin.resetTrace();
  const same = await other.compare(g3.ref, g3.ref);
  assert.equal(origin.count('get'), 2); // same ref: one reconstruction
  assert.deepEqual([same.sameRevision, same.sameContent], [true, true]);
  origin.resetTrace();
  const diff = await other.compare(g2.ref, g4.ref);
  assert.equal(origin.count('get'), 4); // two distinct delta refs
  assert.deepEqual([diff.sameRevision, diff.sameContent], [false, false]);
  assert.deepEqual(diff.left, md(largeBody(1)));
  assert.deepEqual(diff.right, md(largeBody(3)));
  origin.resetTrace();
  await other.compare(g1.ref, g1.ref);
  assert.equal(origin.count('get'), 1);
  origin.assertNoExists();
});

test('hand chain: changed revise on delta parent with distinct alternate delta winner anchor = 4 GET / 1 PUT', async () => {
  const { origin, svc } = fresh();
  const { g1, g2, g3 } = await installChain(origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  const winner = await deltaObject(g2, g4); // independent valid delta anchored to the OTHER snapshot (gen 2)
  origin.put(keyOf(g4.ref), winner);
  const before = origin.snapshot();
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
  assert.equal(origin.count('get'), 4);
  assert.equal(origin.count('put'), 1);
  assert.equal(origin.trace[2].result, 'already-exists');
  assert.notEqual(origin.trace[2].sha, sha(winner), 'proposed bytes differ from winner bytes');
  assert.equal(origin.tag(keyOf(g4.ref)), 1);
  assert.deepEqual(origin.snapshot(), before); // no overwrite
  // compare two distinct delta refs: four GETs; same-ref delta compare two GETs
  origin.resetTrace();
  await svc.compare(g3.ref, g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
  origin.resetTrace();
  await svc.compare(g4.ref, g4.ref);
  assert.equal(origin.count('get'), 2);
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(2)) }), g3.ref);
  assert.equal(origin.count('get'), 2);
  assert.equal(origin.count('put'), 0);
});

test('changed revise accepts alternate snapshot representation as persisted winner (3 GET, 1 PUT)', async () => {
  const { origin, svc } = fresh();
  const { g1, g3 } = await installChain(origin);
  const g4 = mdRecord(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await snapshotObject(g4));
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: g3.ref, content: md(largeBody(3)) }), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`,
  ]);
  assert.equal(origin.tag(keyOf(g4.ref)), 0);
});

test('siblings: divergent children of one parent share a generation; no-op returns the parent', async () => {
  const { origin, svc } = fresh();
  const g1 = mdRecord(DOC, 1, null, 'root');
  const parent = await svc.create({ documentId: DOC, content: md('root') });
  assert.deepEqual(parent, g1.ref);
  const a = await svc.revise({ documentId: DOC, expectedParent: parent, content: md('branch A') });
  const b = await svc.revise({ documentId: DOC, expectedParent: parent, content: md('branch B') });
  assert.deepEqual(a, mdRecord(DOC, 2, g1.ref, 'branch A').ref);
  assert.deepEqual(b, mdRecord(DOC, 2, g1.ref, 'branch B').ref);
  assert.notEqual(a.revisionId, b.revisionId);
  for (const [r, body] of [[a, 'branch A'], [b, 'branch B']]) {
    const out = await svc.read(r);
    assert.equal(out.record.generation, 2);
    assert.deepEqual(out.record.parent, parent);
    assert.equal(out.record.content.body, body);
  }
  origin.resetTrace();
  assert.deepEqual(await svc.revise({ documentId: DOC, expectedParent: parent, content: md('root') }), parent);
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
  assert.equal(origin.count('put'), 0);
  const cmp = await svc.compare(a, b);
  assert.deepEqual([cmp.sameRevision, cmp.sameContent], [false, false]);
  origin.assertNoExists();
});

// ---- delta anchor rules (hand-built stored objects, exact GET traces) ----

async function anchorCase({ targetGen = 3, anchorGen = 1, claim, anchorObject, targetKind = 'md', anchorKind = 'md', targetObject, putAnchor = true }) {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const fakeParent = (gen) => ({ documentId: DOC, generation: gen - 1, revisionId: sha(`fake-parent-${gen}`) });
  const mk = (kind, gen, body, schema) =>
    kind === 'md'
      ? mdRecord(DOC, gen, gen === 1 ? null : fakeParent(gen), body)
      : jsonRecord(DOC, gen, gen === 1 ? null : fakeParent(gen), schema, JSON.stringify({ v: body }), { v: body });
  const anchor = mk(anchorKind, anchorGen, largeBody(0), SCHEMA_A);
  const target = mk(targetKind, targetGen, largeBody(1), targetKind === 'json' && anchorKind === 'json' ? SCHEMA_B : SCHEMA_A);
  const claimed = claim ? claim(anchor) : anchor.ref;
  origin.put(keyOf(target.ref), targetObject ? await targetObject(anchor, target, claimed) : await deltaObject(anchor, target, claimed));
  if (putAnchor) {
    const obj = anchorObject ? await anchorObject(anchor, claimed) : await snapshotObject(anchor);
    if (obj !== null) origin.put(keyOf(claimed), obj);
  }
  origin.resetTrace();
  return { origin, svc, anchor, target, claimed };
}

test('anchor boundary: distance 31 reads (target GET + anchor GET)', async () => {
  const { origin, svc, anchor, target } = await anchorCase({ targetGen: 32 });
  const out = await svc.read(target.ref);
  assert.deepEqual(Buffer.from(out.bytes), target.bytes);
  assert.deepEqual(origin.ops(), [`get ${keyOf(target.ref)}`, `get ${keyOf(anchor.ref)}`]);
});

test('anchor distance 32, 0 and negative refuse corrupt with no anchor GET', async () => {
  for (const [targetGen, claimGen] of [[33, 1], [5, 5], [5, 7]]) {
    const { origin, svc, target } = await anchorCase({
      targetGen,
      claim: (a) => ({ ...a.ref, generation: claimGen }),
      putAnchor: false,
    });
    await rejectsWith(svc.read(target.ref), 'corrupt');
    assert.deepEqual(origin.ops(), [`get ${keyOf(target.ref)}`]);
  }
});

test('genesis can never be a delta: corrupt after a single GET', async () => {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const anchor = mdRecord(DOC, 1, null, largeBody(0));
  const forged = mdRecord(DOC, 1, null, largeBody(1));
  origin.put(gk(), await deltaObject(anchor, forged, { documentId: DOC, generation: 1, revisionId: anchor.ref.revisionId }));
  await rejectsWith(svc.read(forged.ref), 'corrupt');
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
});

test('anchor with wrong hash or wrong generation is corrupt after exactly two GETs', async () => {
  const wrongHash = await anchorCase({
    targetGen: 3,
    claim: (a) => ({ documentId: DOC, generation: 2, revisionId: sha('claimed-but-wrong') }),
    anchorObject: async (a) => snapshotObject(a), // object at claimed key decodes to a different hash
  });
  await rejectsWith(wrongHash.svc.read(wrongHash.target.ref), 'corrupt');
  assert.equal(wrongHash.origin.count('get'), 2);
  const wrongGen = await anchorCase({
    targetGen: 3,
    claim: (a) => ({ documentId: DOC, generation: 2, revisionId: a.ref.revisionId }), // real anchor is generation 1
    anchorObject: async (a) => snapshotObject(a),
  });
  await rejectsWith(wrongGen.svc.read(wrongGen.target.ref), 'corrupt');
  assert.equal(wrongGen.origin.count('get'), 2);
});

test('anchor kind or schema mismatch is corrupt after exactly two GETs', async () => {
  const kind = await anchorCase({ anchorKind: 'json', targetKind: 'md' });
  await rejectsWith(kind.svc.read(kind.target.ref), 'corrupt');
  assert.equal(kind.origin.count('get'), 2);
  const schema = await anchorCase({ anchorKind: 'json', targetKind: 'json' }); // schema A anchor, schema B target
  await rejectsWith(schema.svc.read(schema.target.ref), 'corrupt');
  assert.equal(schema.origin.count('get'), 2);
});

test('delta-of-delta anchor refuses corrupt with no third GET', async () => {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const g1 = mdRecord(DOC, 1, null, largeBody(0));
  const g2 = mdRecord(DOC, 2, g1.ref, largeBody(1));
  const g3 = mdRecord(DOC, 3, g2.ref, largeBody(2));
  origin.put(gk(), await snapshotObject(g1)); // present, must never be fetched
  origin.put(keyOf(g2.ref), await deltaObject(g1, g2));
  origin.put(keyOf(g3.ref), await deltaObject(g2, g3));
  origin.resetTrace();
  await rejectsWith(svc.read(g3.ref), 'corrupt');
  assert.deepEqual(origin.ops(), [`get ${keyOf(g3.ref)}`, `get ${keyOf(g2.ref)}`]);
});

test('malformed, corrupt and missing delta/anchor objects: corrupt vs missing', async () => {
  const garbageAnchor = await anchorCase({ anchorObject: async () => Buffer.from('not an envelope at all') });
  await rejectsWith(garbageAnchor.svc.read(garbageAnchor.target.ref), 'corrupt');
  assert.equal(garbageAnchor.origin.count('get'), 2);

  const badAnchorPayload = await anchorCase({
    anchorObject: async (a) => {
      const ok = await snapshotObject(a);
      return Buffer.concat([ok.subarray(0, 13), Buffer.alloc(ok.length - 13, 0xff)]);
    },
  });
  await rejectsWith(badAnchorPayload.svc.read(badAnchorPayload.target.ref), 'corrupt');

  const badDeltaPayload = await anchorCase({
    targetObject: async (a, t, claimed) => {
      const ok = await deltaObject(a, t, claimed);
      return Buffer.concat([ok.subarray(0, 53), Buffer.alloc(ok.length - 53, 0xff)]);
    },
  });
  await rejectsWith(badDeltaPayload.svc.read(badDeltaPayload.target.ref), 'corrupt');
  assert.equal(badDeltaPayload.origin.count('get'), 2);

  const missingAnchor = await anchorCase({ anchorObject: async () => null });
  await rejectsWith(missingAnchor.svc.read(missingAnchor.target.ref), 'missing');
  assert.equal(missingAnchor.origin.count('get'), 2);

  const { origin, svc } = fresh();
  await rejectsWith(svc.read(mdRecord(DOC, 2, null, 'x').ref), 'missing');
  assert.equal(origin.count('get'), 1);
  origin.assertNoExists();
});

test('removing a non-anchor logical parent leaves the intact child readable; later independent snapshot stands alone', async () => {
  const { origin, svc } = fresh();
  const { g1, g2, g3 } = await installChain(origin);
  origin.remove(keyOf(g2.ref));
  origin.resetTrace();
  assert.deepEqual(Buffer.from((await svc.read(g3.ref)).bytes), g3.bytes);
  assert.deepEqual(origin.ops(), [`get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`]);
  await rejectsWith(svc.read(g2.ref), 'missing');
  const later = mdRecord(DOC, 40, { documentId: DOC, generation: 39, revisionId: sha('absent-39') }, largeBody(5));
  origin.put(keyOf(later.ref), await snapshotObject(later));
  origin.resetTrace();
  assert.deepEqual(Buffer.from((await svc.read(later.ref)).bytes), later.bytes);
  assert.deepEqual(origin.ops(), [`get ${keyOf(later.ref)}`]);
});

// ---- refusal families ----

test('cross-document compare and parent mismatch refuse before any I/O', async () => {
  const { origin, svc } = fresh();
  const a = mdRecord(DOC, 1, null, 'a').ref;
  const b = mdRecord(DOC2, 1, null, 'b').ref;
  await rejectsWith(svc.compare(a, b), 'invalid-input');
  await rejectsWith(svc.revise({ documentId: DOC2, expectedParent: a, content: md('x') }), 'parent-mismatch');
  await rejectsWith(svc.create({ documentId: 'not-a-uuid', content: md('x') }), 'invalid-input');
  await rejectsWith(svc.create({ documentId: DOC, content: md('x'), extra: 1 }), 'invalid-input');
  await rejectsWith(svc.read({ ...a, generation: 0 }), 'invalid-input');
  assert.deepEqual(origin.trace, []);
});

test('oversize input refuses too-large before I/O', async () => {
  const { origin, svc } = fresh();
  await rejectsWith(svc.create({ documentId: DOC, content: md('a'.repeat(524_289)) }), 'too-large');
  assert.deepEqual(origin.trace, []);
});

test('generation overflow: parent at MAX_SAFE_INTEGER refuses invalid-input with no PUT (stored record present)', async () => {
  const { origin, svc } = fresh();
  const parentOfMax = { documentId: DOC, generation: Number.MAX_SAFE_INTEGER - 1, revisionId: sha('max-1') };
  const atMax = mdRecord(DOC, Number.MAX_SAFE_INTEGER, parentOfMax, 'at max');
  origin.put(keyOf(atMax.ref), await snapshotObject(atMax));
  origin.resetTrace();
  await rejectsWith(svc.revise({ documentId: DOC, expectedParent: atMax.ref, content: md('beyond') }), 'invalid-input');
  assert.equal(origin.count('put'), 0);
  assert.deepEqual(origin.trace, []);
});

test('changed kind or schema is incompatible-content with the parent read and zero PUT', async () => {
  const { origin, svc } = fresh();
  const mdRef = await svc.create({ documentId: DOC, content: md('text') });
  const jsRef = await svc.create({ documentId: DOC2, content: { kind: 'json', schemaId: SCHEMA_A, data: { a: 1 } } });
  origin.resetTrace();
  await rejectsWith(
    svc.revise({ documentId: DOC, expectedParent: mdRef, content: { kind: 'json', schemaId: SCHEMA_A, data: {} } }),
    'incompatible-content',
  );
  await rejectsWith(svc.revise({ documentId: DOC2, expectedParent: jsRef, content: md('text') }), 'incompatible-content');
  await rejectsWith(
    svc.revise({ documentId: DOC2, expectedParent: jsRef, content: { kind: 'json', schemaId: SCHEMA_B, data: { a: 2 } } }),
    'incompatible-content',
  );
  assert.equal(origin.count('put'), 0);
  assert.equal(origin.count('get'), 3);
});

test('missing, corrupt or wrong-hash parent refuses with no PUT; wrong genesis hash is corrupt, never identity-conflict', async () => {
  const { origin, svc } = fresh();
  await rejectsWith(
    svc.revise({ documentId: DOC, expectedParent: mdRecord(DOC, 2, null, 'x').ref, content: md('y') }),
    'missing',
  );
  const ref = await svc.create({ documentId: DOC, content: md('root') });
  const wrong = { ...ref, revisionId: sha('wrong genesis hash') };
  origin.resetTrace();
  await rejectsWith(svc.read(wrong), 'corrupt');
  await rejectsWith(svc.revise({ documentId: DOC, expectedParent: wrong, content: md('y') }), 'corrupt');
  await rejectsWith(svc.read({ ...ref, generation: 2 }), 'missing');
  assert.equal(origin.count('put'), 0);
  const g2 = mdRecord(DOC, 2, ref, 'child');
  const other = mdRecord(DOC, 2, ref, 'other child');
  origin.put(keyOf(g2.ref), Buffer.from('garbage physical'));
  origin.resetTrace();
  await rejectsWith(svc.revise({ documentId: DOC, expectedParent: g2.ref, content: md('z') }), 'corrupt');
  assert.equal(origin.count('put'), 0);
  // valid physical whose logical bytes belong to a different record at this key
  origin.remove(keyOf(g2.ref));
  origin.put(keyOf(g2.ref), await snapshotObject(other));
  await rejectsWith(svc.read(g2.ref), 'corrupt');
});

test('stored object over the physical cap maps to corrupt; adapter ignoring maxBytes is also corrupt; unavailable maps to unavailable', async () => {
  const { origin, svc } = fresh();
  origin.put(gk(), Buffer.alloc(MAX_PHYSICAL + 1, 7));
  await rejectsWith(svc.read(mdRecord(DOC, 1, null, 'x').ref), 'corrupt');
  origin.store.lie = true;
  await rejectsWith(svc.read(mdRecord(DOC, 1, null, 'x').ref), 'corrupt');
  origin.store.lie = false;
  origin.store.fail('get', { code: 'unavailable', cause: 'SECRET-transport /var/secret/path' });
  await rejectsWith(svc.read(mdRecord(DOC, 1, null, 'x').ref), 'unavailable');
  origin.store.fail('get', { code: 'conflict' });
  await rejectsWith(svc.read(mdRecord(DOC, 1, null, 'x').ref), 'unavailable');
});

test('H01: Map disguised as an exact-field DTO and null-prototype Uint8Array refuse invalid-input with a completely empty trace', async () => {
  const { origin, svc } = fresh();
  const disguised = new Map();
  disguised.documentId = DOC;
  disguised.content = md('x');
  Object.setPrototypeOf(disguised, Object.prototype);
  await rejectsWith(svc.create(disguised), 'invalid-input');

  const parent = mdRecord(DOC, 1, null, 'root').ref;
  const bytes = new Uint8Array([1, 2, 3]);
  Object.setPrototypeOf(bytes, null);
  await rejectsWith(
    svc.revise({ documentId: DOC, expectedParent: parent, content: { kind: 'json', schemaId: SCHEMA_A, data: bytes } }),
    'invalid-input',
  );
  assert.deepEqual(origin.trace, []);
  assert.equal(origin.count('exists'), 0);
});

test('fixture sanity: exists throws, only get/put ever used by the service', async () => {
  const { origin, svc } = fresh();
  await assert.rejects(origin.store.exists('k'));
  assert.equal(origin.count('exists'), 1);
  origin.resetTrace();
  const ref = await svc.create({ documentId: DOC3, content: md('x') });
  await svc.revise({ documentId: DOC3, expectedParent: ref, content: md('y') });
  origin.assertNoExists();
  assert.ok(origin.trace.every((t) => t.op === 'put' ? t.contentType === 'application/octet-stream' : t.maxBytes === MAX_PHYSICAL));
});
