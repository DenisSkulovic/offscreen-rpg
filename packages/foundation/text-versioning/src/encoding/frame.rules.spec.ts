import assert from 'node:assert/strict';
import { test } from 'vitest';
import { CorruptContentError } from './encoding.errors.js';
import { decideFrameDecoding, isMeteredReconstruction } from './frame.rules.js';
import type { Frame } from './frame.types.js';

const bytes = Buffer.from('abc');
const previous = Buffer.from('before');
const frame = (encoding: Frame['encoding'], payload = bytes): Frame => ({
  encoding,
  payload,
});
const corrupt = (reason: string) => (error: unknown) =>
  error instanceof CorruptContentError &&
  error.message === `corrupt content: ${reason}`;

test('TV-2 TV-8 TV-10 a raw frame is its bytes, even none, and a compressed one decompresses, a delta against the text before it', () => {
  assert.deepEqual(decideFrameDecoding(frame('raw'), previous), {
    kind: 'raw',
    bytes,
  });
  assert.deepEqual(
    decideFrameDecoding(frame('raw', Buffer.alloc(0)), undefined),
    { kind: 'raw', bytes: Buffer.alloc(0) },
  );
  assert.deepEqual(decideFrameDecoding(frame('zstd'), previous), {
    kind: 'zstd',
    dictionary: undefined,
  });
  assert.deepEqual(decideFrameDecoding(frame('zstd-delta'), previous), {
    kind: 'zstd',
    dictionary: previous,
  });
});

test('TV-10 TV-80 a payload that is not a Buffer, an unknown encoding, an empty compressed payload or a delta without a base is corrupt', () => {
  assert.throws(
    () =>
      decideFrameDecoding(
        Object.assign(frame('raw'), { payload: 'x' }),
        undefined,
      ),
    corrupt('payload is not a Buffer'),
  );
  assert.throws(
    () =>
      decideFrameDecoding(
        Object.assign(frame('zstd'), { encoding: 'lz4' }),
        undefined,
      ),
    corrupt('unknown encoding'),
  );
  for (const encoding of ['zstd', 'zstd-delta'] as const) {
    assert.throws(
      () => decideFrameDecoding(frame(encoding, Buffer.alloc(0)), previous),
      corrupt('empty frame payload'),
    );
  }
  assert.throws(
    () => decideFrameDecoding(frame('zstd-delta'), undefined),
    corrupt('delta frame has no base'),
  );
});

test('TV-13 TV-51 TV-52 a reconstruction is metered for a compressed frame, or a raw payload or base over the threshold', () => {
  const raw = (length: number) => frame('raw', Buffer.alloc(length));
  assert.equal(isMeteredReconstruction([raw(10)], 10, 10), false);
  assert.equal(isMeteredReconstruction([], 10, 10), false);
  assert.equal(isMeteredReconstruction([raw(11)], 0, 10), true);
  assert.equal(isMeteredReconstruction([raw(1), raw(11)], 0, 10), true);
  assert.equal(isMeteredReconstruction([raw(1)], 11, 10), true);
  assert.equal(isMeteredReconstruction([frame('zstd')], 0, 10), true);
  assert.equal(
    isMeteredReconstruction([raw(1), frame('zstd-delta')], 0, 10),
    true,
  );
});
