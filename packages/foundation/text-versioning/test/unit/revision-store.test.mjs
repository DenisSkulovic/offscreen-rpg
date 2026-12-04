// DOC-D01-01 T04 (storage and identity): normal path, bounded origin, delta anchors, refusal families.
// Invented data; expected refs are SHA-256 over hand-authored header strings + UTF-8 text, never derived from the service.
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import test from 'node:test';
import { TextVersioning } from '../../dist/index.js';
import { encodeDeltaEnvelope } from '../../dist/encoding/physical.js';
import {
  DOC, DOC2, DOC3, DOC_V5, MAX_PHYSICAL,
  createMemoryOrigin, deltaObject, installChain, keyOf, largeBody, record, rejectsWith, sha,
  snapshotBaseline, snapshotObject,
} from '../fixtures/memory-origin.mjs';

const fresh = () => {
  const origin = createMemoryOrigin();
  return { origin, svc: new TextVersioning(origin.store) };
};
const gk = (id = DOC) => `text-versioning/v2/${id}/genesis.bin`;

/** Earlier objects must survive byte for byte (immutability). */
function assertPrefix(before, after) {
  for (const [k, v] of before) assert.equal(after.get(k), v, `object ${k} changed`);
}

test('create: exactly one PUT then one GET, fixed key/type, independent ref, snapshot tag, exact stored bytes', async () => {
  const { origin, svc } = fresh();
  const hand = `["offscreen.text-revision.v2","${DOC}",1,null]\nAlpha lore.`;
  const expected = { format: 'text-v2', textId: DOC, generation: 1, revisionId: sha(Buffer.from(hand, 'utf8')) };
  const ref = await svc.create(DOC, 'Alpha lore.');
  assert.deepEqual(ref, expected);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].contentType, 'application/octet-stream');
  assert.equal(origin.trace[1].maxBytes, MAX_PHYSICAL);
  assert.equal(origin.tag(gk()), 0);
  assert.deepEqual(inflateSync(origin.raw(gk()).subarray(13)), Buffer.from(hand, 'utf8'));
  origin.assertTwoOpsOnly();
});

test('create repeat converges; other genesis for the same text ID is identity-conflict with original untouched', async () => {
  const { origin, svc } = fresh();
  const ref = await svc.create(DOC, 'Alpha lore.');
  const before = origin.snapshot();
  origin.resetTrace();
  assert.deepEqual(await svc.create(DOC, 'Alpha lore.'), ref);
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.equal(origin.trace[0].result, 'already-exists');
  assert.deepEqual(origin.snapshot(), before);
  origin.resetTrace();
  await rejectsWith(svc.create(DOC, 'Different genesis.'), 'identity-conflict');
  assert.deepEqual(origin.ops(), [`put ${gk()}`, `get ${gk()}`]);
  assert.deepEqual(origin.snapshot(), before);
  origin.assertTwoOpsOnly();
});

test('read: snapshot is one GET and returns only {ref, parent, text}, no anchor, key or physical detail', async () => {
  const { origin, svc } = fresh();
  const ref = await svc.create(DOC, 'Alpha lore.');
  origin.resetTrace();
  const out = await new TextVersioning(origin.store).read(ref);
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
  assert.deepEqual(Object.keys(out), ['ref', 'parent', 'text']);
  assert.deepEqual(out, { ref, parent: null, text: 'Alpha lore.' });
  const text = JSON.stringify(out);
  assert.ok(!text.includes('text-versioning/') && !text.includes('anchor') && !text.includes('.bin'));
  const child = await svc.revise(ref, 'Beta lore.');
  const read = await svc.read(child);
  assert.deepEqual(read.parent, ref);
  assert.deepEqual(read.ref, child);
});

test('large incremental history: delta tags persisted, exact GET/PUT maxima, immutable priors, fresh-instance reads', async () => {
  const { origin, svc } = fresh();
  const recs = [record(DOC, 1, null, largeBody(0))];
  for (let v = 1; v <= 3; v += 1) recs.push(record(DOC, v + 1, recs[v - 1].ref, largeBody(v)));
  const [g1, g2, g3, g4] = recs;

  assert.deepEqual(await svc.create(DOC, largeBody(0)), g1.ref);
  assert.deepEqual(origin.ops(), [`put ${keyOf(g1.ref)}`, `get ${keyOf(g1.ref)}`]);
  assert.equal(origin.tag(keyOf(g1.ref)), 0);
  let before = origin.snapshot();

  // gen 2: parent is a snapshot. 1 parent GET, 1 PUT, readback child + its anchor.
  origin.resetTrace();
  assert.deepEqual(await svc.revise(g1.ref, largeBody(1)), g2.ref);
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
    assert.deepEqual(await svc.revise(parent.ref, child.text), child.ref);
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
  assert.deepEqual(await svc.revise(g4.ref, largeBody(3)), g4.ref);
  assert.deepEqual(origin.ops(), [`get ${keyOf(g4.ref)}`, `get ${keyOf(g1.ref)}`]);
  assert.equal(origin.count('put'), 0);

  // Fresh instance: every revision reads exactly, with at most two GETs.
  const other = new TextVersioning(origin.store);
  for (const r of recs) {
    origin.resetTrace();
    const out = await other.read(r.ref);
    assert.equal(out.text, r.text);
    assert.deepEqual(out.parent, r.parent);
    assert.equal(origin.count('get'), r.ref.generation === 1 ? 1 : 2);
  }
  origin.assertTwoOpsOnly();
});

test('no-op revise on a snapshot parent is one GET and zero PUT and returns a fresh copy of the verified parent', async () => {
  const { origin, svc } = fresh();
  const parent = await svc.create(DOC, 'root');
  origin.resetTrace();
  const same = await svc.revise(parent, 'root');
  assert.deepEqual(same, parent);
  assert.notEqual(same, parent, 'a copy, not the caller object');
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
  assert.equal(origin.count('put'), 0);
});

test('hand chain: changed revise on delta parent with a distinct alternate delta winner = 4 GET / 1 PUT, accepted', async () => {
  const { origin, svc } = fresh();
  const { g1, g2, g3 } = await installChain(origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  const winner = await deltaObject(g2, g4); // independent valid delta anchored to the OTHER snapshot (gen 2)
  origin.put(keyOf(g4.ref), winner);
  const before = origin.snapshot();
  origin.resetTrace();
  assert.deepEqual(await svc.revise(g3.ref, largeBody(3)), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`,
  ]);
  assert.equal(origin.count('get'), 4);
  assert.equal(origin.count('put'), 1);
  assert.equal(origin.trace[2].result, 'already-exists');
  assert.notEqual(origin.trace[2].sha, sha(winner), 'proposed bytes differ from winner bytes');
  assert.equal(origin.tag(keyOf(g4.ref)), 1);
  assert.deepEqual(origin.snapshot(), before); // no overwrite
  origin.resetTrace();
  assert.equal((await svc.read(g4.ref)).text, largeBody(3));
  assert.deepEqual(origin.ops(), [`get ${keyOf(g4.ref)}`, `get ${keyOf(g2.ref)}`]);
  origin.resetTrace();
  assert.deepEqual(await svc.revise(g3.ref, largeBody(2)), g3.ref);
  assert.equal(origin.count('get'), 2);
  assert.equal(origin.count('put'), 0);
});

test('changed revise accepts an alternate snapshot representation as persisted winner (3 GET, 1 PUT)', async () => {
  const { origin, svc } = fresh();
  const { g1, g3 } = await installChain(origin);
  const g4 = record(DOC, 4, g3.ref, largeBody(3));
  origin.put(keyOf(g4.ref), await snapshotObject(g4));
  origin.resetTrace();
  assert.deepEqual(await svc.revise(g3.ref, largeBody(3)), g4.ref);
  assert.deepEqual(origin.ops(), [
    `get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`, `put ${keyOf(g4.ref)}`, `get ${keyOf(g4.ref)}`,
  ]);
  assert.equal(origin.tag(keyOf(g4.ref)), 0);
});

test('identity: same parent + same text converges to one ref; siblings and reversion are distinct', async () => {
  const { origin, svc } = fresh();
  const g1 = record(DOC, 1, null, 'root');
  const parent = await svc.create(DOC, 'root');
  assert.deepEqual(parent, g1.ref);

  const a = await svc.revise(parent, 'branch A');
  const a2 = await svc.revise(parent, 'branch A');
  assert.deepEqual(a2, a, 'identical parent+text converges');
  assert.equal(origin.map.size, 2, 'the converged revise wrote no new object');
  const b = await svc.revise(parent, 'branch B');
  assert.deepEqual(a, record(DOC, 2, g1.ref, 'branch A').ref);
  assert.deepEqual(b, record(DOC, 2, g1.ref, 'branch B').ref);
  assert.notEqual(a.revisionId, b.revisionId);
  assert.equal(a.generation, b.generation);
  for (const [r, text] of [[a, 'branch A'], [b, 'branch B']]) {
    const out = await svc.read(r);
    assert.equal(out.ref.generation, 2);
    assert.deepEqual(out.parent, parent);
    assert.equal(out.text, text);
  }

  // Reversion: A -> B -> A is a new generation-3 revision with a different parent, never the old ref.
  const back = await svc.revise(b, 'branch A');
  assert.equal(back.generation, 3);
  assert.notEqual(back.revisionId, a.revisionId);
  assert.deepEqual(back, record(DOC, 3, b, 'branch A').ref);
  assert.equal((await svc.read(back)).text, 'branch A');
  const toRoot = await svc.revise(back, 'root');
  assert.equal(toRoot.generation, 4);
  assert.notEqual(toRoot.revisionId, g1.ref.revisionId);

  // Same text under another text ID is a distinct revision.
  const other = await svc.create(DOC2, 'root');
  assert.notEqual(other.revisionId, parent.revisionId);
  origin.assertTwoOpsOnly();
});

test('v2 namespace only: every key is under text-versioning/v2/<id>/, v1 objects are neither read nor touched', async () => {
  const { origin, svc } = fresh();
  const legacy = `document-versioning/v1/${DOC}/genesis.bin`;
  origin.put(legacy, Buffer.from('legacy v1 object, must never be read'));
  const before = origin.raw(legacy);
  const ref = await svc.create(DOC, 'v2 text');
  const child = await svc.revise(ref, 'v2 text, changed');
  await svc.read(child);
  assert.ok(origin.trace.every((t) => t.key.startsWith(`text-versioning/v2/${DOC}/`)), origin.ops().join('\n'));
  assert.ok(origin.trace.every((t) => !t.key.includes('document-versioning')));
  assert.deepEqual(origin.raw(legacy), before);
  assert.equal(keyOf(child), `text-versioning/v2/${DOC}/revisions/${child.revisionId}.bin`);
  assert.deepEqual([...origin.map.keys()].sort(), [legacy, keyOf(ref), keyOf(child)].sort());
  // A v1 genesis alone never satisfies a v2 read.
  await rejectsWith(svc.read(record(DOC2, 1, null, 'z').ref), 'missing');
  const v5 = await svc.create(DOC_V5, 'v5 shaped id');
  assert.equal(keyOf(v5), `text-versioning/v2/${DOC_V5}/genesis.bin`);
});

// ---- delta anchor rules (hand-built stored objects, exact GET traces) ----

async function anchorCase({ targetGen = 3, anchorGen = 1, claim, anchorObject, targetObject, putAnchor = true }) {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const fakeParent = (gen) => ({ format: 'text-v2', textId: DOC, generation: gen - 1, revisionId: sha(`fake-parent-${gen}`) });
  const mk = (gen, text) => record(DOC, gen, gen === 1 ? null : fakeParent(gen), text);
  const anchor = mk(anchorGen, largeBody(0));
  const target = mk(targetGen, largeBody(1));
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
  assert.equal(out.text, target.text);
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

test('distance 0/negative/32 parent refuses a changed revise with corrupt and no PUT', async () => {
  for (const [targetGen, claimGen] of [[33, 1], [5, 5], [5, 7]]) {
    const { origin, svc, target } = await anchorCase({
      targetGen,
      claim: (a) => ({ ...a.ref, generation: claimGen }),
      putAnchor: false,
    });
    await rejectsWith(svc.revise(target.ref, 'changed text'), 'corrupt');
    assert.equal(origin.count('put'), 0);
    assert.deepEqual(origin.ops(), [`get ${keyOf(target.ref)}`]);
  }
});

test('genesis can never be a delta: corrupt after a single GET', async () => {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const anchor = record(DOC, 1, null, largeBody(0));
  const forged = record(DOC, 1, null, largeBody(1));
  origin.put(gk(), await deltaObject(anchor, forged, { format: 'text-v2', textId: DOC, generation: 1, revisionId: anchor.ref.revisionId }));
  await rejectsWith(svc.read(forged.ref), 'corrupt');
  assert.deepEqual(origin.ops(), [`get ${gk()}`]);
});

test('anchor with wrong hash or wrong generation is corrupt after exactly two GETs', async () => {
  const wrongHash = await anchorCase({
    targetGen: 3,
    claim: (a) => ({ format: 'text-v2', textId: DOC, generation: 2, revisionId: sha('claimed-but-wrong') }),
    anchorObject: async (a) => snapshotObject(a), // object at claimed key decodes to a different hash
  });
  await rejectsWith(wrongHash.svc.read(wrongHash.target.ref), 'corrupt');
  assert.equal(wrongHash.origin.count('get'), 2);
  const wrongGen = await anchorCase({
    targetGen: 3,
    claim: (a) => ({ format: 'text-v2', textId: DOC, generation: 2, revisionId: a.ref.revisionId }), // real anchor is generation 1
    anchorObject: async (a) => snapshotObject(a),
  });
  await rejectsWith(wrongGen.svc.read(wrongGen.target.ref), 'corrupt');
  assert.equal(wrongGen.origin.count('get'), 2);
  // The same defects on a parent of a changed revise: corrupt, never a PUT.
  const viaRevise = await anchorCase({
    targetGen: 3,
    claim: (a) => ({ format: 'text-v2', textId: DOC, generation: 2, revisionId: sha('claimed-but-wrong') }),
    anchorObject: async (a) => snapshotObject(a),
  });
  await rejectsWith(viaRevise.svc.revise(viaRevise.target.ref, 'something else'), 'corrupt');
  assert.equal(viaRevise.origin.count('put'), 0);
});

test('delta with the right length but wrong bytes, or a wrong declared target length, is corrupt', async () => {
  const sameLenWrong = await anchorCase({
    targetObject: async (a, t, claimed) => {
      const wrong = Buffer.from(t.bytes);
      wrong[wrong.length - 1] ^= 0x01;
      const head = Buffer.alloc(5);
      head[0] = 1;
      head.writeUInt32BE(wrong.length, 1);
      return encodeDeltaEnvelope(wrong.length, claimed, Buffer.concat([head, wrong]));
    },
  });
  await rejectsWith(sameLenWrong.svc.read(sameLenWrong.target.ref), 'corrupt');
  await rejectsWith(sameLenWrong.svc.revise(sameLenWrong.target.ref, 'changed'), 'corrupt');
  assert.equal(sameLenWrong.origin.count('put'), 0);

  const wrongLength = await anchorCase({
    targetObject: async (a, t, claimed) => {
      const head = Buffer.alloc(5);
      head[0] = 1;
      head.writeUInt32BE(t.bytes.length, 1);
      return encodeDeltaEnvelope(t.bytes.length + 1, claimed, Buffer.concat([head, t.bytes]));
    },
  });
  await rejectsWith(wrongLength.svc.read(wrongLength.target.ref), 'corrupt');
});

test('delta-of-delta anchor refuses corrupt with no third GET', async () => {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const g1 = record(DOC, 1, null, largeBody(0));
  const g2 = record(DOC, 2, g1.ref, largeBody(1));
  const g3 = record(DOC, 3, g2.ref, largeBody(2));
  origin.put(gk(), await snapshotObject(g1)); // present, must never be fetched
  origin.put(keyOf(g2.ref), await deltaObject(g1, g2));
  origin.put(keyOf(g3.ref), await deltaObject(g2, g3));
  origin.resetTrace();
  await rejectsWith(svc.read(g3.ref), 'corrupt');
  assert.deepEqual(origin.ops(), [`get ${keyOf(g3.ref)}`, `get ${keyOf(g2.ref)}`]);
  origin.resetTrace();
  await rejectsWith(svc.revise(g3.ref, 'next'), 'corrupt');
  assert.equal(origin.count('put'), 0);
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
  await rejectsWith(missingAnchor.svc.revise(missingAnchor.target.ref, 'x'), 'missing');
  assert.equal(missingAnchor.origin.count('put'), 0);

  const { origin, svc } = fresh();
  await rejectsWith(svc.read(record(DOC, 2, record(DOC, 1, null, 'p').ref, 'x').ref), 'missing');
  assert.equal(origin.count('get'), 1);
  origin.assertTwoOpsOnly();
});

test('removing a non-anchor logical parent leaves the intact child readable; later independent snapshot stands alone', async () => {
  const { origin, svc } = fresh();
  const { g1, g2, g3 } = await installChain(origin);
  origin.remove(keyOf(g2.ref));
  origin.resetTrace();
  assert.equal((await svc.read(g3.ref)).text, g3.text);
  assert.deepEqual(origin.ops(), [`get ${keyOf(g3.ref)}`, `get ${keyOf(g1.ref)}`]);
  await rejectsWith(svc.read(g2.ref), 'missing');
  const later = record(DOC, 40, { format: 'text-v2', textId: DOC, generation: 39, revisionId: sha('absent-39') }, largeBody(5));
  origin.put(keyOf(later.ref), await snapshotObject(later));
  origin.resetTrace();
  assert.equal((await svc.read(later.ref)).text, later.text);
  assert.deepEqual(origin.ops(), [`get ${keyOf(later.ref)}`]);
});

// ---- refusal families ----

test('invalid input refuses before any I/O', async () => {
  const { origin, svc } = fresh();
  const a = record(DOC, 1, null, 'a').ref;
  await rejectsWith(svc.create('not-a-uuid', 'x'), 'invalid-input');
  await rejectsWith(svc.create(DOC, 7), 'invalid-input');
  await rejectsWith(svc.read({ ...a, generation: 0 }), 'invalid-input');
  await rejectsWith(svc.read({ ...a, format: 'text-v1' }), 'invalid-input');
  await rejectsWith(svc.revise({ ...a, extra: 1 }, 'x'), 'invalid-input');
  await rejectsWith(svc.revise(a, null), 'invalid-input');
  await rejectsWith(svc.revise(a, 'lone \ud800'), 'invalid-input');
  assert.deepEqual(origin.trace, []);
});

test('oversize input refuses too-large before I/O', async () => {
  const { origin, svc } = fresh();
  await rejectsWith(svc.create(DOC, 'a'.repeat(524_289)), 'too-large');
  await rejectsWith(svc.revise(record(DOC, 1, null, 'a').ref, 'a'.repeat(524_289)), 'too-large');
  assert.deepEqual(origin.trace, []);
});

test('missing, corrupt or wrong-hash parent refuses with no PUT; wrong genesis hash is corrupt, never identity-conflict', async () => {
  const { origin, svc } = fresh();
  const root = record(DOC, 1, null, 'root');
  await rejectsWith(svc.revise(record(DOC, 2, root.ref, 'x').ref, 'y'), 'missing');
  await rejectsWith(svc.revise(root.ref, 'y'), 'missing');
  const ref = await svc.create(DOC, 'root');
  const wrong = { ...ref, revisionId: sha('wrong genesis hash') };
  origin.resetTrace();
  await rejectsWith(svc.read(wrong), 'corrupt');
  await rejectsWith(svc.revise(wrong, 'y'), 'corrupt');
  await rejectsWith(svc.read({ ...ref, generation: 2 }), 'missing');
  assert.equal(origin.count('put'), 0);
  const g2 = record(DOC, 2, ref, 'child');
  const other = record(DOC, 2, ref, 'other child');
  origin.put(keyOf(g2.ref), Buffer.from('garbage physical'));
  origin.resetTrace();
  await rejectsWith(svc.revise(g2.ref, 'z'), 'corrupt');
  assert.equal(origin.count('put'), 0);
  // valid physical whose logical bytes belong to a different record at this key
  origin.remove(keyOf(g2.ref));
  origin.put(keyOf(g2.ref), await snapshotObject(other));
  await rejectsWith(svc.read(g2.ref), 'corrupt');
  await rejectsWith(svc.revise(g2.ref, 'z'), 'corrupt');
  assert.equal(origin.count('put'), 0);
  // a no-op revise is only for a VERIFIED parent: wrong bytes at the key never short-circuit
  await rejectsWith(svc.revise(g2.ref, 'child'), 'corrupt');
});

test('stored object over the physical cap is corrupt; adapter ignoring maxBytes is refused before any copy; transport faults are unavailable', async () => {
  const { origin, svc } = fresh();
  const target = record(DOC, 1, null, 'x').ref;
  origin.put(gk(), Buffer.alloc(MAX_PHYSICAL + 1, 7));
  await rejectsWith(svc.read(target), 'corrupt'); // honest adapter: ObjectStorageError too-large -> corrupt
  origin.store.lie = true;
  const copied = [];
  const realFrom = Buffer.from;
  Buffer.from = function patched(value, ...rest) {
    if (value instanceof Uint8Array && value.byteLength > MAX_PHYSICAL) copied.push(value.byteLength);
    return realFrom.call(Buffer, value, ...rest);
  };
  try {
    await rejectsWith(svc.read(target), 'corrupt');
    await rejectsWith(svc.revise(target, 'y'), 'corrupt');
  } finally {
    Buffer.from = realFrom;
  }
  assert.deepEqual(copied, [], 'the oversized response was never copied');
  origin.store.lie = false;
  origin.store.fail('get', { code: 'unavailable', cause: 'SECRET-transport /var/secret/path' });
  await rejectsWith(svc.read(target), 'unavailable');
  origin.store.fail('get', { code: 'raw', cause: 'SECRET raw' });
  await rejectsWith(svc.read(target), 'unavailable');
  origin.store.fail('get', { code: 'invalid-key' });
  await rejectsWith(svc.read(target), 'corrupt');
  origin.store.fail('get', { code: 'missing' });
  await rejectsWith(svc.read(target), 'missing');
});

test('adapter returning a non-byte value is refused corrupt', async () => {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning({
    putIfAbsent: origin.putIfAbsent,
    get: async () => 'not bytes',
  });
  await rejectsWith(svc.read(record(DOC, 1, null, 'x').ref), 'corrupt');
});

test('put-side adapter defects: invalid-key/too-large are internal; any other outcome is unavailable', async () => {
  for (const [code, expected] of [['invalid-key', 'internal'], ['too-large', 'internal'], ['unavailable', 'unavailable'], ['raw', 'unavailable']]) {
    const { origin, svc } = fresh();
    origin.store.fail('put', { key: gk(), mode: 'before', code, cause: 'SECRET' });
    await rejectsWith(svc.create(DOC, 'x'), expected);
    assert.equal(origin.map.size, 0);
  }
  const origin = createMemoryOrigin();
  const odd = new TextVersioning({ putIfAbsent: async () => 'maybe', get: origin.get });
  await rejectsWith(odd.create(DOC, 'x'), 'unavailable');
});

test('fixture sanity: only putIfAbsent and get are ever used; types and bounds are fixed', async () => {
  const { origin, svc } = fresh();
  assert.equal(origin.store.exists, undefined);
  const ref = await svc.create(DOC3, 'x');
  await svc.revise(ref, 'y');
  origin.assertTwoOpsOnly();
  assert.ok(origin.trace.every((t) => (t.op === 'put' ? t.contentType === 'application/octet-stream' : t.maxBytes === MAX_PHYSICAL)));
});
