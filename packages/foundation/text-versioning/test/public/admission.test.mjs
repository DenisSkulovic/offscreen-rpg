import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// The admission the built package's own factories wire: one limiter for the process.
const require = createRequire(import.meta.url);
const {
  CodecBusyError,
  calculateDigest,
  createTextEncoding,
} = require('@offscreen/text-versioning');
const { createTextStore } = require('@offscreen/text-versioning/store');

const BOUND = 68; // 4 permits + 64 waiters
const threshold = 1_048_576;
const encoding = createTextEncoding();
const text = 'a'.repeat(2_000);
const digest = calculateDigest(text);
const exact = 'x'.repeat(threshold);
const over = 'x'.repeat(threshold + 1);

test('TV-13 TV-25 every encoding service a process creates shares one permit budget', async () => {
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

test('TV-13 TV-25 with every permit held, a text of 1 MiB still encodes, one byte more is refused, also for the store', async () => {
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
