import { isUtf8 } from 'node:buffer';
import { promisify } from 'node:util';
import { zstdCompress, zstdDecompress } from 'node:zlib';
import {
  decodeParams,
  deltaFrameParams,
  fullFrameParams,
} from './compression.rules.js';
import { calculateBytesDigest, measureText } from './content.rules.js';
import { CodecBusyError, CorruptContentError } from './encoding.errors.js';
import { decideFrameDecoding, isMeteredReconstruction } from './frame.rules.js';
import { MAX_TEXT_BYTES } from './frame.types.js';
import type { AdmissionLimits, Frame } from './frame.types.js';

const compress = promisify(zstdCompress);
const decompress = promisify(zstdDecompress);

/**
 * Encodes and decodes versioned text within the permits of one limiter. Large inputs hold several
 * times their size in memory while compressing, so a few concurrent jobs are admitted and a bounded
 * queue waits; beyond that the caller is told to back off instead of growing an unbounded backlog.
 */
export class TextEncodingService {
  private available: number;
  private readonly waiters: (() => void)[] = [];

  constructor(private readonly limits: AdmissionLimits) {
    this.available = limits.permits;
  }

  /** The calls waiting for a permit. */
  get waiting(): number {
    return this.waiters.length;
  }

  /** Compresses the text alone; falls back to the raw bytes when zstd does not make them smaller. */
  async encodeFull(text: string): Promise<Frame> {
    return await this.admit(measureText(text), async (): Promise<Frame> => {
      const bytes = Buffer.from(text, 'utf8');
      const packed = await compress(bytes, { params: fullFrameParams() });
      return packed.length < bytes.length
        ? { encoding: 'zstd', payload: packed }
        : { encoding: 'raw', payload: bytes };
    });
  }

  /** Compresses the text against `baseText` as a zstd dictionary. */
  async encodeDelta(text: string, baseText: string): Promise<Frame> {
    const textBytes = measureText(text);
    const baseBytes = measureText(baseText);
    const params = deltaFrameParams(textBytes, baseBytes);
    const payload = await this.admit(Math.max(textBytes, baseBytes), () =>
      compress(Buffer.from(text, 'utf8'), {
        dictionary: Buffer.from(baseText, 'utf8'),
        params,
      }),
    );
    return { encoding: 'zstd-delta', payload };
  }

  /** Decodes a chain given root first and verifies it against `expectedDigest`. */
  async decodeChain(
    framesRootFirst: readonly Frame[],
    expectedDigest: string,
  ): Promise<string> {
    return await this.admitReconstruction(framesRootFirst, 0, () =>
      this.replay(undefined, framesRootFirst, expectedDigest),
    );
  }

  /** As `decodeChain`, but starts from an already decoded ancestor and applies only the later frames. */
  async decodeFrom(
    baseText: string,
    framesAfterBase: readonly Frame[],
    expectedDigest: string,
  ): Promise<string> {
    return await this.admitReconstruction(
      framesAfterBase,
      measureText(baseText),
      () =>
        this.replay(
          Buffer.from(baseText, 'utf8'),
          framesAfterBase,
          expectedDigest,
        ),
    );
  }

  /** Runs `job`, holding a permit when `inputBytes` exceeds the threshold. */
  private async admit<T>(
    inputBytes: number,
    job: () => Promise<T>,
  ): Promise<T> {
    return inputBytes <= this.limits.thresholdBytes
      ? await job()
      : await this.holdPermit(job);
  }

  /** One permit covers a whole reconstruction. */
  private async admitReconstruction(
    frames: readonly Frame[],
    baseBytes: number,
    job: () => Promise<string>,
  ): Promise<string> {
    const metered = isMeteredReconstruction(
      frames,
      baseBytes,
      this.limits.thresholdBytes,
    );
    return metered ? await this.holdPermit(job) : await job();
  }

  private async replay(
    start: Buffer | undefined,
    frames: readonly Frame[],
    expectedDigest: string,
  ): Promise<string> {
    let current = start;
    for (const frame of frames) {
      current = await this.decodeFrame(frame, current);
    }
    if (current === undefined) {
      throw new CorruptContentError('no frames');
    }
    if (current.length > MAX_TEXT_BYTES) {
      throw new CorruptContentError('decoded text over cap');
    }
    if (calculateBytesDigest(current) !== expectedDigest) {
      throw new CorruptContentError('digest mismatch');
    }
    if (!isUtf8(current)) {
      throw new CorruptContentError('decoded bytes are not UTF-8');
    }
    return current.toString('utf8');
  }

  private async decodeFrame(
    frame: Frame,
    previous: Buffer | undefined,
  ): Promise<Buffer> {
    const decoding = decideFrameDecoding(frame, previous);
    if (decoding.kind === 'raw') {
      return decoding.bytes;
    }
    const { dictionary } = decoding;
    try {
      return await decompress(frame.payload, {
        ...(dictionary ? { dictionary } : {}),
        maxOutputLength: MAX_TEXT_BYTES,
        params: decodeParams(),
      });
    } catch (error) {
      throw new CorruptContentError('frame does not decode', { cause: error });
    }
  }

  /** Runs `job` holding a permit, whatever its input size. */
  private async holdPermit<T>(job: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await job();
    } finally {
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.available > 0) {
      this.available -= 1;
      return;
    }
    if (this.waiters.length >= this.limits.maxWaiters) {
      throw new CodecBusyError();
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    // Hand the permit straight to the oldest waiter so it is never observable as free.
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.available += 1;
    }
  }
}
