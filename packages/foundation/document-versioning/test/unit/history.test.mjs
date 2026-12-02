// DV-E1-04 T01: long histories, real encoded economy, resources, maximum record, concurrency, lost/corrupt anchor.
// Expected refs and bytes are hand-built canonical strings hashed with node:crypto; encodeRecord is never used for expectation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { DocumentVersioning } from '../../dist/index.js';
import {
  DOC, DOC2, DOC3, DOC4, DOC5, FORMAT, SCHEMA_A, createMemoryOrigin, jsonRecord, keyOf, largeBody, mdRecord,
  rejectsWith, settle, snapshotBaseline,
} from '../fixtures/memory-origin.mjs';
import { HISTORY_PLAN, contentText, createHistorySource } from '../fixtures/history.mjs';

const TIMEOUT = { timeout: 20 * 60_000 };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const HIST_DOCS = {
  small: '4c1d7a52-93b8-4e6f-a1d0-5b7e2c9f3a01',
  append: '5d2e8b63-a4c9-4f70-b2e1-6c8f3d0a4b12',
  scattered: '6e3f9c74-b5da-4081-83f2-7d9a4e1b5c23',
  json: '7f4a0d85-c6eb-4192-94a3-8eab5f2c6d34',
  rewrite: '805b1e96-d7fc-42a3-a5b4-9fbc603d7e45',
};
const refJson = (p) => (p ? `{"documentId":"${p.documentId}","generation":${p.generation},"revisionId":"${p.revisionId}"}` : 'null');
/** Hand-built canonical record bytes; ordinal key order content,documentId,format,generation,parent. */
function expectedRecord(doc, generation, parent, content) {
  const text = `{"content":${contentText(content)},"documentId":"${doc}","format":"${FORMAT}","generation":${generation},"parent":${refJson(parent)}}`;
  const bytes = Buffer.from(text, 'utf8');
  return { bytes, ref: { documentId: doc, revisionId: sha(bytes), generation } };
}
const mb = (n) => Math.round((n / 1048576) * 100) / 100;
const summaries = [];
const source = createHistorySource(123456789);
const stat = (arr) => ({ count: arr.length, max: arr.length ? Math.max(...arr) : 0, sum: arr.reduce((a, b) => a + b, 0) });

async function runHistory(kind, n, t) {
  const doc = HIST_DOCS[kind];
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const cpu0 = process.cpuUsage();
  const wall0 = process.hrtime.bigint();
  let svcNs = 0n;
  const refs = [];
  const zipped = []; // compressed copy of each expected logical record, for later sample reconstruction
  let baseline = 0;
  let logicalTotal = 0;
  let parent = null;
  let gen = 0;
  for (const content of source.history(kind, n)) {
    gen += 1;
    const exp = expectedRecord(doc, gen, parent, content);
    const z = deflateSync(exp.bytes, { level: 6 });
    zipped.push(z);
    baseline += 13 + z.length;
    logicalTotal += exp.bytes.length;
    const s0 = process.hrtime.bigint();
    const ref = gen === 1 ? await svc.create({ documentId: doc, content }) : await svc.revise({ documentId: doc, expectedParent: parent, content });
    svcNs += process.hrtime.bigint() - s0;
    assert.deepEqual(ref, exp.ref, `${kind} generation ${gen} ref`);
    refs.push(exp.ref);
    parent = exp.ref;
  }
  assert.equal(gen, n);
  const writeCpu = process.cpuUsage(cpu0);
  // ---- write-stage trace accounting
  const puts = origin.trace.filter((e) => e.op === 'put');
  const gets = origin.trace.filter((e) => e.op === 'get');
  origin.assertNoExists();
  assert.equal(puts.length, n, 'one PUT per changed revision');
  assert.ok(puts.every((p) => p.result === 'written'));
  assert.equal(origin.map.size, n);
  const getsPerRevise = gets.length / (n - 1 + 1);
  // ---- persisted objects
  let actual = 0;
  let snapshots = 0;
  let deltas = 0;
  const snapshotGens = [];
  const anchorGenOf = new Map();
  let maxDistance = 0;
  for (const ref of refs) {
    const key = keyOf(ref);
    const stored = origin.raw(key);
    actual += stored.length;
    const tag = origin.tag(key);
    if (tag === 0) {
      snapshots += 1;
      snapshotGens.push(ref.generation);
    } else {
      assert.equal(tag, 1);
      deltas += 1;
      const a = origin.anchorOf(key);
      const dist = ref.generation - a.generation;
      assert.ok(dist >= 1 && dist <= 31, `${kind} gen ${ref.generation} anchor distance ${dist}`);
      maxDistance = Math.max(maxDistance, dist);
      const anchorRef = refs[a.generation - 1];
      assert.equal(anchorRef.revisionId, a.revisionId, 'anchor identity');
      assert.equal(origin.tag(keyOf(anchorRef)), 0, 'anchor must be a snapshot (no growing chain)');
      anchorGenOf.set(ref.generation, a.generation);
    }
  }
  assert.equal(snapshots + deltas, n);
  assert.equal(snapshotGens[0], 1);
  const ratio = actual / baseline;
  // ---- cold reads, new instance, fresh trace window per read
  const sample = new Set([1, n]);
  for (let g = 100; g <= n; g += 100) sample.add(g);
  for (const s of snapshotGens) for (const g of [s + 31, s + 32]) if (g <= n) sample.add(g);
  const cold = new DocumentVersioning(origin.store);
  const readGets = [];
  const readCpu0 = process.cpuUsage();
  const readT0 = process.hrtime.bigint();
  for (const g of [...sample].sort((a, b) => a - b)) {
    const expectedBytes = inflateSync(zipped[g - 1]);
    origin.resetTrace();
    const out = await cold.read(refs[g - 1]);
    const g2 = origin.trace.filter((e) => e.op === 'get');
    assert.equal(origin.trace.length, g2.length, 'only GETs on read');
    assert.ok(g2.length >= 1 && g2.length <= 2, `${kind} gen ${g} used ${g2.length} GETs`);
    if (g2.length === 2) assert.equal(g2[1].key, keyOf(refs[anchorGenOf.get(g) - 1]), 'second GET is the snapshot anchor');
    assert.equal(g2[0].key, keyOf(refs[g - 1]));
    readGets.push(g2.length);
    assert.deepEqual(Buffer.from(out.bytes), expectedBytes, `${kind} gen ${g} bytes`);
    assert.equal(sha(out.bytes), refs[g - 1].revisionId);
    assert.equal(out.record.generation, g);
    assert.equal(out.record.documentId, doc);
    assert.deepEqual(out.record.parent, g === 1 ? null : refs[g - 2]);
    assert.equal(out.record.content.kind, kind === 'json' ? 'json' : 'markdown');
  }
  const readCpu = process.cpuUsage(readCpu0);
  const summary = {
    kind, versions: n, logicalBytes: logicalTotal, actualPhysicalBytes: actual, snapshotBaselineBytes: baseline,
    ratio: Number(ratio.toFixed(4)), snapshots, deltas, anchors: snapshots, maxAnchorDistance: maxDistance,
    writePuts: puts.length, writeGets: gets.length, getsPerOperationAvg: Number(getsPerRevise.toFixed(3)),
    putBytes: stat(puts.map((p) => p.length)), coldSamples: sample.size, coldMaxGets: Math.max(...readGets),
    cold2GetReads: readGets.filter((x) => x === 2).length,
    elapsedMsWrite: Math.round(Number(process.hrtime.bigint() - wall0 - (process.hrtime.bigint() - readT0)) / 1e6),
    serviceMs: Math.round(Number(svcNs) / 1e6), readMs: Math.round(Number(process.hrtime.bigint() - readT0) / 1e6),
    cpuMsWrite: Math.round((writeCpu.user + writeCpu.system) / 1000), cpuMsRead: Math.round((readCpu.user + readCpu.system) / 1000),
    maxRssMiB: mb(process.resourceUsage().maxRSS * 1024),
  };
  summaries.push(summary);
  t.diagnostic(JSON.stringify(summary));
  console.log(`DV-E1-04 ECONOMY ${JSON.stringify(summary)}`);
  return { ratio, summary };
}

const gated = { small: true, append: true };
for (const [kind, n] of HISTORY_PLAN) {
  test(`history ${kind} (${n}): exact refs, real economy, cold reads <=2 GETs, bounded anchors`, TIMEOUT, async (t) => {
    const { ratio } = await runHistory(kind, n, t);
    if (gated[kind]) assert.ok(ratio <= 0.65, `${kind} actual/baseline ratio ${ratio} exceeds 0.65`);
  });
}

// ---------------------------------------------------------------- maximum valid record and admission
const hexOf = (tag, n) => {
  let s = '';
  for (let i = 0; s.length < n; i += 1) s += sha(`dv-e1-04:${tag}:${i}`);
  return s.slice(0, n);
};
const MAX_LOGICAL = 1_048_576;
const MAX_MD = 524_288;
const jsonMaxFor = (doc, size) => {
  const overhead = jsonRecord(doc, 1, null, SCHEMA_A, '""', '').bytes.length;
  const s = hexOf(`json:${size}`, size - overhead);
  return jsonRecord(doc, 1, null, SCHEMA_A, `"${s}"`, s);
};
const jsonInput = (doc, s) => ({ documentId: doc, content: { kind: 'json', schemaId: SCHEMA_A, data: s } });

test('max valid record: Markdown cap and 1 MiB JSON create and cold read; +1 byte refused before any PUT', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const body = hexOf('md', MAX_MD);
  assert.equal(Buffer.byteLength(body, 'utf8'), MAX_MD);
  const md = mdRecord(DOC, 1, null, body);
  assert.deepEqual(await svc.create({ documentId: DOC, content: { kind: 'markdown', body } }), md.ref);
  const jr = jsonMaxFor(DOC2, MAX_LOGICAL);
  assert.equal(jr.bytes.length, MAX_LOGICAL);
  assert.deepEqual(await svc.create(jsonInput(DOC2, jr.content.data)), jr.ref);
  const cold = new DocumentVersioning(origin.store);
  origin.resetTrace();
  const a = await cold.read(md.ref);
  const b = await cold.read(jr.ref);
  assert.deepEqual(Buffer.from(a.bytes), md.bytes);
  assert.deepEqual(Buffer.from(b.bytes), jr.bytes);
  assert.equal(origin.count('get'), 2);
  origin.assertNoExists();
  assert.ok(origin.raw(keyOf(jr.ref)).length <= 1_114_112);
  // one byte over: Markdown cap and JSON logical cap
  origin.resetTrace();
  await rejectsWith(cold.create({ documentId: DOC3, content: { kind: 'markdown', body: body + 'a' } }), 'too-large');
  const over = jsonMaxFor(DOC4, MAX_LOGICAL + 1);
  assert.equal(over.bytes.length, MAX_LOGICAL + 1);
  await rejectsWith(cold.create(jsonInput(DOC4, over.content.data)), 'too-large');
  assert.equal(origin.trace.length, 0, 'refusal must happen before any I/O');
  assert.equal(origin.map.size, 2);
});

test('max valid record: four concurrent maximum operations admitted, fifth busy before I/O, permits released after success and error', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const view = origin.view('A');
  const svc = new DocumentVersioning(view);
  const docs = [DOC, DOC2, DOC3, DOC4];
  const recs = docs.map((d) => jsonMaxFor(d, MAX_LOGICAL));
  const fifth = jsonMaxFor(DOC5, MAX_LOGICAL);
  // held PUTs
  let g = view.hold('put');
  let calls = docs.map((d, i) => svc.create(jsonInput(d, recs[i].content.data)));
  await g.arrived(4);
  assert.equal(origin.count('put'), 4);
  await rejectsWith(svc.create(jsonInput(DOC5, fifth.content.data)), 'busy');
  assert.equal(origin.count('put'), 4);
  assert.equal(origin.count('get'), 0);
  g.releaseAll();
  const refs = await Promise.all(calls);
  refs.forEach((r, i) => assert.deepEqual(r, recs[i].ref));
  await settle();
  // held GETs on four max-size reads
  origin.resetTrace();
  g = view.hold('get');
  calls = refs.map((r) => svc.read(r));
  await g.arrived(4);
  await rejectsWith(svc.read(refs[0]), 'busy');
  assert.equal(origin.count('get'), 4);
  g.releaseAll();
  const outs = await Promise.all(calls);
  outs.forEach((o, i) => assert.deepEqual(Buffer.from(o.bytes), recs[i].bytes));
  await settle();
  // error round: four max-size creates whose PUTs fail before write
  origin.resetTrace();
  const g2 = view.hold('put');
  const errDocs = [DOC5, '11111111-2222-4333-8444-555555555555', '22222222-3333-4444-8555-666666666666', '33333333-4444-4555-8666-777777777777'];
  for (const d of errDocs) view.fail('put', { key: `document-versioning/v1/${d}/genesis.bin`, mode: 'before', code: 'unavailable' });
  calls = errDocs.map((d) => svc.create(jsonInput(d, fifth.content.data)));
  await g2.arrived(4);
  await rejectsWith(svc.create(jsonInput(DOC, recs[0].content.data)), 'busy');
  g2.releaseAll();
  const settled = await Promise.allSettled(calls);
  assert.ok(settled.every((r) => r.status === 'rejected' && r.reason.code === 'unavailable'));
  for (const d of errDocs) assert.equal(origin.map.has(`document-versioning/v1/${d}/genesis.bin`), false);
  // permits released after errors (and after pre-I/O too-large refusals): four more max reads admitted
  for (let i = 0; i < 6; i += 1) await rejectsWith(svc.create(jsonInput(DOC5, jsonMaxFor(DOC5, MAX_LOGICAL + 1).content.data)), 'too-large');
  const again = await Promise.all(refs.map((r) => svc.read(r)));
  assert.equal(again.length, 4);
  origin.assertNoExists();
});

test('max valid record: event loop yields during max-size create and read', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const rec = jsonMaxFor(DOC, MAX_LOGICAL);
  let ticks = 0;
  let running = true;
  const tick = () => {
    if (!running) return;
    ticks += 1;
    setImmediate(tick);
  };
  setImmediate(tick);
  const ref = await svc.create(jsonInput(DOC, rec.content.data));
  const afterCreate = ticks;
  const out = await new DocumentVersioning(origin.store).read(ref);
  running = false;
  assert.deepEqual(Buffer.from(out.bytes), rec.bytes);
  assert.ok(afterCreate >= 1, `no yield during create (ticks ${afterCreate})`);
  assert.ok(ticks > afterCreate, `no yield during read (ticks ${ticks}, after create ${afterCreate})`);
  console.log(`DV-E1-04 YIELD ${JSON.stringify({ ticksDuringCreate: afterCreate, ticksDuringRead: ticks - afterCreate })}`);
});

// ---------------------------------------------------------------- lost / corrupt anchor (separate fixture)
async function buildAnchorFixture() {
  const origin = createMemoryOrigin();
  const svc = new DocumentVersioning(origin.store);
  const recs = [];
  let parent = null;
  for (let v = 0; v < 40; v += 1) {
    const rec = mdRecord(DOC, v + 1, parent, largeBody(v));
    const ref = v === 0
      ? await svc.create({ documentId: DOC, content: rec.content })
      : await svc.revise({ documentId: DOC, expectedParent: parent, content: rec.content });
    assert.deepEqual(ref, rec.ref);
    recs.push(rec);
    parent = rec.ref;
  }
  const info = recs.map((r) => {
    const k = keyOf(r.ref);
    return origin.tag(k) === 0 ? { gen: r.ref.generation, snap: true } : { gen: r.ref.generation, snap: false, anchorGen: origin.anchorOf(k).generation };
  });
  return { origin, recs, info };
}

test('lost anchor: affected delta children missing, independent later snapshot and other anchors remain exact', TIMEOUT, async () => {
  const { origin, recs, info } = await buildAnchorFixture();
  const affected = info.filter((i) => !i.snap && i.anchorGen === 1);
  const laterSnap = info.filter((i) => i.snap && i.gen > 1);
  const unaffectedDeltas = info.filter((i) => !i.snap && i.anchorGen !== 1);
  assert.ok(affected.length >= 1 && laterSnap.length >= 1, 'fixture must contain deltas on genesis and a later snapshot');
  origin.remove(keyOf(recs[0].ref));
  const cold = new DocumentVersioning(origin.store);
  for (const i of affected) await rejectsWith(cold.read(recs[i.gen - 1].ref), 'missing');
  await rejectsWith(cold.read(recs[0].ref), 'missing');
  for (const i of [...laterSnap, ...unaffectedDeltas]) {
    const out = await cold.read(recs[i.gen - 1].ref);
    assert.deepEqual(Buffer.from(out.bytes), recs[i.gen - 1].bytes, `gen ${i.gen} exact after unrelated anchor loss`);
  }
  console.log(`DV-E1-04 LOSTANCHOR ${JSON.stringify({ affected: affected.length, laterSnapshots: laterSnap.length, unaffectedDeltas: unaffectedDeltas.length })}`);
});

test('corrupt anchor: affected delta children corrupt, independent later snapshot remains exact', TIMEOUT, async () => {
  const { origin, recs, info } = await buildAnchorFixture();
  const affected = info.filter((i) => !i.snap && i.anchorGen === 1);
  const laterSnap = info.filter((i) => i.snap && i.gen > 1);
  const key = keyOf(recs[0].ref);
  const bytes = origin.raw(key);
  bytes[bytes.length - 6] ^= 0xff; // corrupt the compressed payload, header intact
  origin.map.set(key, bytes);
  const cold = new DocumentVersioning(origin.store);
  for (const i of affected) await rejectsWith(cold.read(recs[i.gen - 1].ref), 'corrupt');
  await rejectsWith(cold.read(recs[0].ref), 'corrupt');
  for (const i of laterSnap) {
    const out = await cold.read(recs[i.gen - 1].ref);
    assert.deepEqual(Buffer.from(out.bytes), recs[i.gen - 1].bytes);
  }
});

test('summary line', () => {
  console.log(`DV-E1-04 SUMMARY ${JSON.stringify({ maxRssMiB: mb(process.resourceUsage().maxRSS * 1024), cpuMs: Math.round((process.cpuUsage().user + process.cpuUsage().system) / 1000), histories: summaries.map((s) => [s.kind, s.ratio, s.snapshots, s.deltas, s.coldMaxGets]) })}`);
});
