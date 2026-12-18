import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { constants as Z, zstdCompress, zstdDecompress } from 'node:zlib';
import { Admission, CodecBusyError, DEFAULT_ADMISSION } from './admission.js';

export { CodecBusyError };

const compress = promisify(zstdCompress);
const decompress = promisify(zstdDecompress);

export type ContentEncoding = 'raw' | 'zstd' | 'zstd-delta';

export interface Frame {
  readonly encoding: ContentEncoding;
  readonly payload: Buffer;
}

export const MAX_TEXT_BYTES = 8_388_608;

export interface ChainPolicy {
  /** Longest delta chain, counted in deltas above the root frame. */
  readonly maxDepth: number;
  /** Cap on bytes held while reconstructing: (depth + 2) * text bytes. */
  readonly maxReconstructionBytes: number;
  /** Cap on the chain's delta bytes as a multiple of the text size; the root is not counted. */
  readonly maxChainFactor: number;
  /** Direct live dependents one base may carry. */
  readonly maxDependents: number;
}

export const CHAIN_POLICY: ChainPolicy = {
  maxDepth: 32,
  maxReconstructionBytes: 134_217_728,
  maxChainFactor: 2,
  maxDependents: 16,
};

export class CorruptContentError extends Error {
  constructor(reason: string, options?: ErrorOptions) {
    super(`corrupt content: ${reason}`, options);
    this.name = 'CorruptContentError';
  }
}

const FULL_LEVEL = 3;
const DELTA_LEVEL = 9;
const MIN_WINDOW_LOG = 17;
/** 2^27 = 128 MiB, the reconstruction cap; frames asking for more are refused, not allocated. */
const DECODE_WINDOW_LOG_MAX = 27;

const admission = new Admission();

/** The UTF-8 length of a valid text, measured without allocating its bytes. */
function utf8Length(text: string): number {
  if (!text.isWellFormed()) {
    throw new RangeError('text is not well-formed Unicode');
  }
  const length = Buffer.byteLength(text, 'utf8');
  if (length > MAX_TEXT_BYTES) {
    throw new RangeError(`text exceeds ${String(MAX_TEXT_BYTES)} bytes`);
  }
  return length;
}

function utf8(text: string): Buffer {
  utf8Length(text);
  return Buffer.from(text, 'utf8');
}

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** SHA-256 hex of the UTF-8 bytes. Throws RangeError for lone surrogates or over-cap text. */
export function digestOf(text: string): string {
  return sha256Hex(utf8(text));
}

/** Compresses the text alone; falls back to the raw bytes when zstd does not make them smaller. */
export async function encodeFull(text: string): Promise<Frame> {
  return admission.run(utf8Length(text), async (): Promise<Frame> => {
    const bytes = Buffer.from(text, 'utf8');
    const packed = await compress(bytes, {
      params: { [Z.ZSTD_c_compressionLevel]: FULL_LEVEL },
    });
    return packed.length < bytes.length
      ? { encoding: 'zstd', payload: packed }
      : { encoding: 'raw', payload: bytes };
  });
}

/** Hash and chain table size cap for deltas (2^22 entries each, about 25 MB of encoder state). */
const MAX_MATCH_TABLE_LOG = 22;

/**
 * Compresses the text against `baseText` as a zstd dictionary. The window must cover base plus
 * target, and the match tables must be large enough to index a multi-MB dictionary: at level 9
 * defaults a high-entropy 8 MiB base degenerates to a near-full frame (2.25 MB measured for one
 * small edit), while hash and chain logs of 22 give about 2 KB for about 25 MB of encoder state.
 */
export async function encodeDelta(
  text: string,
  baseText: string,
): Promise<Frame> {
  const textBytes = utf8Length(text);
  const baseBytes = utf8Length(baseText);
  const windowLog = Math.max(
    MIN_WINDOW_LOG,
    Math.ceil(Math.log2(baseBytes + textBytes + 1)),
  );
  const payload = await admission.run(Math.max(textBytes, baseBytes), () =>
    compress(Buffer.from(text, 'utf8'), {
      dictionary: Buffer.from(baseText, 'utf8'),
      params: {
        [Z.ZSTD_c_compressionLevel]: DELTA_LEVEL,
        [Z.ZSTD_c_windowLog]: windowLog,
        [Z.ZSTD_c_hashLog]: Math.min(windowLog, MAX_MATCH_TABLE_LOG),
        [Z.ZSTD_c_chainLog]: Math.min(windowLog, MAX_MATCH_TABLE_LOG),
      },
    }),
  );
  return { encoding: 'zstd-delta', payload };
}

export interface DeltaBase {
  readonly depth: number;
  readonly chainBytes: number;
  readonly liveDependents: number;
}

/** Whether a new row may be written as a delta against this (live) base. */
export function deltaAllowed(
  base: DeltaBase,
  textBytes: number,
  policy: ChainPolicy = CHAIN_POLICY,
): boolean {
  return (
    base.liveDependents < policy.maxDependents &&
    base.depth + 1 <= policy.maxDepth &&
    (base.depth + 2) * textBytes <= policy.maxReconstructionBytes
  );
}

/**
 * Whether an encoded delta is worth keeping. `fullBytes` is the full frame's size; the caller
 * encodes it only when the delta is not already under a quarter of the text.
 */
export function acceptDelta(
  base: DeltaBase,
  textBytes: number,
  deltaBytes: number,
  fullBytes?: number,
  policy: ChainPolicy = CHAIN_POLICY,
): boolean {
  if (base.chainBytes + deltaBytes > policy.maxChainFactor * textBytes) {
    return false;
  }
  if (deltaBytes * 4 < textBytes) {
    return true;
  }
  return fullBytes !== undefined && deltaBytes < fullBytes;
}

async function decodeFrame(
  frame: Frame,
  previous: Buffer | undefined,
): Promise<Buffer> {
  const encoding: string = frame.encoding;
  const { payload } = frame;
  if (!Buffer.isBuffer(payload)) {
    throw new CorruptContentError('payload is not a Buffer');
  }
  // A raw frame may be empty (the empty text); a compressed frame never is.
  if (encoding === 'raw') {
    return payload;
  }
  if (encoding !== 'zstd' && encoding !== 'zstd-delta') {
    throw new CorruptContentError('unknown encoding');
  }
  if (payload.length === 0) {
    throw new CorruptContentError('empty frame payload');
  }
  if (encoding === 'zstd-delta' && previous === undefined) {
    throw new CorruptContentError('delta frame has no base');
  }
  const dictionary = encoding === 'zstd-delta' ? previous : undefined;
  try {
    return await decompress(payload, {
      ...(dictionary ? { dictionary } : {}),
      maxOutputLength: MAX_TEXT_BYTES,
      params: { [Z.ZSTD_d_windowLogMax]: DECODE_WINDOW_LOG_MAX },
    });
  } catch (cause) {
    throw new CorruptContentError('frame does not decode', { cause });
  }
}

async function replay(
  start: Buffer | undefined,
  frames: readonly Frame[],
  expectedDigest: string,
): Promise<string> {
  let current = start;
  for (const frame of frames) {
    current = await decodeFrame(frame, current);
  }
  if (current === undefined) {
    throw new CorruptContentError('no frames');
  }
  if (current.length > MAX_TEXT_BYTES) {
    throw new CorruptContentError('decoded text over cap');
  }
  if (sha256Hex(current) !== expectedDigest) {
    throw new CorruptContentError('digest mismatch');
  }
  if (!isUtf8(current)) {
    throw new CorruptContentError('decoded bytes are not UTF-8');
  }
  return current.toString('utf8');
}

/**
 * One permit covers a whole reconstruction that decompresses anything or takes a large raw input.
 * Compressed size does not predict output size, so every compressed frame counts.
 */
function admitReconstruction(
  frames: readonly Frame[],
  baseBytes: number,
  job: () => Promise<string>,
): Promise<string> {
  const large = (bytes: number) => bytes > DEFAULT_ADMISSION.thresholdBytes;
  const metered =
    large(baseBytes) ||
    frames.some(
      ({ encoding, payload }) => encoding !== 'raw' || large(payload.length),
    );
  return metered ? admission.runWithPermit(job) : job();
}

/** Decodes a chain given root first and verifies it against `expectedDigest`. */
export async function decodeChain(
  framesRootFirst: readonly Frame[],
  expectedDigest: string,
): Promise<string> {
  return admitReconstruction(framesRootFirst, 0, () =>
    replay(undefined, framesRootFirst, expectedDigest),
  );
}

/** As `decodeChain`, but starts from an already decoded ancestor and applies only the later frames. */
export async function decodeFrom(
  baseText: string,
  framesAfterBase: readonly Frame[],
  expectedDigest: string,
): Promise<string> {
  return admitReconstruction(framesAfterBase, utf8Length(baseText), () =>
    replay(Buffer.from(baseText, 'utf8'), framesAfterBase, expectedDigest),
  );
}
