// DOC-D01-01 T05: long raw-text histories, real encoded economy, resources, maximum body, concurrency, lost/corrupt anchor.
// Expected refs and bytes are hand-built header strings + UTF-8 text hashed with node:crypto; the encoder is never used for expectation.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import test from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import { TextVersioning } from '../../dist/index.js';
import {
  DOC, DOC2, DOC3, DOC4, DOC5, MAX_PHYSICAL, MAX_TEXT, createMemoryOrigin, keyOf, largeBody, record,
  rejectsWith, settle,
} from '../fixtures/memory-origin.mjs';
import { HISTORY_PLAN, createHistorySource } from '../fixtures/history.mjs';

const TIMEOUT = { timeout: 20 * 60_000 };
const sha = (b) => createHash('sha256').update(b).digest('hex');
const HIST_DOCS = {
  small: '4c1d7a52-93b8-4e6f-a1d0-5b7e2c9f3a01',
  append: '5d2e8b63-a4c9-4f70-b2e1-6c8f3d0a4b12',
  scattered: '6e3f9c74-b5da-4081-83f2-7d9a4e1b5c23',
  json: '7f4a0d85-c6eb-4192-94a3-8eab5f2c6d34',
  rewrite: '805b1e96-d7fc-42a3-a5b4-9fbc603d7e45',
};
const mb = (n) => Math.round((n / 1048576) * 100) / 100;
const summaries = [];
const source = createHistorySource(123456789);
const stat = (arr) => ({ count: arr.length, max: arr.length ? Math.max(...arr) : 0, sum: arr.reduce((a, b) => a + b, 0) });

async function runHistory(kind, n, t) {
  const doc = HIST_DOCS[kind];
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const cpu0 = process.cpuUsage();
  const wall0 = process.hrtime.bigint();
  let svcNs = 0n;
  const refs = [];
  const zipped = []; // compressed copy of each expected logical record, for later sample reconstruction
  let baseline = 0;
  let logicalTotal = 0;
  let parent = null;
  let gen = 0;
  for (const text of source.history(kind, n)) {
    gen += 1;
    const exp = record(doc, gen, parent, text);
    const z = deflateSync(exp.bytes, { level: 6 });
    zipped.push(z);
    baseline += 13 + z.length;
    logicalTotal += exp.bytes.length;
    const s0 = process.hrtime.bigint();
    const ref = gen === 1 ? await svc.create(doc, text) : await svc.revise(parent, text);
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
  origin.assertTwoOpsOnly();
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
    const snapshotEnvelope = 13 + zipped[ref.generation - 1].length;
    assert.ok(stored.length <= snapshotEnvelope, `${kind} gen ${ref.generation}: chosen bytes never exceed the complete snapshot envelope`);
    if (tag === 0) {
      assert.equal(stored.length, snapshotEnvelope, 'snapshot object is exactly 13-byte header + level-6 stream');
      snapshots += 1;
      snapshotGens.push(ref.generation);
    } else {
      assert.equal(tag, 1);
      assert.ok(100 * stored.length <= 65 * snapshotEnvelope, `${kind} gen ${ref.generation}: delta within 65% of its snapshot envelope`);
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
  const cold = new TextVersioning(origin.store);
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
    assert.equal(sha(expectedBytes), refs[g - 1].revisionId);
    assert.deepEqual(Buffer.from(out.text, 'utf8'), expectedBytes.subarray(expectedBytes.indexOf(0x0a) + 1), `${kind} gen ${g} text bytes`);
    assert.deepEqual(out.ref, refs[g - 1]);
    assert.deepEqual(out.parent, g === 1 ? null : refs[g - 2]);
  }
  const readCpu = process.cpuUsage(readCpu0);
  const summary = {
    kind, versions: n, savingsPercent: Number(((1 - ratio) * 100).toFixed(2)), logicalBytes: logicalTotal, actualPhysicalBytes: actual, snapshotBaselineBytes: baseline,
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
  console.log(`DOC-D01 ECONOMY ${JSON.stringify(summary)}`);
  return { ratio, summary };
}

const gated = { small: true, append: true };
for (const [kind, n] of HISTORY_PLAN) {
  test(`history ${kind} (${n}): exact refs, real economy, cold reads <=2 GETs, bounded anchors`, TIMEOUT, async (t) => {
    const { ratio } = await runHistory(kind, n, t);
    if (gated[kind]) assert.ok(ratio <= 0.65, `${kind} savings below 35%: actual/baseline ratio ${ratio}`);
  });
}

// ---------------------------------------------------------------- maximum body, admission, event loop
/** Deterministic high-entropy BMP text (3 UTF-8 bytes per character, no surrogates) of exactly `bytes` bytes. */
function noiseText(tag, bytes) {
  let seed = [...tag].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  const chars = [];
  for (let i = 0; i < Math.floor(bytes / 3); i += 1) {
    const cp = 0x0800 + (rand() % 0xd000); // 0x0800..0xd7ff: always 3 bytes, below the surrogate block
    chars.push(String.fromCharCode(cp));
  }
  const text = chars.join('') + 'x'.repeat(bytes % 3);
  assert.equal(Buffer.byteLength(text, 'utf8'), bytes);
  return text;
}

test('max body: 524288-byte high-entropy text create and cold read exact; +1 byte refused before any I/O', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const text = noiseText('max', MAX_TEXT);
  const rec = record(DOC, 1, null, text);
  assert.deepEqual(await svc.create(DOC, text), rec.ref);
  const stored = origin.raw(keyOf(rec.ref));
  assert.ok(stored.length <= MAX_PHYSICAL, 'physical object within the cap');
  const incompressible = noiseText('max-2', MAX_TEXT);
  const cold = new TextVersioning(origin.store);
  origin.resetTrace();
  const out = await cold.read(rec.ref);
  assert.ok(Object.is(out.text, text));
  assert.equal(origin.count('get'), 1);
  origin.assertTwoOpsOnly();
  // A max-size full rewrite of the next revision is a snapshot (delta would not win) and still reads exactly.
  const child = record(DOC, 2, rec.ref, incompressible);
  assert.deepEqual(await svc.revise(rec.ref, incompressible), child.ref);
  assert.equal(origin.tag(keyOf(child.ref)), 0, 'full rewrite falls back to a snapshot');
  assert.ok(origin.raw(keyOf(child.ref)).length <= MAX_PHYSICAL);
  assert.ok(Object.is((await cold.read(child.ref)).text, incompressible));
  origin.resetTrace();
  await rejectsWith(cold.create(DOC3, text + 'a'), 'too-large');
  await rejectsWith(cold.revise(child.ref, text + 'a'), 'too-large');
  assert.equal(origin.trace.length, 0, 'refusal must happen before any I/O');
  assert.equal(origin.map.size, 2);
});

test('max body: four concurrent maximum operations admitted, fifth busy before I/O, permits released after success and error', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const view = origin.view('A');
  const svc = new TextVersioning(view);
  const docs = [DOC, DOC2, DOC3, DOC4];
  const recs = docs.map((d, i) => record(d, 1, null, noiseText(`c${i}`, MAX_TEXT)));
  const fifth = noiseText('fifth', MAX_TEXT);
  // held PUTs
  let g = view.hold('put');
  let calls = docs.map((d, i) => svc.create(d, recs[i].text));
  await g.arrived(4);
  assert.equal(origin.count('put'), 4);
  await rejectsWith(svc.create(DOC5, fifth), 'busy');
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
  outs.forEach((o, i) => assert.ok(Object.is(o.text, recs[i].text)));
  await settle();
  // error round: four max-size creates whose PUTs fail before write
  origin.resetTrace();
  const g2 = view.hold('put');
  const errDocs = [DOC5, '11111111-2222-4333-8444-555555555555', '22222222-3333-4444-8555-666666666666', '33333333-4444-4555-8666-777777777777'];
  for (const d of errDocs) view.fail('put', { key: `text-versioning/v2/${d}/genesis.bin`, mode: 'before', code: 'unavailable' });
  calls = errDocs.map((d) => svc.create(d, fifth));
  await g2.arrived(4);
  await rejectsWith(svc.create(DOC, recs[0].text), 'busy');
  g2.releaseAll();
  const settled = await Promise.allSettled(calls);
  assert.ok(settled.every((r) => r.status === 'rejected' && r.reason.code === 'unavailable'));
  for (const d of errDocs) assert.equal(origin.map.has(`text-versioning/v2/${d}/genesis.bin`), false);
  // permits released after errors (and after pre-I/O too-large refusals): four more max reads admitted
  for (let i = 0; i < 6; i += 1) await rejectsWith(svc.create(DOC5, `${fifth}a`), 'too-large');
  const again = await Promise.all(refs.map((r) => svc.read(r)));
  assert.equal(again.length, 4);
  origin.assertTwoOpsOnly();
});

test('resources: event loop yields and delay is reported during mixed four-slot max-size create/revise/read', TIMEOUT, async () => {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const docs = [DOC, DOC2, DOC3, DOC4];
  const texts = docs.map((d, i) => noiseText(`mix${i}`, MAX_TEXT));
  const delay = monitorEventLoopDelay({ resolution: 1 });
  let ticks = 0;
  let running = true;
  const tick = () => {
    if (!running) return;
    ticks += 1;
    setImmediate(tick);
  };
  delay.enable();
  setImmediate(tick);
  const cpu0 = process.cpuUsage();
  const t0 = process.hrtime.bigint();
  // Round 1: four concurrent max creates. Round 2: four concurrent mixed revise/read. Round 3: four reads.
  const refs = await Promise.all(docs.map((d, i) => svc.create(d, texts[i])));
  const afterCreate = ticks;
  const revised = noiseText('mix-rev', MAX_TEXT);
  const [r1, r2, o3, o4] = await Promise.all([
    svc.revise(refs[0], revised),
    svc.revise(refs[1], texts[1]), // identical text: verified no-op
    svc.read(refs[2]),
    svc.read(refs[3]),
  ]);
  const cold = new TextVersioning(origin.store);
  const reads = await Promise.all([r1, r2, refs[2], refs[3]].map((r) => cold.read(r)));
  running = false;
  delay.disable();
  assert.deepEqual(r2, refs[1], 'identical text is a no-op');
  assert.ok(Object.is(o3.text, texts[2]) && Object.is(o4.text, texts[3]));
  assert.ok(Object.is(reads[0].text, revised));
  assert.ok(Object.is(reads[1].text, texts[1]));
  assert.ok(afterCreate >= 1, `no event-loop turn during max-size creates (ticks ${afterCreate})`);
  assert.ok(ticks > afterCreate, 'no event-loop turn during the mixed round');
  const cpu = process.cpuUsage(cpu0);
  const report = {
    wallMs: Math.round(Number(process.hrtime.bigint() - t0) / 1e6),
    cpuMs: Math.round((cpu.user + cpu.system) / 1000),
    ticksCreate: afterCreate,
    ticksTotal: ticks,
    loopDelayMs: { p50: Math.round(delay.percentile(50) / 1e4) / 100, p99: Math.round(delay.percentile(99) / 1e4) / 100, max: Math.round(delay.max / 1e4) / 100 },
    maxRssMiB: mb(process.resourceUsage().maxRSS * 1024),
  };
  console.log(`DOC-D01 MIXED4 ${JSON.stringify(report)}`);
});

// ---------------------------------------------------------------- lost / corrupt anchor (separate fixture)
async function buildAnchorFixture() {
  const origin = createMemoryOrigin();
  const svc = new TextVersioning(origin.store);
  const recs = [];
  let parent = null;
  for (let v = 0; v < 40; v += 1) {
    const rec = record(DOC, v + 1, parent, largeBody(v));
    const ref = v === 0 ? await svc.create(DOC, rec.text) : await svc.revise(parent, rec.text);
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
  const cold = new TextVersioning(origin.store);
  for (const i of affected) await rejectsWith(cold.read(recs[i.gen - 1].ref), 'missing');
  await rejectsWith(cold.read(recs[0].ref), 'missing');
  for (const i of [...laterSnap, ...unaffectedDeltas]) {
    const out = await cold.read(recs[i.gen - 1].ref);
    assert.deepEqual(out, { ref: recs[i.gen - 1].ref, parent: recs[i.gen - 1].parent, text: recs[i.gen - 1].text }, `gen ${i.gen} exact after unrelated anchor loss`);
  }
  console.log(`DOC-D01 LOSTANCHOR ${JSON.stringify({ affected: affected.length, laterSnapshots: laterSnap.length, unaffectedDeltas: unaffectedDeltas.length })}`);
});

test('corrupt anchor: affected delta children corrupt, independent later snapshot remains exact', TIMEOUT, async () => {
  const { origin, recs, info } = await buildAnchorFixture();
  const affected = info.filter((i) => !i.snap && i.anchorGen === 1);
  const laterSnap = info.filter((i) => i.snap && i.gen > 1);
  const key = keyOf(recs[0].ref);
  const bytes = origin.raw(key);
  bytes[bytes.length - 6] ^= 0xff; // corrupt the compressed payload, header intact
  origin.map.set(key, bytes);
  const cold = new TextVersioning(origin.store);
  for (const i of affected) await rejectsWith(cold.read(recs[i.gen - 1].ref), 'corrupt');
  await rejectsWith(cold.read(recs[0].ref), 'corrupt');
  for (const i of laterSnap) {
    const out = await cold.read(recs[i.gen - 1].ref);
    assert.equal(out.text, recs[i.gen - 1].text);
    assert.deepEqual(out.ref, recs[i.gen - 1].ref);
  }
});

test('summary line', () => {
  console.log(`DOC-D01 SUMMARY ${JSON.stringify({ maxRssMiB: mb(process.resourceUsage().maxRSS * 1024), cpuMs: Math.round((process.cpuUsage().user + process.cpuUsage().system) / 1000), histories: summaries.map((s) => [s.kind, s.ratio, s.snapshots, s.deltas, s.coldMaxGets]) })}`);
});
