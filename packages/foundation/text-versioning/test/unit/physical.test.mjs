import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflate } from 'node:zlib';
import { createHash } from 'node:crypto';
import { parseEnvelope, inflatePayload, encodeSnapshot, encodeDeltaEnvelope } from '../../dist/encoding/physical.js';
import { TextVersioningError } from '../../dist/model.js';

const HEX = 'ab'.repeat(32);
const z = (b, o = {}) => deflateSync(b, { level: 6, ...o });

function snapHeader(target, payload = target) {
  const h = Buffer.alloc(13);
  h.write('ODV1', 0, 'ascii');
  h[4] = 0;
  h.writeUInt32BE(target, 5);
  h.writeUInt32BE(payload, 9);
  return h;
}
function deltaHeader(target, payload, gen = 1n, hash = Buffer.from(HEX, 'hex')) {
  const h = Buffer.alloc(53);
  h.write('ODV1', 0, 'ascii');
  h[4] = 1;
  h.writeUInt32BE(target, 5);
  h.writeUInt32BE(payload, 9);
  h.writeBigUInt64BE(gen, 13);
  hash.copy(h, 21);
  return h;
}
const isCorrupt = (e) => e instanceof TextVersioningError && e.code === 'corrupt' && !('cause' in e);
const parseCorrupt = (b) => assert.throws(() => parseEnvelope(b), isCorrupt);
const inflateCorrupt = async (header) => assert.rejects(inflatePayload(header), isCorrupt);

const data = Buffer.from('hello physical record '.repeat(20));

test('snapshot golden header fields and roundtrip', async () => {
  const env = Buffer.concat([snapHeader(data.length), z(data)]);
  assert.deepEqual([...env.subarray(0, 4)], [0x4f, 0x44, 0x56, 0x31]);
  const h = parseEnvelope(env);
  assert.equal(h.encoding, 'snapshot');
  assert.equal(h.targetBytes, data.length);
  assert.equal(h.payloadBytes, data.length);
  assert.ok(h.compressed.equals(z(data)));
  assert.ok((await inflatePayload(h)).equals(data));
});

test('delta golden header fields and roundtrip', async () => {
  const payload = Buffer.from([0, 0, 0, 0, 1, 0, 0, 0, 2, 1, 0, 0, 0, 1, 0x58]);
  const env = Buffer.concat([deltaHeader(3, payload.length, 7n), z(payload)]);
  const h = parseEnvelope(env);
  assert.equal(h.encoding, 'delta');
  assert.equal(h.targetBytes, 3);
  assert.equal(h.payloadBytes, payload.length);
  assert.equal(h.anchorGeneration, 7);
  assert.equal(h.anchorRevisionId, HEX);
  assert.ok((await inflatePayload(h)).equals(payload));
});

test('big-endian lengths: 0x00010203 style values are parsed big-endian', () => {
  const h = Buffer.concat([snapHeader(0x000102, 0x000102), Buffer.from([0x78])]);
  const p = parseEnvelope(h);
  assert.equal(p.targetBytes, 0x102);
  assert.equal(p.payloadBytes, 0x102);
});

test('encodeSnapshot: exact 13-byte header, level-6 stream, roundtrip', async () => {
  const env = await encodeSnapshot(data);
  assert.ok(env.subarray(0, 13).equals(snapHeader(data.length)));
  assert.ok(env.subarray(13).equals(z(data)));
  const h = parseEnvelope(env);
  assert.ok((await inflatePayload(h)).equals(data));
});

test('encodeDeltaEnvelope: exact 53-byte header and roundtrip', async () => {
  const payload = Buffer.from('patch-bytes-patch-bytes');
  const env = await encodeDeltaEnvelope(500, { format: 'text-v2', textId: 'x', revisionId: HEX, generation: 4 }, payload);
  assert.ok(env.subarray(0, 53).equals(deltaHeader(500, payload.length, 4n)));
  const h = parseEnvelope(env);
  assert.equal(h.anchorGeneration, 4);
  assert.equal(h.anchorRevisionId, HEX);
  assert.ok((await inflatePayload(h)).equals(payload));
});

test('encoder refuses invalid arguments', async () => {
  const bad = async (p) => assert.rejects(p, (e) => e instanceof TextVersioningError && e.code === 'invalid-input');
  await bad(encodeSnapshot(Buffer.alloc(0)));
  await bad(encodeSnapshot(Buffer.alloc(1_048_577)));
  const ref = { format: 'text-v2', textId: 'x', revisionId: HEX, generation: 2 };
  await bad(encodeDeltaEnvelope(0, ref, Buffer.from('a')));
  await bad(encodeDeltaEnvelope(1_048_577, ref, Buffer.from('a')));
  await bad(encodeDeltaEnvelope(5, ref, Buffer.alloc(0)));
  await bad(encodeDeltaEnvelope(5, { ...ref, generation: 0 }, Buffer.from('a')));
  await bad(encodeDeltaEnvelope(5, { ...ref, generation: 2 ** 53 }, Buffer.from('a')));
  await bad(encodeDeltaEnvelope(5, { ...ref, revisionId: 'AB'.repeat(32) }, Buffer.from('a')));
  await bad(encodeDeltaEnvelope(5, { ...ref, revisionId: 'ab' }, Buffer.from('a')));
});

test('header refusals: magic, tag, lengths, stream absent, short', () => {
  const s = z(data);
  const good = Buffer.concat([snapHeader(data.length), s]);
  parseEnvelope(good);
  const badMagic = Buffer.from(good);
  badMagic.write('ODV2', 0, 'ascii');
  parseCorrupt(badMagic);
  const lower = Buffer.from(good);
  lower.write('odv1', 0, 'ascii');
  parseCorrupt(lower);
  for (const tag of [2, 3, 255]) {
    const t = Buffer.from(good);
    t[4] = tag;
    parseCorrupt(t);
  }
  parseCorrupt(Buffer.alloc(0));
  parseCorrupt(good.subarray(0, 12));
  parseCorrupt(snapHeader(data.length)); // stream absent snapshot
  parseCorrupt(deltaHeader(3, 5)); // stream absent delta
  parseCorrupt(Buffer.concat([deltaHeader(3, 5).subarray(0, 40), Buffer.from([1])])); // short delta header
  parseCorrupt(Buffer.concat([snapHeader(0, 0), s]));
  parseCorrupt(Buffer.concat([snapHeader(1_048_577, 1_048_577), s]));
  parseCorrupt(Buffer.concat([snapHeader(0xffffffff, 0xffffffff), s]));
  parseCorrupt(Buffer.concat([snapHeader(10, 11), s])); // snapshot unequal
  parseCorrupt(Buffer.concat([deltaHeader(0, 5), s]));
  parseCorrupt(Buffer.concat([deltaHeader(3, 0), s]));
  parseCorrupt(Buffer.concat([deltaHeader(1_048_577, 5), s]));
  parseCorrupt(Buffer.concat([deltaHeader(3, 1_048_577), s]));
});

test('delta target and payload lengths are independent (unequal accepted at header level)', () => {
  const h = parseEnvelope(Buffer.concat([deltaHeader(1000, 17), z(Buffer.alloc(17))]));
  assert.equal(h.targetBytes, 1000);
  assert.equal(h.payloadBytes, 17);
});

test('anchor generation u64 must be safe and positive', () => {
  const s = z(Buffer.alloc(5));
  parseCorrupt(Buffer.concat([deltaHeader(3, 5, 0n), s]));
  parseCorrupt(Buffer.concat([deltaHeader(3, 5, BigInt(Number.MAX_SAFE_INTEGER) + 1n), s]));
  parseCorrupt(Buffer.concat([deltaHeader(3, 5, 0xffffffffffffffffn), s]));
  const ok = parseEnvelope(Buffer.concat([deltaHeader(3, 5, BigInt(Number.MAX_SAFE_INTEGER)), s]));
  assert.equal(ok.anchorGeneration, Number.MAX_SAFE_INTEGER);
});

test('anchor hash is binary SHA bytes, hex-rendered', () => {
  const sha = createHash('sha256').update('anchor').digest();
  const h = parseEnvelope(Buffer.concat([deltaHeader(3, 5, 2n, sha), z(Buffer.alloc(5))]));
  assert.equal(h.anchorRevisionId, sha.toString('hex'));
});

test('physical max: over 1,114,112 refused, at limit passes structural parse', () => {
  const at = Buffer.concat([snapHeader(10), Buffer.alloc(1_114_112 - 13, 1)]);
  assert.equal(at.length, 1_114_112);
  parseEnvelope(at);
  parseCorrupt(Buffer.concat([at, Buffer.from([1])]));
});

test('inflate: truncated stream rejected', async () => {
  const s = z(data);
  const h = parseEnvelope(Buffer.concat([snapHeader(data.length), s.subarray(0, s.length - 3)]));
  await inflateCorrupt(h);
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length), s.subarray(0, 2)])));
});

test('inflate: dictionary (FDICT) stream rejected', async () => {
  const s = deflateSync(data, { level: 6, dictionary: Buffer.from('hello physical') });
  assert.ok(s[1] & 0x20, 'fixture really sets FDICT');
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length), s])));
});

test('inflate: concatenated streams rejected', async () => {
  const half = data.subarray(0, 100);
  const rest = data.subarray(100);
  const s = Buffer.concat([z(half), z(rest)]);
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length), s])));
});

test('inflate: trailing bytes rejected', async () => {
  for (const tail of [Buffer.from([0]), Buffer.from('garbage')]) {
    await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length), z(data), tail])));
  }
});

test('runtime evidence: rejectGarbageAfterEnd is honored by this Node', async () => {
  const withTail = Buffer.concat([z(data), Buffer.from([1, 2, 3])]);
  const run = (opts) => new Promise((res, rej) => inflate(withTail, opts, (e, r) => (e ? rej(e) : res(r))));
  assert.ok((await run({})).equals(data), 'permissive by default (option is what rejects)');
  await assert.rejects(run({ rejectGarbageAfterEnd: true }));
});

test('inflate: output bomb with small declared cap rejected', async () => {
  const bomb = z(Buffer.alloc(1_000_000, 0x41));
  assert.ok(bomb.length < 2000);
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(100), bomb])));
});

test('inflate: output length must equal declaration (shorter and larger)', async () => {
  const s = z(data);
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length + 1), s]))); // declared bigger
  await inflateCorrupt(parseEnvelope(Buffer.concat([snapHeader(data.length - 1), s]))); // declared smaller
  await inflateCorrupt(parseEnvelope(Buffer.concat([deltaHeader(3, data.length + 10), s])));
  await inflateCorrupt(parseEnvelope(Buffer.concat([deltaHeader(3, data.length - 10), s])));
});

test('inflate: invalid stream bytes sanitized to corrupt without cause', async () => {
  const h = parseEnvelope(Buffer.concat([snapHeader(20), Buffer.alloc(30, 0xff)]));
  await assert.rejects(inflatePayload(h), (e) => isCorrupt(e) && e.message === 'Text versioning stored data is corrupt.');
});

test('two valid compressed streams of same logical bytes decode identically', async () => {
  const a = Buffer.concat([snapHeader(data.length), deflateSync(data, { level: 1 })]);
  const b = Buffer.concat([snapHeader(data.length), deflateSync(data, { level: 9, memLevel: 9 })]);
  assert.ok(!a.equals(b));
  const [da, db] = [await inflatePayload(parseEnvelope(a)), await inflatePayload(parseEnvelope(b))];
  assert.ok(da.equals(db));
  const id = (x) => createHash('sha256').update(x).digest('hex');
  assert.equal(id(da), id(data));
  assert.equal(id(db), id(data));
});
