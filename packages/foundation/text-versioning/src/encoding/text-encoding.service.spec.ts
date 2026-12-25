import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

import { expect, test } from 'vitest';

import { burst } from '../../test/fixtures/burst.js';
import { EARLIER_STORED } from '../../test/fixtures/earlier-frames.js';
import { must } from '../../test/fixtures/must.js';
import { prose } from '../../test/fixtures/prose.js';
import {
  CORRUPT_CHAINS,
  EDITED,
  REFUSED_CALLS,
  STORY,
} from '../../test/fixtures/refused-texts.js';
import { compressStreamed } from '../../test/fixtures/streamed-frame.js';
import { calculateDigest } from './content.rules.js';
import { CodecBusyError, CorruptContentError } from './encoding.errors.js';
import type { AdmissionLimits, Frame } from './frame.types.js';
import { TextEncodingService } from './text-encoding.service.js';

/** The default admission with a threshold small enough to meter short texts. */
const THRESHOLD = 1000;
const BOUND = 68; // 4 permits + 64 waiters
const JUNK = Buffer.from('junk');

function setup(limits: Partial<AdmissionLimits> = {}) {
  return {
    textEncodingService: new TextEncodingService({
      thresholdBytes: THRESHOLD,
      permits: 4,
      maxWaiters: 64,
      ...limits,
    }),
  };
}

function large(fill: string): string {
  return fill.repeat(THRESHOLD + 1);
}

function corrupt(reason: string) {
  return {
    name: 'CorruptContentError',
    message: `corrupt content: ${reason}`,
  };
}

test.each([
  { stored: 'one byte', text: 'a', encoding: 'raw' },
  { stored: 'the empty text', text: '', encoding: 'raw' },
  { stored: 'long prose', text: prose(50_000), encoding: 'zstd' },
])(
  'TV-1 TV-6 TV-49 $stored is encoded as $encoding and decodes to itself',
  async ({ text, encoding }) => {
    const { textEncodingService } = setup();

    const frame = await textEncodingService.encodeFull(text);

    expect(frame.encoding).toBe(encoding);
    await expect(
      textEncodingService.decodeChain([frame], calculateDigest(text)),
    ).resolves.toBe(text);
  },
);

test('TV-7 TV-8 TV-9 a 3-step chain decodes whole, and from any ancestor', async () => {
  const { textEncodingService } = setup();
  const t0 = prose(50_000);
  const t1 = t0.replace('word', 'WORD');
  const t2 = `${t1} tail ✓`;
  const t3 = t2.slice(100);
  const root = await textEncodingService.encodeFull(t0);
  const d1 = await textEncodingService.encodeDelta(t1, t0);
  const d2 = await textEncodingService.encodeDelta(t2, t1);
  const d3 = await textEncodingService.encodeDelta(t3, t2);
  const digest = calculateDigest(t3);

  const whole = await textEncodingService.decodeChain(
    [root, d1, d2, d3],
    digest,
  );

  expect(d1.encoding).toBe('zstd-delta');
  expect(whole).toBe(t3);
  await expect(
    textEncodingService.decodeFrom(t1, [d2, d3], digest),
  ).resolves.toBe(t3);
  await expect(textEncodingService.decodeFrom(t3, [], digest)).resolves.toBe(
    t3,
  );
});

test('TV-3 TV-46 TV-47 TV-48 compressed payloads are plain zstd frames a standard decoder reads', async () => {
  const { textEncodingService } = setup();
  const t0 = prose(20_000);
  const t1 = `${t0} more`;
  const params = { [zlib.constants.ZSTD_d_windowLogMax]: 27 };

  const full = await textEncodingService.encodeFull(t0);
  const delta = await textEncodingService.encodeDelta(t1, t0);

  const dictionary = Buffer.from(t0);
  expect(
    zlib.zstdDecompressSync(full.payload, { params }).toString(),
  ).toStrictEqual(t0);
  expect(
    zlib.zstdDecompressSync(delta.payload, { params, dictionary }).toString(),
  ).toStrictEqual(t1);
});

test('TV-21 a frame that needs a window above 128 MiB fails as corrupt', async () => {
  const { textEncodingService } = setup();
  const text = prose(20_000);
  const payload = await compressStreamed(text, 28);

  const decoded = textEncodingService.decodeChain(
    [{ encoding: 'zstd', payload }],
    calculateDigest(text),
  );

  await expect(decoded).rejects.toMatchObject(corrupt('frame does not decode'));
});

test.each([
  { fault: 'a byte no UTF-8 has', bytes: Buffer.from([0x61, 0xff]) },
  { fault: 'a surrogate', bytes: Buffer.from([0xed, 0xa0, 0x80]) },
])(
  'TV-23 decoded bytes with $fault fail as corrupt even with a matching digest',
  async ({ bytes }) => {
    const { textEncodingService } = setup();
    const digest = createHash('sha256').update(bytes).digest('hex');

    const decoded = textEncodingService.decodeChain(
      [{ encoding: 'raw', payload: bytes }],
      digest,
    );

    await expect(decoded).rejects.toMatchObject(
      corrupt('decoded bytes are not UTF-8'),
    );
  },
);

test.each(EARLIER_STORED)(
  'TV-19 TV-24 $stored stored by an earlier build still decodes',
  async ({ frames, digest, text }) => {
    const { textEncodingService } = setup();

    const decoded = await textEncodingService.decodeChain(frames, digest);

    expect(decoded).toBe(text);
  },
);

test('TV-10 TV-17 a frame with a flipped byte fails as corrupt', async () => {
  const { textEncodingService } = setup();
  const text = prose(20_000);
  const root = await textEncodingService.encodeFull(text);
  const flipped = Buffer.from(root.payload);
  const middle = flipped.length >> 1;
  flipped.writeUInt8(flipped.readUInt8(middle) ^ 0xff, middle);

  const decoded = textEncodingService.decodeChain(
    [{ encoding: 'zstd', payload: flipped }],
    calculateDigest(text),
  );

  await expect(decoded).rejects.toBeInstanceOf(CorruptContentError);
});

test.each(CORRUPT_CHAINS)(
  'TV-5 TV-10 TV-80 a chain with $fault fails as corrupt',
  async ({ chain, text, reason }) => {
    const { textEncodingService } = setup();
    const root = await textEncodingService.encodeFull(STORY);
    const delta = await textEncodingService.encodeDelta(EDITED, STORY);

    const decoded = textEncodingService.decodeChain(
      chain(root, delta),
      calculateDigest(text),
    );

    await expect(decoded).rejects.toMatchObject(corrupt(reason));
  },
);

test.each(REFUSED_CALLS)('TV-5 TV-20 $input is refused', async ({ call }) => {
  const { textEncodingService } = setup();

  const refused = call(textEncodingService);

  await expect(refused).rejects.toThrow(RangeError);
});

test('TV-20 a small compressed frame that expands over the text limit is stopped while it decodes', async () => {
  const { textEncodingService } = setup();
  const payload = zlib.zstdCompressSync('a'.repeat(8_388_609));

  const decoded = textEncodingService.decodeChain(
    [{ encoding: 'zstd', payload }],
    calculateDigest('a'),
  );

  await expect(decoded).rejects.toMatchObject(corrupt('frame does not decode'));
});

test('TV-13 TV-14 four calls hold a permit, 64 wait, the next is refused and small ones never queue', async () => {
  const { textEncodingService } = setup({ thresholdBytes: 10 });
  const jobs = Array.from({ length: BOUND }, () =>
    textEncodingService.encodeFull('x'.repeat(11)),
  );
  const waiting = textEncodingService.waiting;

  const refused = textEncodingService.encodeFull('y'.repeat(11));

  expect(waiting).toBe(64);
  await expect(refused).rejects.toThrow(CodecBusyError);
  // At or under the threshold never queues.
  await textEncodingService.encodeFull('small');
  await textEncodingService.encodeFull('x'.repeat(10));
  await Promise.all(jobs);
  expect(textEncodingService.waiting).toBe(0);
  await textEncodingService.encodeFull('z'.repeat(11));
});

test('TV-14 the permits and the queue length given are the ones applied', async () => {
  const { textEncodingService } = setup({
    thresholdBytes: 0,
    permits: 1,
    maxWaiters: 1,
  });
  const held = textEncodingService.encodeFull('a');
  const beforeQueue = textEncodingService.waiting;
  const queued = textEncodingService.encodeFull('b');
  const afterQueue = textEncodingService.waiting;

  const refused = textEncodingService.encodeFull('c');

  expect([beforeQueue, afterQueue]).toStrictEqual([0, 1]);
  await expect(refused).rejects.toThrow(CodecBusyError);
  await Promise.all([held, queued]);
});

test('TV-13 TV-14 TV-52 compressible reconstructions are metered: 68 admitted, 4 refused, then again', async () => {
  const { textEncodingService } = setup();
  // A large text in a small payload, then, after the drain, a small text: neither size matters.
  const texts = [large('a'), prose(500)] as const;
  const first = await textEncodingService.encodeFull(texts[0]);
  const later = await textEncodingService.encodeFull(texts[1]);

  const rounds = [
    await burst(BOUND + 4, () =>
      textEncodingService.decodeChain([first], calculateDigest(texts[0])),
    ),
    await burst(BOUND + 4, () =>
      textEncodingService.decodeChain([later], calculateDigest(texts[1])),
    ),
  ];

  expect([first.encoding, later.encoding]).toStrictEqual(['zstd', 'zstd']);
  expect(first.payload.length).toBeLessThan(THRESHOLD);
  expect(later.payload.length).toBeLessThan(THRESHOLD);
  expect(rounds).toMatchObject([
    { accepted: BOUND, busy: 4, values: Array(BOUND).fill(texts[0]) },
    { accepted: BOUND, busy: 4, values: Array(BOUND).fill(texts[1]) },
  ]);
});

test('TV-13 TV-14 multi-frame chains take one permit each and do not deadlock when saturated', async () => {
  const { textEncodingService } = setup();
  const t0 = prose(2000);
  const t1 = `${t0}1`;
  const t2 = `${t1}2`;
  const chain = [
    await textEncodingService.encodeFull(t0),
    await textEncodingService.encodeDelta(t1, t0),
    await textEncodingService.encodeDelta(t2, t1),
  ];
  const digest = calculateDigest(t2);

  const whole = await burst(BOUND + 4, () =>
    textEncodingService.decodeChain(chain, digest),
  );
  const tail = await burst(BOUND + 4, () =>
    textEncodingService.decodeFrom(t0, chain.slice(1), digest),
  );

  expect(whole).toMatchObject({
    accepted: BOUND,
    busy: 4,
    values: Array(BOUND).fill(t2),
  });
  expect(tail).toMatchObject({ accepted: BOUND, busy: 4 });
});

test('TV-10 TV-13 failed reconstructions release their permit and stay CorruptContentError', async () => {
  const { textEncodingService } = setup();
  const text = prose(2000);
  const root = await textEncodingService.encodeFull(text);
  const digest = calculateDigest(text);
  const other = calculateDigest(`${text}!`);
  const calls = [
    { frames: [{ encoding: 'zstd' as const, payload: JUNK }], digest },
    { frames: [root], digest: other },
    {
      frames: [{ encoding: 'zstd' as const, payload: Buffer.alloc(0) }],
      digest,
    },
    { frames: [Object.assign({ ...root }, { encoding: 'lz4' })], digest },
    {
      frames: [root, { encoding: 'zstd-delta' as const, payload: JUNK }],
      digest,
    },
  ];

  const failed = await burst(BOUND, (i) => {
    const call = must(calls[i % calls.length]);
    return textEncodingService.decodeChain(call.frames, call.digest);
  });
  // A leaked permit would admit one call fewer; a full burst proves all four returned.
  const after = await burst(BOUND + 4, () =>
    textEncodingService.decodeChain([root], digest),
  );

  expect(failed).toMatchObject({ accepted: 0, busy: 0, corrupt: BOUND });
  expect(after).toMatchObject({ accepted: BOUND, busy: 4 });
});

test('TV-13 TV-14 encodes and decodes share one budget', async () => {
  const { textEncodingService } = setup();
  const frame = await textEncodingService.encodeFull(large('a'));
  const digest = calculateDigest(large('a'));
  function decode() {
    return textEncodingService.decodeChain([frame], digest);
  }
  const calls: (() => Promise<unknown>)[] = [
    () => textEncodingService.encodeFull(large('b')),
    decode,
    () => textEncodingService.encodeDelta(large('c'), large('d')),
    () =>
      textEncodingService.decodeFrom(
        large('e'),
        [],
        calculateDigest(large('e')),
      ),
  ];

  // Each kind is among the admitted and, once decodes fill the budget, among the refused.
  const out = await burst(BOUND + 4, (i) =>
    i < 4 || i >= BOUND ? must(calls[i % calls.length])() : decode(),
  );

  expect(out).toMatchObject({ accepted: BOUND, busy: 4 });
});

test('TV-13 TV-15 TV-51 TV-52 large raw inputs are metered; small raw and small encodes are not', async () => {
  const { textEncodingService } = setup();
  const text = large('r');
  const raw: Frame = { encoding: 'raw', payload: Buffer.from(text) };
  const small: Frame = { encoding: 'raw', payload: Buffer.from('tiny') };

  const big = await burst(BOUND + 4, () =>
    textEncodingService.decodeChain([raw], calculateDigest(text)),
  );
  const free = await burst(BOUND * 2, async (i): Promise<unknown> =>
    i % 2 === 1
      ? await textEncodingService.decodeChain([small], calculateDigest('tiny'))
      : await textEncodingService.encodeFull('tiny'),
  );

  expect(big).toMatchObject({ accepted: BOUND, busy: 4 });
  expect(free).toMatchObject({ accepted: BOUND * 2, busy: 0 });
});

test.each([
  { over: 'its text', text: large('o'), baseText: 'base' },
  { over: 'its base', text: 'text', baseText: large('o') },
])(
  'TV-13 TV-51 a delta is metered when $over exceeds the threshold',
  async ({ text, baseText }) => {
    const { textEncodingService } = setup();

    const out = await burst(BOUND + 4, () =>
      textEncodingService.encodeDelta(text, baseText),
    );

    expect(out).toMatchObject({ accepted: BOUND, busy: 4 });
  },
);
