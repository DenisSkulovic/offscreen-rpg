import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { setImmediate } from 'node:timers';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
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

test('round trip raw, zstd and a 3-step chain, plus decodeFrom', async () => {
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
  const d2 = await encodeDelta(t2, t1);
  const d3 = await encodeDelta(t3, t2);
  assert.equal(await decodeChain([root], digestOf(t0)), t0);
  assert.equal(await decodeChain([root, d1, d2, d3], digestOf(t3)), t3);
  assert.equal(await decodeFrom(t1, [d2, d3], digestOf(t3)), t3);
  assert.equal(await decodeFrom(t3, [], digestOf(t3)), t3);
});

test('8 MiB text with a 200-character edit gives a delta under 4 KiB', async () => {
  const base = prose(MAX_TEXT_BYTES);
  const text =
    base.slice(0, 4_000_000) + 'E'.repeat(200) + base.slice(4_000_200);
  assert.equal(Buffer.byteLength(text), MAX_TEXT_BYTES);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 4096, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], digestOf(text)), text);
});

test('8 MiB high-entropy text with a small edit still gives a small delta', async () => {
  // Random base64url tokens: the match tables must index the whole dictionary.
  const tokens = [];
  for (let i = 0; i < 1_100_000; i++)
    tokens.push(randomBytes(6).toString('base64url').slice(0, 7));
  const base = tokens.join(' ').slice(0, MAX_TEXT_BYTES - 16);
  const text = base.slice(0, 4_000_000) + ' EDITED ' + base.slice(4_000_000);
  const delta = await encodeDelta(text, base);
  assert.ok(delta.payload.length < 65536, `delta ${delta.payload.length}`);
  assert.equal(await decodeFrom(base, [delta], digestOf(text)), text);
});

test('CommonJS require() of the built entry round-trips a delta chain', async () => {
  const require = createRequire(import.meta.url);
  const cjs = require('../../dist/index.js');
  const t0 = prose(20_000),
    t1 = `${t0} more`;
  const root = await cjs.encodeFull(t0);
  const delta = await cjs.encodeDelta(t1, t0);
  assert.equal(await cjs.decodeChain([root, delta], cjs.digestOf(t1)), t1);
});

test('deltaAllowed boundary table', () => {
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

test('acceptDelta boundary table', () => {
  const base = { depth: 1, chainBytes: 100, liveDependents: 0 };
  assert.equal(acceptDelta(base, 1000, 1900), false); // chain 2000 ok but not small, no full size
  assert.equal(acceptDelta(base, 1000, 1900, 1901), true);
  assert.equal(acceptDelta(base, 1000, 1901, 5000), false); // chain 2001 > 2000
  assert.equal(acceptDelta(base, 1000, 249), true); // < quarter
  assert.equal(acceptDelta(base, 1000, 250), false); // not < quarter, no full size
  assert.equal(acceptDelta(base, 1000, 250, 251), true);
  assert.equal(acceptDelta(base, 1000, 250, 250), false);
});

test('negatives: flipped byte, wrong digest, delta-first, lone surrogate, bad payload', async () => {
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
