import { CorruptContentError } from './encoding.errors.js';
import type { Frame } from './frame.types.js';

/** What a stored frame asks of the decoder: nothing for raw bytes, else zstd with its dictionary. */
export type FrameDecoding =
  | { readonly kind: 'raw'; readonly bytes: Buffer }
  | { readonly kind: 'zstd'; readonly dictionary: Buffer | undefined };

/** Refuses a frame that cannot be decompressed; `previous` is the text decoded before it. */
export function decideFrameDecoding(
  frame: Frame,
  previous: Buffer | undefined,
): FrameDecoding {
  const encoding: string = frame.encoding;
  const { payload } = frame;
  if (!Buffer.isBuffer(payload)) {
    throw new CorruptContentError('payload is not a Buffer');
  }
  // A raw frame may be empty (the empty text); a compressed frame never is.
  if (encoding === 'raw') {
    return { kind: 'raw', bytes: payload };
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
  return {
    kind: 'zstd',
    dictionary: encoding === 'zstd-delta' ? previous : undefined,
  };
}

/**
 * Whether a reconstruction needs a permit: it decompresses anything or takes a large raw input.
 * Compressed size does not predict output size, so every compressed frame counts.
 */
export function isMeteredReconstruction(
  frames: readonly Frame[],
  baseBytes: number,
  thresholdBytes: number,
): boolean {
  const large = (bytes: number) => bytes > thresholdBytes;
  return (
    large(baseBytes) ||
    frames.some(
      ({ encoding, payload }) => encoding !== 'raw' || large(payload.length),
    )
  );
}
