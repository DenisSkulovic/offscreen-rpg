import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import zlib from 'node:zlib';
import { calculateDigest } from './content.rules.js';
import { CodecBusyError, CorruptContentError } from './encoding.errors.js';
import type { Frame } from './frame.types.js';
import { TextEncodingService } from './text-encoding.service.js';
import { prose } from '../../test/fixtures/prose.js';

/** The default admission with a threshold small enough to meter short texts. */
const threshold = 1_000;
const limits = { thresholdBytes: threshold, permits: 4, maxWaiters: 64 };
const encoding = new TextEncodingService(limits);
const encodeFull = (text: string) => encoding.encodeFull(text);
const encodeDelta = (text: string, baseText: string) =>
  encoding.encodeDelta(text, baseText);
const decodeChain = (frames: readonly Frame[], digest: string) =>
  encoding.decodeChain(frames, digest);
const decodeFrom = (
  baseText: string,
  frames: readonly Frame[],
  digest: string,
) => encoding.decodeFrom(baseText, frames, digest);

const corrupt = (e: unknown) => e instanceof CorruptContentError;
const corruptFor = (reason: string) => (e: unknown) =>
  e instanceof CorruptContentError &&
  e.message === `corrupt content: ${reason}`;

test('TV-1 TV-6 TV-7 TV-8 TV-9 TV-49 round trip raw, zstd and a 3-step chain, plus decodeFrom', async () => {
  const tiny = 'a';
  const f0 = await encodeFull(tiny);
  assert.equal(f0.encoding, 'raw');
  assert.equal(await decodeChain([f0], calculateDigest(tiny)), tiny);
  const empty = await encodeFull('');
  assert.equal(await decodeChain([empty], calculateDigest('')), '');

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
  assert.equal(await decodeChain([root], calculateDigest(t0)), t0);
  assert.equal(await decodeChain([root, d1, d2, d3], calculateDigest(t3)), t3);
  assert.equal(await decodeFrom(t1, [d2, d3], calculateDigest(t3)), t3);
  assert.equal(await decodeFrom(t3, [], calculateDigest(t3)), t3);
});

test('TV-3 TV-46 TV-47 TV-48 compressed payloads are plain zstd frames a standard decoder reads', async () => {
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

test('TV-21 a frame that needs a window above 128 MiB fails as corrupt', async () => {
  const text = prose(20_000);
  // A streamed frame records its window in the header instead of the content size.
  const payload = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const stream = zlib.createZstdCompress({
      params: { [zlib.constants.ZSTD_c_windowLog]: 28 },
    });
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    stream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', reject);
    stream.end(Buffer.from(text));
  });
  await assert.rejects(
    decodeChain([{ encoding: 'zstd', payload }], calculateDigest(text)),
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
  const frame = (name: Frame['encoding'], base64: string): Frame => ({
    encoding: name,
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
  assert.equal(
    await decodeChain([frame('raw', 'b2s=')], calculateDigest('ok')),
    'ok',
  );
});

test('TV-5 TV-10 TV-17 TV-20 TV-80 negatives: flipped byte, wrong digest, delta-first, lone surrogate, bad payload', async () => {
  const t0 = prose(20_000);
  const t1 = `${t0}!`;
  const root = await encodeFull(t0);
  const delta = await encodeDelta(t1, t0);
  const flipped = Buffer.from(root.payload);
  const middle = flipped.length >> 1;
  flipped.writeUInt8(flipped.readUInt8(middle) ^ 0xff, middle);
  await assert.rejects(
    decodeChain([{ encoding: 'zstd', payload: flipped }], calculateDigest(t0)),
    corrupt,
  );
  await assert.rejects(
    decodeChain([root], calculateDigest(t1)),
    corruptFor('digest mismatch'),
  );
  await assert.rejects(
    decodeChain([delta, root], calculateDigest(t0)),
    corruptFor('delta frame has no base'),
  );
  await assert.rejects(
    decodeChain(
      [{ encoding: 'zstd', payload: Buffer.alloc(0) }],
      calculateDigest(t0),
    ),
    corrupt,
  );
  await assert.rejects(
    decodeChain([], calculateDigest(t0)),
    corruptFor('no frames'),
  );
  await assert.rejects(
    decodeChain(
      [root, { encoding: 'zstd-delta', payload: Buffer.from('junk') }],
      calculateDigest(t1),
    ),
    corruptFor('frame does not decode'),
  );
  await assert.rejects(encodeFull('a\ud800b'), RangeError);
  await assert.rejects(encodeDelta('ok', 'a\ud800b'), RangeError);
});

test('TV-5 TV-20 a delta text or a decodeFrom base that is not well-formed or over the limit is refused', async () => {
  const over = 'x'.repeat(8_388_609);
  await assert.rejects(encodeDelta('a\ud800b', 'ok'), RangeError);
  await assert.rejects(encodeFull(over), RangeError);
  await assert.rejects(encodeDelta('ok', over), RangeError);
  for (const baseText of ['a\ud800b', over]) {
    await assert.rejects(
      decodeFrom(baseText, [], calculateDigest('ok')),
      RangeError,
    );
  }
});

test('TV-10 a payload that is not a Buffer, or a result over the text limit, fails as corrupt', async () => {
  const digest = calculateDigest('x');
  await assert.rejects(
    decodeChain(
      [
        Object.assign(
          { encoding: 'raw' as const, payload: Buffer.alloc(0) },
          { payload: 'x' },
        ),
      ],
      digest,
    ),
    corrupt,
  );
  await assert.rejects(
    decodeChain(
      [{ encoding: 'raw', payload: Buffer.alloc(8_388_609, 0x61) }],
      digest,
    ),
    corruptFor('decoded text over cap'),
  );
});

test('TV-20 a small compressed frame that expands over the text limit is stopped while it decodes', async () => {
  const text = 'a'.repeat(8_388_609);
  await assert.rejects(
    decodeChain(
      [{ encoding: 'zstd', payload: zlib.zstdCompressSync(text) }],
      calculateDigest('a'),
    ),
    corruptFor('frame does not decode'),
  );
});

test('TV-13 TV-14 four calls hold a permit, 64 wait, the next is refused and small ones never queue', async () => {
  const limited = new TextEncodingService({
    thresholdBytes: 10,
    permits: 4,
    maxWaiters: 64,
  });
  const jobs = Array.from({ length: 68 }, () =>
    limited.encodeFull('x'.repeat(11)),
  );
  assert.equal(limited.waiting, 64);
  await assert.rejects(limited.encodeFull('y'.repeat(11)), CodecBusyError);
  // At or under the threshold never queues.
  await limited.encodeFull('small');
  await limited.encodeFull('x'.repeat(10));
  await Promise.all(jobs);
  assert.equal(limited.waiting, 0);
  await limited.encodeFull('z'.repeat(11));
});

test('TV-14 the permits and the queue length given are the ones applied', async () => {
  const one = new TextEncodingService({
    thresholdBytes: 0,
    permits: 1,
    maxWaiters: 1,
  });
  const held = one.encodeFull('a');
  assert.equal(one.waiting, 0);
  const queued = one.encodeFull('b');
  assert.equal(one.waiting, 1);
  await assert.rejects(one.encodeFull('c'), CodecBusyError);
  await Promise.all([held, queued]);
});

// ---- admission: these share one limiter, so each drains what it starts ---------------------------

const BOUND = 68; // 4 permits + 64 waiters
const large = (fill: string) => fill.repeat(threshold + 1);
const compressible = large('a');

async function burst<T>(count: number, call: (i: number) => Promise<T>) {
  const settled = await Promise.allSettled(
    Array.from({ length: count }, (_, i) => call(i)),
  );
  const rejected = settled.flatMap((r) =>
    r.status === 'rejected' ? [r.reason as unknown] : [],
  );
  return {
    accepted: count - rejected.length,
    busy: rejected.filter((e) => e instanceof CodecBusyError).length,
    corrupt: rejected.filter(corrupt).length,
    values: settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
  };
}

test('TV-13 TV-14 TV-52 compressible reconstructions are metered: 68 admitted, 4 refused, then again', async () => {
  // A large text in a small payload, then, after the drain, a small text: neither size matters.
  for (const [round, text] of [
    ['first', compressible],
    ['after drain', prose(500)],
  ] as const) {
    const frame = await encodeFull(text);
    assert.equal(frame.encoding, 'zstd');
    assert.ok(
      frame.payload.length < threshold,
      `payload ${String(frame.payload.length)}`,
    );
    const digest = calculateDigest(text);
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
  const digest = calculateDigest(t2);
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
  const junk: Frame = { encoding: 'zstd', payload: Buffer.from('junk') };
  const cases = [
    () => decodeChain([junk], calculateDigest(text)),
    () => decodeChain([root], calculateDigest(`${text}!`)),
    () =>
      decodeChain(
        [{ encoding: 'zstd', payload: Buffer.alloc(0) }],
        calculateDigest(text),
      ),
    () =>
      decodeChain(
        [Object.assign({ ...root }, { encoding: 'lz4' })],
        calculateDigest(text),
      ),
    () =>
      decodeChain(
        [root, { encoding: 'zstd-delta', payload: junk.payload }],
        calculateDigest(text),
      ),
  ];
  const out = await burst(BOUND, (i) => {
    const call = cases[i % cases.length];
    assert.ok(call);
    return call();
  });
  assert.deepEqual([out.accepted, out.busy, out.corrupt], [0, 0, BOUND]);
  // A leaked permit would admit one call fewer; a full burst proves all four returned.
  const digest = calculateDigest(text);
  const after = await burst(BOUND + 4, () => decodeChain([root], digest));
  assert.deepEqual([after.accepted, after.busy], [BOUND, 4]);
});

test('TV-13 TV-14 encodes and decodes share one budget', async () => {
  const frame = await encodeFull(compressible);
  const b = large('b');
  const c = large('c');
  const d = large('d');
  const e = large('e');
  const [compressed, plain] = [
    calculateDigest(compressible),
    calculateDigest(e),
  ];
  const decode = () => decodeChain([frame], compressed);
  const calls: (() => Promise<unknown>)[] = [
    () => encodeFull(b),
    decode,
    () => encodeDelta(c, d),
    () => decodeFrom(e, [], plain),
  ];
  // Each kind is among the admitted and, once decodes fill the budget, among the refused.
  const out = await burst(BOUND + 4, (i) => {
    const call = i < 4 || i >= BOUND ? calls[i % calls.length] : decode;
    assert.ok(call);
    return call();
  });
  assert.deepEqual([out.accepted, out.busy], [BOUND, 4]);
});

test('TV-13 TV-15 TV-51 TV-52 large raw inputs are metered; small raw and small encodes are not', async () => {
  const text = large('r');
  const raw: Frame = { encoding: 'raw', payload: Buffer.from(text) };
  const digest = calculateDigest(text);
  const big = await burst(BOUND + 4, () => decodeChain([raw], digest));
  assert.deepEqual([big.accepted, big.busy], [BOUND, 4]);
  const small: Frame = { encoding: 'raw', payload: Buffer.from('tiny') };
  const free = await burst(BOUND * 2, (i): Promise<unknown> =>
    i % 2 ? decodeChain([small], calculateDigest('tiny')) : encodeFull('tiny'),
  );
  assert.deepEqual([free.accepted, free.busy], [BOUND * 2, 0]);
});

test('TV-13 TV-51 a delta is metered when either its text or its base exceeds the threshold', async () => {
  const over = large('o');
  for (const [text, baseText] of [
    [over, 'base'],
    ['text', over],
  ] as const) {
    const out = await burst(BOUND + 4, () => encodeDelta(text, baseText));
    assert.deepEqual([out.accepted, out.busy], [BOUND, 4]);
  }
});
