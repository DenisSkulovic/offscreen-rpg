import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { chooseEncoding, chooseEncodingWithDeltaEncoder, deltaWins } from '../../dist/encoding/adaptive.js';
import { applyDelta } from '../../dist/encoding/delta.js';
import { parseEnvelope, inflatePayload } from '../../dist/encoding/physical.js';
import { TextVersioningError } from '../../dist/model.js';
import * as root from '../../dist/index.js';
import { DOC, DOC2, record } from '../fixtures/memory-origin.mjs';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const isCorrupt = (e) => e instanceof TextVersioningError && e.code === 'corrupt' && !('cause' in e);
const isInternal = (e) => e instanceof TextVersioningError && e.code === 'internal' && !('cause' in e);
const code = (c) => (e) => e instanceof TextVersioningError && e.code === c;

/** Large exact-text pair: anchor generation 1, target generation 2 with one changed leading character. */
function h02() {
  let body = '';
  for (let i = 0; i < 512; i += 1) body += sha(`text-v2-h02:${i}`);
  assert.equal(body.length, 32768);
  const tBody = (body[0] === 'a' ? 'b' : 'a') + body.slice(1);
  const anchor = record(DOC, 1, null, body);
  const target = record(DOC, 2, anchor.ref, tBody);
  return { body, anchor, target };
}

async function reconstruct(env, anchorBytes) {
  const h = parseEnvelope(env);
  const payload = await inflatePayload(h);
  if (h.encoding === 'snapshot') return { tag: 'snapshot', bytes: payload };
  return { tag: 'delta', bytes: await applyDelta(anchorBytes, payload, h.targetBytes) };
}

test('deltaWins threshold', () => {
  assert.equal(deltaWins(65, 100), true);
  assert.equal(deltaWins(66, 100), false);
});

test('root export exposes only TextVersioningError and TextVersioning', () => {
  assert.deepEqual(Object.keys(root).sort(), ['TextVersioning', 'TextVersioningError']);
});

test('H02 wrong-byte equal-length patch is a writer defect: internal through shared selector', async () => {
  const { anchor, target } = h02();
  const patch = Buffer.alloc(target.bytes.length + 5, 0x58);
  patch[0] = 1;
  patch.writeUInt32BE(target.bytes.length, 1);
  const applied = await applyDelta(anchor.bytes, patch, target.bytes.length);
  assert.equal(applied.length, target.bytes.length);
  assert.ok(applied.equals(Buffer.alloc(target.bytes.length, 0x58)));
  assert.ok(!applied.equals(target.bytes));
  const delta = 53 + deflateSync(patch, { level: 6 }).length;
  const snap = 13 + deflateSync(target.bytes, { level: 6 }).length;
  assert.ok(100 * delta <= 65 * snap, `${delta} vs ${snap}`);
  const calls = [];
  await assert.rejects(
    chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async (base, bytes) => {
      calls.push([Buffer.from(base), Buffer.from(bytes)]);
      return patch;
    }),
    isInternal,
  );
  assert.equal(calls.length, 1);
  assert.ok(calls[0][0].equals(anchor.bytes));
  assert.ok(calls[0][1].equals(target.bytes));
});

test('H02 production chooseEncoding picks delta with exact reconstruction', async () => {
  const { anchor, target } = h02();
  const env = await chooseEncoding(target.bytes, target.ref, anchor);
  const r = await reconstruct(env, anchor.bytes);
  assert.equal(r.tag, 'delta');
  assert.ok(r.bytes.equals(target.bytes));
  assert.equal(sha(r.bytes), target.ref.revisionId);
});

test('null encoder -> snapshot, called once, exact reconstruction', async () => {
  const { anchor, target } = h02();
  let n = 0;
  const env = await chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async () => {
    n += 1;
    return null;
  });
  assert.equal(n, 1);
  const r = await reconstruct(env, anchor.bytes);
  assert.equal(r.tag, 'snapshot');
  assert.ok(r.bytes.equals(target.bytes));
});

test('writer defects (malformed patch, empty patch, thrown encoder, non-buffer patch) are internal, never snapshot, never corrupt', async () => {
  const { anchor, target } = h02();
  const choose = (enc) => chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, enc);
  await assert.rejects(choose(async () => Buffer.from([9, 9, 9])), isInternal);
  await assert.rejects(choose(async () => Buffer.alloc(0)), isInternal);
  await assert.rejects(choose(() => Promise.reject(new Error('secret detail'))), isInternal);
  await assert.rejects(choose(() => { throw new TypeError('secret sync'); }), isInternal);
  await assert.rejects(choose(async () => 'not a buffer'), isInternal);
  await assert.rejects(choose(async () => new Uint8Array([1, 0, 0, 0, 1, 0x58])), isInternal);
  for (const make of [() => Promise.reject(new Error('secret detail')), async () => Buffer.from([9])]) {
    await assert.rejects(choose(make), (e) => isInternal(e) && !/secret/.test(`${e.message}${e.stack}`));
  }
});

test('patch that rebuilds the wrong bytes is a writer defect (internal) before any size comparison', async () => {
  const { anchor, target } = h02();
  // Structurally valid ADD-only patch of the right length that carries one flipped byte.
  const wrong = Buffer.from(target.bytes);
  wrong[wrong.length - 1] ^= 0x01;
  const head = Buffer.alloc(5);
  head[0] = 1;
  head.writeUInt32BE(wrong.length, 1);
  const patch = Buffer.concat([head, wrong]);
  const rebuilt = await applyDelta(anchor.bytes, patch, target.bytes.length);
  assert.equal(rebuilt.length, target.bytes.length);
  assert.ok(!rebuilt.equals(target.bytes), 'fixture patch really rebuilds different bytes');
  await assert.rejects(chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async () => patch), isInternal);
  // Same patch with the correct final byte is accepted as a verified candidate (control).
  const okPatch = Buffer.concat([head, target.bytes]);
  const env = await chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async () => okPatch);
  assert.ok((await reconstruct(env, anchor.bytes)).bytes.equals(target.bytes));
});

test('distance 31 delta-eligible, 32 snapshot', async () => {
  const { body, anchor } = h02();
  const { encodeDelta } = await import('../../dist/encoding/delta.js');
  for (const [gen, expected] of [[32, 'delta'], [33, 'snapshot']]) {
    const parent = { format: 'text-v2', textId: DOC, generation: gen - 1, revisionId: 'd'.repeat(64) };
    const t = record(DOC, gen, parent, 'b' + body.slice(1));
    let n = 0;
    const env = await chooseEncodingWithDeltaEncoder(t.bytes, t.ref, anchor, async (b, x) => {
      n += 1;
      return encodeDelta(b, x);
    });
    assert.equal(parseEnvelope(env).encoding, expected, `generation ${gen}`);
    assert.equal(n, expected === 'delta' ? 1 : 0);
    assert.equal(parseEnvelope(env).targetBytes, t.bytes.length);
    if (expected === 'delta') assert.equal(parseEnvelope(env).anchorGeneration, 1);
    assert.ok((await reconstruct(env, anchor.bytes)).bytes.equals(t.bytes));
  }
});

test('65% tie selects delta; one byte worse selects snapshot (exact complete-envelope sizes)', async () => {
  const { anchor, target } = h02();
  const { encodeDelta } = await import('../../dist/encoding/delta.js');
  const snap = 13 + deflateSync(target.bytes, { level: 6 }).length;
  const patch = await encodeDelta(anchor.bytes, target.bytes);
  const delta = 53 + deflateSync(patch, { level: 6 }).length;
  assert.ok(100 * delta <= 65 * snap, 'fixture delta is the real winner');
  assert.equal(deltaWins(65, 100), true, 'tie');
  assert.equal(deltaWins(650, 1000), true);
  assert.equal(deltaWins(651, 1000), false);
  assert.equal(deltaWins(0, 1), true);
  const env = await chooseEncoding(target.bytes, target.ref, anchor);
  assert.equal(env.length, delta, 'chosen bytes are the complete delta envelope');
  // Large literal patch relative to the snapshot: incompressible full rewrite loses on size.
  let rw = '';
  for (let i = 0; i < 512; i += 1) rw += sha(`tie-rewrite:${i}`);
  const full = record(DOC, 2, anchor.ref, rw);
  const choice = await chooseEncodingWithDeltaEncoder(full.bytes, full.ref, anchor, async (b, x) => encodeDelta(b, x));
  assert.equal(parseEnvelope(choice).encoding, 'snapshot');
});

test('full rewrite falls back to a snapshot; identity unchanged', async () => {
  const { anchor } = h02();
  let rw = '';
  for (let i = 0; i < 512; i += 1) rw += sha(`rewrite:${i}`);
  const full = record(DOC, 2, anchor.ref, rw);
  const env = await chooseEncoding(full.bytes, full.ref, anchor);
  assert.equal(parseEnvelope(env).encoding, 'snapshot');
  const r = await reconstruct(env, anchor.bytes);
  assert.equal(sha(r.bytes), full.ref.revisionId);
});

test('incremental append of text stays a delta chain candidate', async () => {
  const { body, anchor } = h02();
  const app = record(DOC, 2, anchor.ref, body + 'x'.repeat(40) + '\r\n');
  const env = await chooseEncoding(app.bytes, app.ref, anchor);
  assert.equal(parseEnvelope(env).encoding, 'delta');
  assert.ok((await reconstruct(env, anchor.bytes)).bytes.equals(app.bytes));
});

test('invalid trusted input refuses with fixed codes and never calls the encoder', async () => {
  const { anchor, target } = h02();
  const never = async () => assert.fail('encoder must not be called');
  const refuse = (t, tr, a, c) => assert.rejects(chooseEncodingWithDeltaEncoder(t, tr, a, never), code(c));
  await refuse(target.bytes, { ...target.ref, textId: DOC2 }, anchor, 'invalid-input'); // other text
  await refuse(target.bytes, { ...target.ref, generation: 1 }, anchor, 'invalid-input'); // anchor not earlier
  await refuse(target.bytes, target.ref, { ref: anchor.ref, bytes: Buffer.from(anchor.bytes).fill(0, 0, 1) }, 'invalid-input'); // anchor hash
  await refuse(Buffer.from('zz'), target.ref, anchor, 'invalid-input'); // target hash
  await refuse(target.bytes, { textId: DOC }, anchor, 'invalid-input'); // not a ref
  await refuse(target.bytes, target.ref, { ref: anchor.ref, bytes: Buffer.alloc(0) }, 'invalid-input');
  await refuse(target.bytes, target.ref, null, 'invalid-input');
  await refuse(target.bytes, target.ref, anchor.ref, 'invalid-input');
  await refuse(new Uint8Array(target.bytes), target.ref, anchor, 'invalid-input'); // not a Buffer
  await assert.rejects(chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, null), code('invalid-input'));
});

test('anchor in the previous generation of another text is not accepted even with matching hashes', async () => {
  const { target } = h02();
  const foreign = record(DOC2, 1, null, 'x'.repeat(100));
  await assert.rejects(chooseEncoding(target.bytes, target.ref, foreign), code('invalid-input'));
});
