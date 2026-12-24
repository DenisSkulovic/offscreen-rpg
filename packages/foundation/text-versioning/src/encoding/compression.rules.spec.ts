import assert from 'node:assert/strict';
import { test } from 'vitest';
import zlib from 'node:zlib';
import {
  decodeParams,
  deltaFrameParams,
  fullFrameParams,
} from './compression.rules.js';
import { prose } from '../../test/fixtures/prose.js';

const MiB = 1_048_576;
const logs = (textBytes: number, baseBytes: number) => {
  const params = deltaFrameParams(textBytes, baseBytes);
  return [
    params[zlib.constants.ZSTD_c_windowLog],
    params[zlib.constants.ZSTD_c_hashLog],
    params[zlib.constants.ZSTD_c_chainLog],
  ];
};

test('TV-21 decoding allows a window of at most 2^27', () => {
  assert.deepEqual(decodeParams(), {
    [zlib.constants.ZSTD_d_windowLogMax]: 27,
  });
});

test('TV-7 TV-21 a delta window covers base and text, within what decoding allows, with capped match tables', () => {
  assert.deepEqual(logs(10, 10), [17, 17, 17]);
  assert.deepEqual(logs(65_536, 65_535), [17, 17, 17]);
  assert.deepEqual(logs(65_536, 65_536), [18, 18, 18]);
  // Two texts at the limit: inside the decoder's 27, the tables stop at 22.
  assert.deepEqual(logs(8 * MiB, 8 * MiB), [25, 22, 22]);
});

test('TV-6 TV-19 a full frame made with its settings decodes within the decode settings', () => {
  const bytes = Buffer.from(prose(2_000));
  const packed = zlib.zstdCompressSync(bytes, { params: fullFrameParams() });
  assert.ok(packed.length < bytes.length);
  assert.deepEqual(
    zlib.zstdDecompressSync(packed, { params: decodeParams() }),
    bytes,
  );
});
