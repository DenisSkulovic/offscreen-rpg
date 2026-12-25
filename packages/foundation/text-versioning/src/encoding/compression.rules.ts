import { constants as Z } from 'node:zlib';

const FULL_LEVEL = 3;
const DELTA_LEVEL = 9;
const MIN_WINDOW_LOG = 17;
/** 2^27 = 128 MiB, the reconstruction cap; frames asking for more are refused, not allocated. */
const DECODE_WINDOW_LOG_MAX = 27;
/** Hash and chain table size cap for deltas (2^22 entries each, about 25 MB of encoder state). */
const MAX_MATCH_TABLE_LOG = 22;

export function fullFrameParams(): Record<number, number> {
  return { [Z.ZSTD_c_compressionLevel]: FULL_LEVEL };
}

/**
 * The settings of a delta against a base used as a zstd dictionary. The window must cover base plus
 * target, and the match tables must be large enough to index a multi-MB dictionary: at level 9
 * defaults a high-entropy 8 MiB base degenerates to a near-full frame (2.25 MB measured for one
 * small edit), while hash and chain logs of 22 give about 2 KB for about 25 MB of encoder state.
 */
export function deltaFrameParams(
  textBytes: number,
  baseBytes: number,
): Record<number, number> {
  const windowLog = Math.max(
    MIN_WINDOW_LOG,
    Math.ceil(Math.log2(baseBytes + textBytes + 1)),
  );
  return {
    [Z.ZSTD_c_compressionLevel]: DELTA_LEVEL,
    [Z.ZSTD_c_windowLog]: windowLog,
    [Z.ZSTD_c_hashLog]: Math.min(windowLog, MAX_MATCH_TABLE_LOG),
    [Z.ZSTD_c_chainLog]: Math.min(windowLog, MAX_MATCH_TABLE_LOG),
  };
}

export function decodeParams(): Record<number, number> {
  return { [Z.ZSTD_d_windowLogMax]: DECODE_WINDOW_LOG_MAX };
}
