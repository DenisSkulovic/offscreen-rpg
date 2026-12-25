import assert from 'node:assert/strict';
import {
  calculateDigest,
  CodecBusyError,
  createTextEncoding,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import { test } from 'vitest';

// The admission the built package's own factories wire: one limiter for the process.

const BOUND = 68; // 4 permits + 64 waiters
const threshold = 1_048_576;
const encoding = createTextEncoding();
const text = 'a'.repeat(2_000);
const digest = calculateDigest(text);
const exact = 'x'.repeat(threshold);
const over = 'x'.repeat(threshold + 1);

test('TV-13 TV-25 TV-54 every encoding service a process creates shares one permit budget', async () => {
  const frame = await encoding.encodeFull(text);
  const other = createTextEncoding();
  const settled = await Promise.allSettled(
    Array.from({ length: BOUND + 4 }, (_, i) =>
      (i % 2 ? other : encoding).decodeChain([frame], digest),
    ),
  );
  const refused = settled.filter((r) => r.status === 'rejected');
  assert.deepEqual(
    [settled.length - refused.length, refused.length],
    [BOUND, 4],
  );
  assert.ok(refused.every((r) => r.reason instanceof CodecBusyError));
});

test('TV-13 TV-25 TV-51 with every permit held, a text of 1 MiB still encodes, one byte more is refused, also for the store', async () => {
  const frame = await encoding.encodeFull(text);
  const store = createTextStore();
  const held = Array.from({ length: BOUND }, () =>
    encoding.decodeChain([frame], digest),
  );
  const unmetered = encoding.encodeFull(exact);
  const metered = assert.rejects(encoding.encodeFull(over), CodecBusyError);
  const stored = assert.rejects(store.prepareText(over), CodecBusyError);
  await Promise.all([unmetered, metered, stored, ...held]);
});
