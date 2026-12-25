import zlib from 'node:zlib';

import { expect, test } from 'vitest';

import { prose } from '../../test/fixtures/prose.js';
import {
  decodeParams,
  deltaFrameParams,
  fullFrameParams,
} from './compression.rules.js';

const MiB = 1_048_576;

test('TV-21 decoding allows a window of at most 2^27', () => {
  expect(decodeParams()).toStrictEqual({
    [zlib.constants.ZSTD_d_windowLogMax]: 27,
  });
});

test.each([
  { textBytes: 10, baseBytes: 10, windowLog: 17, tableLog: 17 },
  { textBytes: 65_536, baseBytes: 65_535, windowLog: 17, tableLog: 17 },
  { textBytes: 65_536, baseBytes: 65_536, windowLog: 18, tableLog: 18 },
  // Two texts at the limit: inside the decoder's 27, the tables stop at 22.
  { textBytes: 8 * MiB, baseBytes: 8 * MiB, windowLog: 25, tableLog: 22 },
])(
  'TV-7 TV-21 a delta of $textBytes on $baseBytes bytes has window log $windowLog and table log $tableLog',
  ({ textBytes, baseBytes, windowLog, tableLog }) => {
    const params = deltaFrameParams(textBytes, baseBytes);

    expect(params).toMatchObject({
      [zlib.constants.ZSTD_c_windowLog]: windowLog,
      [zlib.constants.ZSTD_c_hashLog]: tableLog,
      [zlib.constants.ZSTD_c_chainLog]: tableLog,
    });
  },
);

test('TV-6 TV-19 a full frame made with its settings decodes within the decode settings', () => {
  const bytes = Buffer.from(prose(2000));

  const packed = zlib.zstdCompressSync(bytes, { params: fullFrameParams() });

  expect(packed.length).toBeLessThan(bytes.length);
  expect(
    zlib.zstdDecompressSync(packed, { params: decodeParams() }),
  ).toStrictEqual(bytes);
});
