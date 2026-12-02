import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { chooseEncoding, chooseEncodingWithDeltaEncoder, deltaWins } from '../../dist/encoding/adaptive.js';
import { applyDelta } from '../../dist/encoding/delta.js';
import { parseEnvelope, inflatePayload } from '../../dist/encoding/physical.js';
import { DocumentVersioningError } from '../../dist/model.js';
import * as root from '../../dist/index.js';

const DOC = '123e4567-e89b-42d3-a456-426614174000';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const isCorrupt = (e) => e instanceof DocumentVersioningError && e.code === 'corrupt' && !('cause' in e);

function logical(body, generation, parentRef) {
  const parent = parentRef
    ? `{"documentId":"${parentRef.documentId}","generation":${parentRef.generation},"revisionId":"${parentRef.revisionId}"}`
    : 'null';
  const bytes = Buffer.from(
    `{"content":{"body":${JSON.stringify(body)},"kind":"markdown"},"documentId":"${DOC}","format":"offscreen.document-revision.v1","generation":${generation},"parent":${parent}}`,
    'utf8',
  );
  return { bytes, ref: { documentId: DOC, revisionId: sha(bytes), generation } };
}

function h02() {
  let body = '';
  for (let i = 0; i < 512; i += 1) body += sha(`dv-e1-h02:${i}`);
  assert.equal(body.length, 32768);
  const tBody = (body[0] === 'a' ? 'b' : 'a') + body.slice(1);
  const a = logical(body, 1, null);
  const t = logical(tBody, 2, a.ref);
  return { anchor: a, target: t };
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

test('root export exposes only DocumentVersioningError and DocumentVersioning', () => {
  assert.deepEqual(Object.keys(root).sort(), ['DocumentVersioning', 'DocumentVersioningError']);
});

test('H02 wrong-byte equal-length patch refuses corrupt through shared selector', async () => {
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
    isCorrupt,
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

test('malformed patch and rejected encoder refuse corrupt, never snapshot', async () => {
  const { anchor, target } = h02();
  await assert.rejects(chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async () => Buffer.from([9, 9, 9])), isCorrupt);
  await assert.rejects(chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, async () => Buffer.alloc(0)), isCorrupt);
  await assert.rejects(
    chooseEncodingWithDeltaEncoder(target.bytes, target.ref, anchor, () => Promise.reject(new Error('secret detail'))),
    isCorrupt,
  );
});

test('distance 31 delta-eligible, 32 snapshot', async () => {
  const { anchor } = h02();
  const body = anchor.bytes.toString('utf8');
  for (const [gen, expected] of [[32, 'delta'], [33, 'snapshot']]) {
    const t = logical('b' + body.slice(0).match(/"body":"(.*?)"/)[1].slice(1), gen, anchor.ref);
    let n = 0;
    const env = await chooseEncodingWithDeltaEncoder(t.bytes, t.ref, anchor, async (b, x) => {
      n += 1;
      const { encodeDelta } = await import('../../dist/encoding/delta.js');
      return encodeDelta(b, x);
    });
    assert.equal(parseEnvelope(env).encoding, expected);
    assert.equal(n, expected === 'delta' ? 1 : 0);
    assert.equal(parseEnvelope(env).targetBytes, t.bytes.length);
  }
});

test('incremental append -> delta; full rewrite -> snapshot; identity unchanged', async () => {
  const { anchor } = h02();
  const body = anchor.bytes.toString('utf8').match(/"body":"(.*?)"/)[1];
  const app = logical(body + 'x'.repeat(40), 2, anchor.ref);
  const e1 = await chooseEncoding(app.bytes, app.ref, anchor);
  assert.equal(parseEnvelope(e1).encoding, 'delta');
  assert.ok((await reconstruct(e1, anchor.bytes)).bytes.equals(app.bytes));
  let rw = '';
  for (let i = 0; i < 512; i += 1) rw += sha(`rewrite:${i}`);
  const full = logical(rw, 2, anchor.ref);
  const e2 = await chooseEncoding(full.bytes, full.ref, anchor);
  assert.equal(parseEnvelope(e2).encoding, 'snapshot');
  const r = await reconstruct(e2, anchor.bytes);
  assert.equal(sha(r.bytes), full.ref.revisionId);
});

test('invalid trusted input refuses', async () => {
  const { anchor, target } = h02();
  const never = async () => assert.fail('encoder must not be called');
  const refuse = (t, tr, a, code) =>
    assert.rejects(chooseEncodingWithDeltaEncoder(t, tr, a, never), (e) => e instanceof DocumentVersioningError && e.code === code);
  await refuse(target.bytes, { ...target.ref, documentId: '223e4567-e89b-42d3-a456-426614174000' }, anchor, 'parent-mismatch');
  await refuse(target.bytes, { ...target.ref, generation: 1 }, anchor, 'invalid-input');
  await refuse(target.bytes, target.ref, { ref: anchor.ref, bytes: Buffer.from(anchor.bytes).fill(0, 0, 1) }, 'invalid-input');
  await refuse(Buffer.from('zz'), target.ref, anchor, 'invalid-input');
  await refuse(target.bytes, { documentId: DOC }, anchor, 'invalid-input');
  await refuse(target.bytes, target.ref, { ref: anchor.ref, bytes: Buffer.alloc(0) }, 'invalid-input');
});
