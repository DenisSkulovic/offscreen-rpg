// DV-E1-02 T01: focused bounded-delta proof. Invented data only; no storage or network I/O.
// Expected patch bytes are hand-authored here (big-endian u32 headers), never taken from the encoder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { applyDelta, encodeDelta } from '../../dist/encoding/delta.js';
import { DocumentVersioningError } from '../../dist/model.js';

const MAX = 1_048_576;
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const copyOp = (off, len) => Buffer.concat([Buffer.from([0]), u32(off), u32(len)]);
const addOp = (lit) => Buffer.concat([Buffer.from([1]), u32(lit.length), lit]);
const hex = (s) => Buffer.from(s.replace(/\s+/g, ''), 'hex');

let seed = 20261130;
function rnd() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; }
function randomBytes(n) { const b = Buffer.alloc(n); for (let i = 0; i < n; i++) b[i] = rnd() >>> 24; return b; }

const isCorrupt = (e) => e instanceof DocumentVersioningError && e.code === 'corrupt';
const codeIs = (code) => (e) => e instanceof DocumentVersioningError && e.code === code;

async function roundtrip(base, target) {
  const b0 = Buffer.from(base), t0 = Buffer.from(target);
  const patch = await encodeDelta(base, target);
  assert.ok(patch, 'patch expected');
  assert.ok(base.equals(b0) && target.equals(t0), 'inputs not mutated');
  const back = await applyDelta(base, patch, target.length);
  assert.ok(back.equals(target));
  return patch;
}

test('golden COPY/ADD payload decodes to BCX from base ABCD', async () => {
  const payload = hex('00 00000001 00000002 01 00000001 58');
  const out = await applyDelta(Buffer.from('ABCD'), payload, 3);
  assert.equal(out.toString(), 'BCX');
});

test('ADD-only patch when base has no complete block or target is under 64 bytes', async () => {
  const target = Buffer.from('hello world');
  const patch = await encodeDelta(Buffer.from('ABCD'), target);
  assert.ok(patch.equals(Buffer.concat([hex('01 0000000b'), target])));
  // Base has a block but target has fewer than 64 bytes remaining at every offset.
  const base = Buffer.alloc(64, 0x61);
  const t63 = Buffer.alloc(63, 0x61);
  assert.ok((await encodeDelta(base, t63)).equals(Buffer.concat([hex('01 0000003f'), t63])));
});

test('exact fixed 64-byte match emits one COPY; identical input is one COPY', async () => {
  const base = randomBytes(64);
  assert.ok((await encodeDelta(base, Buffer.from(base))).equals(hex('00 00000000 00000040')));
  const base2 = randomBytes(200);
  assert.ok((await encodeDelta(base2, Buffer.from(base2))).equals(hex('00 00000000 000000c8')));
  // Hand-authored with one leading and one trailing literal byte around an exact block.
  const target = Buffer.concat([Buffer.from('Z'), base, Buffer.from('Q')]);
  const expected = hex('01 00000001 5a 00 00000000 00000040 01 00000001 51');
  assert.ok((await roundtrip(base, target)).equals(expected));
  // A 63-byte partial of the block must not match.
  const t = Buffer.concat([Buffer.from('Z'), base.subarray(0, 63)]);
  assert.ok((await encodeDelta(base, t)).equals(Buffer.concat([hex('01 00000040'), t])));
});

test('first-key collision with differing 64-byte block: no false COPY, no alternate scan', async () => {
  const key = Buffer.from('KEYKEYKE');
  const a = Buffer.concat([key, Buffer.alloc(56, 0x61)]);
  const b = Buffer.concat([key, Buffer.alloc(56, 0x62)]);
  const base = Buffer.concat([a, b]);
  // Second block shares the first-8 key with the first block (only the first offset is indexed).
  const patchB = await roundtrip(base, Buffer.from(b));
  assert.ok(patchB.equals(Buffer.concat([hex('01 00000040'), b])), 'ADD-only, not COPY of first block');
  // The first block still copies deterministically from offset 0, extending into base block two only if equal.
  assert.ok((await roundtrip(base, Buffer.from(a))).equals(hex('00 00000000 00000040')));
  assert.ok((await roundtrip(base, Buffer.from(base))).equals(hex('00 00000000 00000080')));
});

test('append, delete, scattered, identical and rewrite cases roundtrip with expected shape', async () => {
  const base = randomBytes(4096);
  const tail = randomBytes(300);
  const append = Buffer.concat([base, tail]);
  assert.ok((await roundtrip(base, append)).equals(Buffer.concat([copyOp(0, 4096), addOp(tail)])));

  const del = Buffer.concat([base.subarray(0, 1024), base.subarray(2048)]);
  assert.ok((await roundtrip(base, del)).equals(Buffer.concat([copyOp(0, 1024), copyOp(2048, 2048)])));

  const scattered = Buffer.from(base);
  for (const p of [100, 1500, 3000]) scattered[p] ^= 0xff;
  const sp = await roundtrip(base, scattered);
  assert.ok(sp.length < 600);

  const same = await roundtrip(base, Buffer.from(base));
  assert.ok(same.equals(copyOp(0, 4096)));

  const rewrite = randomBytes(4096);
  const rp = await roundtrip(base, rewrite);
  assert.ok(rp.equals(addOp(rewrite)));

  assert.ok((await encodeDelta(Buffer.alloc(0), Buffer.alloc(0))).length === 0);
  assert.equal((await applyDelta(Buffer.alloc(0), Buffer.alloc(0), 0)).length, 0);
});

test('apply refuses malformed patches with corrupt', async () => {
  const base = Buffer.from('ABCD');
  const bad = {
    unknownTag: hex('02 00000001 58'),
    tagOnly: hex('00'),
    truncatedAddHeader: hex('01 000000'),
    truncatedCopyHeader: hex('00 00000001 000000'),
    truncatedAddLiteral: hex('01 00000003 58 59'),
    zeroCopy: hex('00 00000001 00000000 01 00000003 585858'),
    zeroAdd: hex('01 00000000 01 00000003 585858'),
    sourceRange: hex('00 00000003 00000002 01 00000001 58'),
    sourceOffsetPastEnd: hex('00 00000005 00000001 01 00000002 5858'),
    u32Overflow: hex('00 ffffffff 00000002 01 00000001 58'),
    hugeLength: hex('00 00000000 ffffffff'),
    hugeAdd: hex('01 ffffffff 58'),
    targetOverflowCopy: hex('00 00000000 00000004'),
    targetOverflowAdd: hex('00 00000001 00000002 01 00000002 5858'),
    targetUnder: hex('00 00000001 00000002'),
    extraValidOp: hex('00 00000001 00000002 01 00000001 58 01 00000001 59'),
    extraCopyOp: hex('00 00000001 00000002 01 00000001 58 00 00000000 00000001'),
    trailingByte: hex('00 00000001 00000002 01 00000001 58 00'),
    empty: Buffer.alloc(0),
  };
  for (const [name, payload] of Object.entries(bad)) {
    const copy = Buffer.from(payload);
    await assert.rejects(applyDelta(base, payload, 3), isCorrupt, name);
    assert.ok(payload.equals(copy), name);
  }
  // Same payload with correct size remains valid, proving the refusals are not blanket.
  assert.equal((await applyDelta(base, hex('00 00000001 00000002 01 00000001 58'), 3)).toString(), 'BCX');
  await assert.rejects(applyDelta(base, hex('00 00000001 00000002 01 00000001 58'), 4), isCorrupt);
  await assert.rejects(applyDelta(base, hex('00 00000001 00000002 01 00000001 58'), 2), isCorrupt);
});

test('operation cap: 16,384 ops pass, 16,385 reject (apply and encode)', async () => {
  const add = hex('01 00000001 58');
  const mk = (n) => Buffer.concat(Array.from({ length: n }, () => add));
  const ok = await applyDelta(Buffer.alloc(0), mk(16_384), 16_384);
  assert.equal(mk(16_384).length, 98_304);
  assert.ok(ok.equals(Buffer.alloc(16_384, 0x58)));
  await assert.rejects(applyDelta(Buffer.alloc(0), mk(16_385), 16_385), isCorrupt);

  const block = randomBytes(64);
  const unit = Buffer.concat([Buffer.from('X'), block]);
  const t = Buffer.concat(Array.from({ length: 8192 }, () => unit));
  const p = await encodeDelta(block, t);
  assert.ok(p, '16,384 ops accepted');
  assert.equal(p.length, 8192 * (6 + 9));
  assert.ok((await applyDelta(block, p, t.length)).equals(t));
  assert.equal(await encodeDelta(block, Buffer.concat([t, Buffer.from('X')])), null, '16,385 ops -> null');
});

test('patch cap: 1 MiB passes, 1 MiB + 1 refuses (apply and encode)', async () => {
  const lit = randomBytes(MAX - 5);
  const exact = addOp(lit);
  assert.equal(exact.length, MAX);
  const p = await encodeDelta(Buffer.alloc(0), lit);
  assert.ok(p && p.equals(exact));
  assert.ok((await applyDelta(Buffer.alloc(0), exact, lit.length)).equals(lit));

  const over = randomBytes(MAX - 4);
  assert.equal(await encodeDelta(Buffer.alloc(0), over), null);
  await assert.rejects(applyDelta(Buffer.alloc(0), addOp(over), over.length), isCorrupt);
});

test('base/target bounds and argument errors', async () => {
  const max = Buffer.alloc(MAX, 0x41);
  const over = Buffer.alloc(MAX + 1, 0x41);
  await assert.rejects(encodeDelta(over, Buffer.alloc(1)), codeIs('too-large'));
  await assert.rejects(encodeDelta(Buffer.alloc(1), over), codeIs('too-large'));
  await assert.rejects(applyDelta(over, hex('01 00000001 58'), 1), codeIs('too-large'));
  await assert.rejects(applyDelta(Buffer.alloc(1), hex('01 00000001 58'), MAX + 1), codeIs('too-large'));
  await assert.rejects(encodeDelta('x', Buffer.alloc(1)), codeIs('invalid-input'));
  await assert.rejects(encodeDelta(Buffer.alloc(1), new Uint8Array(1)), codeIs('invalid-input'));
  await assert.rejects(applyDelta(Buffer.alloc(1), 'x', 1), codeIs('invalid-input'));
  await assert.rejects(applyDelta(Buffer.alloc(1), Buffer.alloc(0), -1), codeIs('invalid-input'));
  await assert.rejects(applyDelta(Buffer.alloc(1), Buffer.alloc(0), 1.5), codeIs('invalid-input'));
  // Exactly at the bound is accepted: identical maximum buffers are one COPY.
  const p = await encodeDelta(max, Buffer.from(max));
  assert.ok(p.equals(copyOp(0, MAX)));
});

// Yield sentinel: a ticker rescheduled with setImmediate counts event-loop turns that the
// operation granted. The budget is 65,536 accounted bytes per slice, so a multi-slice buffer
// must grant roughly bytes/65,536 turns per accounted loop; small inputs must grant none.
async function ticksDuring(run) {
  let ticks = 0, done = false;
  const tick = () => { ticks++; if (!done) setImmediate(tick); };
  setImmediate(tick);
  let sentinelFiredBeforeResolve = false;
  const sentinel = new Promise((r) => setImmediate(() => { sentinelFiredBeforeResolve = true; r(); }));
  const result = await run();
  const fired = sentinelFiredBeforeResolve;
  const seen = ticks;
  done = true;
  await sentinel;
  return { result, ticks: seen, fired };
}

test('yields to the event loop across multi-slice encode and apply; small inputs do not yield', async () => {
  const base = randomBytes(MAX);
  // Identical: index 1 MiB (16 slices) + extend 1 MiB (16 slices) => at least 28 turns.
  const enc = await ticksDuring(() => encodeDelta(base, Buffer.from(base)));
  assert.ok(enc.fired, 'sentinel fires before encode resolves');
  assert.ok(enc.ticks >= 28, `encode ticks ${enc.ticks}`);
  assert.ok(enc.result.equals(copyOp(0, MAX)));

  // Apply COPY of 1 MiB in slices.
  const app = await ticksDuring(() => applyDelta(base, copyOp(0, MAX), MAX));
  assert.ok(app.fired && app.ticks >= 15, `apply copy ticks ${app.ticks}`);
  assert.ok(app.result.equals(base));

  // Apply a 1 MiB literal ADD in slices.
  const lit = randomBytes(MAX - 5);
  const add = await ticksDuring(() => applyDelta(Buffer.alloc(0), addOp(lit), lit.length));
  assert.ok(add.fired && add.ticks >= 15, `apply add ticks ${add.ticks}`);
  assert.ok(add.result.equals(lit));

  // Scan loop without any candidate: 1 MiB target, no index => 8 accounted bytes per offset.
  const scan = await ticksDuring(() => encodeDelta(Buffer.alloc(0), randomBytes(MAX - 5)));
  assert.ok(scan.fired && scan.ticks >= 15, `scan ticks ${scan.ticks}`);

  // Small inputs finish without a yield.
  const small = await ticksDuring(() => encodeDelta(Buffer.from('ABCD'), Buffer.from('BCX')));
  assert.equal(small.ticks, 0);
  assert.ok(!small.fired);
});
