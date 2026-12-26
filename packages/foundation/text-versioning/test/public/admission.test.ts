import {
  calculateDigest,
  CodecBusyError,
  createTextEncoding,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import { expect, test } from 'vitest';

// The admission the built package's own factories wire: one limiter for the process.

const BOUND = 68; // 4 permits + 64 waiters
const THRESHOLD = 1_048_576;
const TEXT = 'a'.repeat(2000);
const DIGEST = calculateDigest(TEXT);
const EXACT = 'x'.repeat(THRESHOLD);
const OVER = 'x'.repeat(THRESHOLD + 1);

async function setup() {
  const textEncodingService = createTextEncoding();
  const frame = await textEncodingService.encodeFull(TEXT);
  return { textEncodingService, frame };
}

test('TV-13 TV-25 TV-54 every encoding service a process creates shares one permit budget', async () => {
  const { textEncodingService, frame } = await setup();
  const other = createTextEncoding();

  const settled = await Promise.allSettled(
    Array.from({ length: BOUND + 4 }, (_, i) =>
      (i % 2 === 1 ? other : textEncodingService).decodeChain([frame], DIGEST),
    ),
  );

  const reasons = settled.flatMap((result) =>
    result.status === 'rejected' ? [result.reason as unknown] : [],
  );
  expect(settled.length - reasons.length).toBe(BOUND);
  expect(reasons).toStrictEqual(
    Array.from({ length: 4 }, () => new CodecBusyError()),
  );
});

test('TV-13 TV-25 TV-51 TV-54 TV-68 with every permit held, a text of 1 MiB still encodes, one byte more is refused, also for the store', async () => {
  const { textEncodingService, frame } = await setup();
  const store = createTextStore();
  const held = Array.from({ length: BOUND }, () =>
    textEncodingService.decodeChain([frame], DIGEST),
  );

  const unmetered = textEncodingService.encodeFull(EXACT);
  const metered = textEncodingService.encodeFull(OVER);
  const stored = store.prepareText(OVER);

  await Promise.all([
    expect(metered).rejects.toThrow(CodecBusyError),
    expect(stored).rejects.toThrow(CodecBusyError),
    unmetered,
    ...held,
  ]);
});

test.todo(
  'TV-62 a write never fails because a delta is refused, also when the codec is full',
);
