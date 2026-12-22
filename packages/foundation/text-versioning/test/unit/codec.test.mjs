import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { setImmediate } from 'node:timers';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import {
  CHAIN_POLICY,
  CodecBusyError,
  CorruptContentError,
  MAX_TEXT_BYTES,
  acceptDelta,
  decodeChain,
  decodeFrom,
  deltaAllowed,
  digestOf,
  encodeDelta,
  encodeFull,
} from '../../dist/index.js';
import { Admission } from '../../dist/admission.js';

const prose = (n, seed = 1) => {
  let s = seed,
    out = '';
  while (out.length < n) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out += `word${s % 5000} `;
  }
  return out.slice(0, n);
};
const corrupt = (e) => e instanceof CorruptContentError;

test('TV-1 TV-6 TV-7 TV-8 TV-9 round trip raw, zstd and a 3-step chain, plus decodeFrom', async () => {
  const tiny = 'a';
  const f0 = await encodeFull(tiny);
  assert.equal(f0.encoding, 'raw');
  assert.equal(await decodeChain([f0], digestOf(tiny)), tiny);
  const empty = await encodeFull('');
  assert.equal(await decodeChain([empty], digestOf('')), '');

  const t0 = prose(50_000);
  const t1 = t0.replace('word', 'WORD');
  const t2 = `${t1} tail ✓`;
  const t3 = t2.slice(100);
  const root = await encodeFull(t0);
  assert.equal(root.encoding, 'zstd');
  const d1 = await encodeDelta(t1, t0);
  assert.equal(d1.encoding, 'zstd-delta');
  const d2 = await encodeDelta(t2, t1);
  const d3 = await encodeDelta(t3, t2);
  assert.equal(await decodeChain([root], digestOf(t0)), t0);
  assert.equal(await decodeChain([root, d1, d2, d3], digestOf(t3)), t3);
  assert.equal(await decodeFrom(t1, [d2, d3], digestOf(t3)), t3);
  assert.equal(await decodeFrom(t3, [], digestOf(t3)), t3);
});

test('TV-20 TV-22 8 MiB text with a 200-character edit gives a delta under 4 KiB', async () => {
  const base = prose(MAX_TEXT_BYTES);
  const text =
    base.slice(0, 4_000_000) + 'E'.repeat(200) + base.slice(4_000_200);
  assert.equal(Buffer.byteLength(text), MAX_TEXT_BYTES);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 4096, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], digestOf(text)), text);
});

test('TV-22 8 MiB high-entropy text with a small edit still gives a small delta', async () => {
  // Random base64url tokens: the match tables must index the whole dictionary.
  const base = randomBytes(MAX_TEXT_BYTES * 0.75)
    .toString('base64url')
    .replace(/(.{7})./gu, '$1 ')
    .slice(0, -16);
  const text = base.slice(0, 4_000_000) + ' EDITED ' + base.slice(4_000_000);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 65536, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], digestOf(text)), text);
});

test('TV-16 CommonJS require() of the built entry round-trips a delta chain', async () => {
  const require = createRequire(import.meta.url);
  const cjs = require('../../dist/index.js');
  const t0 = prose(20_000),
    t1 = `${t0} more`;
  const root = await cjs.encodeFull(t0);
  const delta = await cjs.encodeDelta(t1, t0);
  assert.equal(await cjs.decodeChain([root, delta], cjs.digestOf(t1)), t1);
});

test('TV-2 TV-3 compressed payloads are plain zstd frames a standard decoder reads', async () => {
  const t0 = prose(20_000);
  const t1 = `${t0} more`;
  const full = await encodeFull(t0);
  const delta = await encodeDelta(t1, t0);
  const params = { [zlib.constants.ZSTD_d_windowLogMax]: 27 };
  assert.equal(
    zlib.zstdDecompressSync(full.payload, { params }).toString(),
    t0,
  );
  const dictionary = Buffer.from(t0);
  assert.equal(
    zlib.zstdDecompressSync(delta.payload, { params, dictionary }).toString(),
    t1,
  );
});

test('TV-4 the digest is the lowercase hex SHA-256 of the UTF-8 bytes', () => {
  const text = 'tail ✓ é';
  const expected = createHash('sha256')
    .update(Buffer.from(text, 'utf8'))
    .digest('hex');
  assert.equal(digestOf(text), expected);
  assert.match(digestOf(text), /^[0-9a-f]{64}$/);
});

test('TV-21 a frame that needs a window above 128 MiB fails as corrupt', async () => {
  const text = prose(20_000);
  // A streamed frame records its window in the header instead of the content size.
  const payload = await new Promise((resolve, reject) => {
    const chunks = [];
    const stream = zlib.createZstdCompress({
      params: { [zlib.constants.ZSTD_c_windowLog]: 28 },
    });
    stream.on('data', (chunk) => chunks.push(chunk));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.on('error', reject);
    stream.end(Buffer.from(text));
  });
  await assert.rejects(
    decodeChain([{ encoding: 'zstd', payload }], digestOf(text)),
    corrupt,
  );
});

test('TV-23 decoded bytes that are not well-formed UTF-8 fail as corrupt even with a matching digest', async () => {
  for (const bytes of [
    Buffer.from([0x61, 0xff]),
    Buffer.from([0xed, 0xa0, 0x80]),
  ]) {
    const digest = createHash('sha256').update(bytes).digest('hex');
    await assert.rejects(
      decodeChain([{ encoding: 'raw', payload: bytes }], digest),
      corrupt,
    );
  }
});

test('TV-19 TV-24 frames stored by an earlier build still decode', async () => {
  // Written once and never regenerated: a failure means stored content became unreadable.
  const t0 = 'The lighthouse keeper wrote the same line every night. '.repeat(
    4,
  );
  const t1 = t0.replace('every night', 'every stormy night');
  const frame = (encoding, base64) => ({
    encoding,
    payload: Buffer.from(base64, 'base64'),
  });
  const root = frame(
    'zstd',
    'KLUv/QBYBQIAdANUaGUgbGlnaHRob3VzZSBrZWVwZXIgd3JvdGUgdGhlIHNhbWUgbGluZSBldmVyeSBuaWdodC4gAQAn0pSCAg==',
  );
  const delta = frame('zstd-delta', 'KLUv/QA4jQAAKHN0b3JtAwADCTQ8pJqOVBA=');
  assert.equal(
    await decodeChain(
      [root],
      '013bd1133cd9b879f86933e9656b5bbfe663e78689fa630a221a18062c234787',
    ),
    t0,
  );
  assert.equal(
    await decodeChain(
      [root, delta],
      '095761d8bcad5e960da05873842aa383d0b3b0d72edeed0629602bf9b8f55b68',
    ),
    t1,
  );
  assert.equal(await decodeChain([frame('raw', 'b2s=')], digestOf('ok')), 'ok');
});

test('TV-11 deltaAllowed boundary table', () => {
  const b = (o) => ({ depth: 0, chainBytes: 0, liveDependents: 0, ...o });
  assert.equal(deltaAllowed(b({ depth: 31 }), 100), true);
  assert.equal(deltaAllowed(b({ depth: 32 }), 100), false);
  assert.equal(deltaAllowed(b({ liveDependents: 15 }), 100), true);
  assert.equal(deltaAllowed(b({ liveDependents: 16 }), 100), false);
  const lim = CHAIN_POLICY.maxReconstructionBytes;
  assert.equal(deltaAllowed(b({ depth: 3 }), lim / 5), true);
  assert.equal(deltaAllowed(b({ depth: 3 }), lim / 5 + 1), false);
  assert.equal(deltaAllowed(b({ depth: 14 }), MAX_TEXT_BYTES), true);
  assert.equal(deltaAllowed(b({ depth: 15 }), MAX_TEXT_BYTES), false);
  assert.equal(
    deltaAllowed(b(), 100, { ...CHAIN_POLICY, maxDependents: 0 }),
    false,
  );
});

test('TV-12 acceptDelta boundary table', () => {
  const base = { depth: 1, chainBytes: 100, liveDependents: 0 };
  assert.equal(acceptDelta(base, 1000, 1900), false); // chain 2000 ok but not small, no full size
  assert.equal(acceptDelta(base, 1000, 1900, 1901), true);
  assert.equal(acceptDelta(base, 1000, 1901, 5000), false); // chain 2001 > 2000
  assert.equal(acceptDelta(base, 1000, 249), true); // < quarter
  assert.equal(acceptDelta(base, 1000, 250), false); // not < quarter, no full size
  assert.equal(acceptDelta(base, 1000, 250, 251), true);
  assert.equal(acceptDelta(base, 1000, 250, 250), false);
});

test('TV-5 TV-10 TV-17 TV-20 negatives: flipped byte, wrong digest, delta-first, lone surrogate, bad payload', async () => {
  const t0 = prose(20_000),
    t1 = `${t0}!`;
  const root = await encodeFull(t0);
  const delta = await encodeDelta(t1, t0);
  const flipped = Buffer.from(root.payload);
  flipped[flipped.length >> 1] ^= 0xff;
  await assert.rejects(
    decodeChain([{ encoding: 'zstd', payload: flipped }], digestOf(t0)),
    corrupt,
  );
  await assert.rejects(decodeChain([root], digestOf(t1)), corrupt);
  await assert.rejects(decodeChain([delta, root], digestOf(t0)), corrupt);
  await assert.rejects(
    decodeChain([{ encoding: 'zstd', payload: Buffer.alloc(0) }], digestOf(t0)),
    corrupt,
  );
  await assert.rejects(decodeChain([], digestOf(t0)), corrupt);
  await assert.rejects(
    decodeChain(
      [root, { encoding: 'zstd-delta', payload: Buffer.from('junk') }],
      digestOf(t1),
    ),
    corrupt,
  );
  assert.throws(() => digestOf('a\ud800b'), RangeError);
  await assert.rejects(encodeFull('a\ud800b'), RangeError);
  await assert.rejects(encodeDelta('ok', 'a\ud800b'), RangeError);
  assert.throws(() => digestOf('x'.repeat(MAX_TEXT_BYTES + 1)), RangeError);
});

test('TV-10 a payload that is not a Buffer, or a result over the text limit, fails as corrupt', async () => {
  const digest = digestOf('x');
  await assert.rejects(
    decodeChain([{ encoding: 'raw', payload: 'x' }], digest),
    corrupt,
  );
  await assert.rejects(
    decodeChain(
      [{ encoding: 'raw', payload: Buffer.alloc(MAX_TEXT_BYTES + 1, 0x61) }],
      digest,
    ),
    corrupt,
  );
});

// Implementation test of the limiter itself; the module-level statements are proven below.
test('admission: the 65th waiter gets CodecBusyError and permits recycle', async () => {
  const gate = Admission;
  const adm = new gate({ thresholdBytes: 10, permits: 4, maxWaiters: 64 });
  let open;
  const hold = new Promise((r) => {
    open = r;
  });
  const jobs = Array.from({ length: 68 }, () =>
    adm.run(11, () => hold.then(() => 'ok')),
  );
  await new Promise((r) => setImmediate(r));
  assert.equal(adm.waiting, 64);
  await assert.rejects(
    adm.run(11, async () => 'x'),
    (e) => e instanceof CodecBusyError,
  );
  assert.equal(await adm.run(10, async () => 'small'), 'small'); // under threshold never queues
  open();
  assert.deepEqual(new Set(await Promise.all(jobs)), new Set(['ok']));
  assert.equal(adm.waiting, 0);
  assert.equal(await adm.run(11, async () => 'again'), 'again');
});

// ---- module admission: these share the codec's one limiter, so each drains what it starts -------

const BOUND = 68; // 4 permits + 64 waiters
const large = (fill) => fill.repeat(1_048_576 + 1);
const compressible = large('a');

async function burst(count, call) {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, (_, i) => call(i)),
  );
  const rejected = settled
    .filter((r) => r.status === 'rejected')
    .map((r) => r.reason);
  return {
    accepted: count - rejected.length,
    busy: rejected.filter((e) => e instanceof CodecBusyError).length,
    corrupt: rejected.filter(corrupt).length,
    values: settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  };
}

test('TV-13 TV-14 compressible reconstructions are metered: 68 admitted, 4 refused, then again', async () => {
  // A large text in a small payload, then, after the drain, a small text: neither size matters.
  for (const [round, text] of [
    ['first', compressible],
    ['after drain', prose(2_000)],
  ]) {
    const frame = await encodeFull(text);
    assert.equal(frame.encoding, 'zstd');
    assert.ok(
      frame.payload.length < 1_048_576,
      `payload ${frame.payload.length}`,
    );
    const digest = digestOf(text);
    const out = await burst(BOUND + 4, () => decodeChain([frame], digest));
    assert.deepEqual([out.accepted, out.busy], [BOUND, 4], round);
    assert.ok(
      out.values.every((value) => value === text),
      round,
    );
  }
});

test('TV-13 TV-14 multi-frame chains take one permit each and do not deadlock when saturated', async () => {
  const t0 = prose(2_000);
  const t1 = `${t0}1`;
  const t2 = `${t1}2`;
  const chain = [
    await encodeFull(t0),
    await encodeDelta(t1, t0),
    await encodeDelta(t2, t1),
  ];
  const digest = digestOf(t2);
  const whole = await burst(BOUND + 4, () => decodeChain(chain, digest));
  assert.deepEqual([whole.accepted, whole.busy], [BOUND, 4]);
  assert.ok(whole.values.every((text) => text === t2));
  const tail = await burst(BOUND + 4, () =>
    decodeFrom(t0, chain.slice(1), digest),
  );
  assert.deepEqual([tail.accepted, tail.busy], [BOUND, 4]);
});

test('TV-10 TV-13 failed reconstructions release their permit and stay CorruptContentError', async () => {
  const text = prose(2_000);
  const root = await encodeFull(text);
  const junk = { encoding: 'zstd', payload: Buffer.from('junk') };
  const cases = [
    () => decodeChain([junk], digestOf(text)),
    () => decodeChain([root], digestOf(`${text}!`)),
    () =>
      decodeChain(
        [{ encoding: 'zstd', payload: Buffer.alloc(0) }],
        digestOf(text),
      ),
    () =>
      decodeChain([{ encoding: 'lz4', payload: root.payload }], digestOf(text)),
    () =>
      decodeChain(
        [root, { encoding: 'zstd-delta', payload: junk.payload }],
        digestOf(text),
      ),
  ];
  const out = await burst(BOUND, (i) => cases[i % cases.length]());
  assert.deepEqual([out.accepted, out.busy, out.corrupt], [0, 0, BOUND]);
  // A leaked permit would admit one call fewer; a full burst proves all four returned.
  const digest = digestOf(text);
  const after = await burst(BOUND + 4, () => decodeChain([root], digest));
  assert.deepEqual([after.accepted, after.busy], [BOUND, 4]);
});

test('TV-13 TV-14 encodes and decodes share one budget', async () => {
  const frame = await encodeFull(compressible);
  const [b, c, d, e] = ['b', 'c', 'd', 'e'].map(large);
  const [compressed, plain] = [digestOf(compressible), digestOf(e)];
  const decode = () => decodeChain([frame], compressed);
  const calls = [
    () => encodeFull(b),
    decode,
    () => encodeDelta(c, d),
    () => decodeFrom(e, [], plain),
  ];
  // Each kind is among the admitted and, once decodes fill the budget, among the refused.
  const out = await burst(BOUND + 4, (i) =>
    (i < 4 || i >= BOUND ? calls[i % calls.length] : decode)(),
  );
  assert.deepEqual([out.accepted, out.busy], [BOUND, 4]);
});

test('TV-13 TV-15 large raw inputs are metered; small raw and small encodes are not', async () => {
  const text = large('r');
  const raw = { encoding: 'raw', payload: Buffer.from(text) };
  const digest = digestOf(text);
  const big = await burst(BOUND + 4, () => decodeChain([raw], digest));
  assert.deepEqual([big.accepted, big.busy], [BOUND, 4]);
  const small = { encoding: 'raw', payload: Buffer.from('tiny') };
  const free = await burst(BOUND * 2, (i) =>
    i % 2 ? decodeChain([small], digestOf('tiny')) : encodeFull('tiny'),
  );
  assert.deepEqual([free.accepted, free.busy], [BOUND * 2, 0]);
});
