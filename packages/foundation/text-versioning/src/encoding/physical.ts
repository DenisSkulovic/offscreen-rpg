import { deflate, inflate, type ZlibOptions } from 'node:zlib';
import { MAX_LOGICAL_BYTES, TextVersioningError, type TextRevisionRef } from '../model.js';

export const MAX_PHYSICAL_BYTES = 1_114_112;
export const SNAPSHOT_HEADER_BYTES = 13;
export const DELTA_HEADER_BYTES = 53;

const MAGIC = Buffer.from('ODV1', 'ascii');
const TAG_SNAPSHOT = 0;
const TAG_DELTA = 1;
const SHA256_HEX = /^[0-9a-f]{64}$/;

export type SnapshotHeader = Readonly<{
  encoding: 'snapshot';
  targetBytes: number;
  payloadBytes: number;
  compressed: Buffer;
}>;

export type DeltaHeader = Readonly<{
  encoding: 'delta';
  targetBytes: number;
  payloadBytes: number;
  compressed: Buffer;
  anchorGeneration: number;
  anchorRevisionId: string;
}>;

export type PhysicalHeader = SnapshotHeader | DeltaHeader;

const INFLATE_BASE: ZlibOptions & { rejectGarbageAfterEnd: true } = { rejectGarbageAfterEnd: true };

function corrupt(): never {
  throw new TextVersioningError('corrupt');
}

function validLength(n: number): boolean {
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_LOGICAL_BYTES;
}

/** Parses and structurally validates a stored physical envelope. Any fault is `corrupt`. */
export function parseEnvelope(bytes: Buffer): PhysicalHeader {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_PHYSICAL_BYTES || bytes.length < SNAPSHOT_HEADER_BYTES + 1) {
    return corrupt();
  }
  if (!bytes.subarray(0, 4).equals(MAGIC)) return corrupt();
  const tag = bytes[4];
  const targetBytes = bytes.readUInt32BE(5);
  const payloadBytes = bytes.readUInt32BE(9);
  if (!validLength(targetBytes) || !validLength(payloadBytes)) return corrupt();
  if (tag === TAG_SNAPSHOT) {
    if (targetBytes !== payloadBytes) return corrupt();
    return { encoding: 'snapshot', targetBytes, payloadBytes, compressed: bytes.subarray(SNAPSHOT_HEADER_BYTES) };
  }
  if (tag === TAG_DELTA) {
    if (bytes.length < DELTA_HEADER_BYTES + 1) return corrupt();
    const gen = bytes.readBigUInt64BE(13);
    if (gen < 1n || gen > BigInt(Number.MAX_SAFE_INTEGER)) return corrupt();
    const anchorGeneration = Number(gen);
    if (!Number.isSafeInteger(anchorGeneration) || anchorGeneration < 1) return corrupt();
    const anchorRevisionId = bytes.subarray(21, 53).toString('hex');
    return {
      encoding: 'delta',
      targetBytes,
      payloadBytes,
      compressed: bytes.subarray(DELTA_HEADER_BYTES),
      anchorGeneration,
      anchorRevisionId,
    };
  }
  return corrupt();
}

/** Inflates the single zlib stream; output must be exactly the declared payload length. */
export async function inflatePayload(header: PhysicalHeader): Promise<Buffer> {
  if (
    header === null ||
    typeof header !== 'object' ||
    !Buffer.isBuffer(header.compressed) ||
    header.compressed.length === 0 ||
    !validLength(header.payloadBytes)
  ) {
    return corrupt();
  }
  const input = Buffer.from(header.compressed);
  const options: ZlibOptions & { rejectGarbageAfterEnd: true } = {
    ...INFLATE_BASE,
    maxOutputLength: header.payloadBytes,
  };
  let out: Buffer;
  try {
    out = await new Promise<Buffer>((resolve, reject) => {
      inflate(input, options, (err, result) => (err ? reject(err) : resolve(result)));
    });
  } catch {
    return corrupt();
  }
  if (out.length !== header.payloadBytes) return corrupt();
  return out;
}

async function deflateLevel6(input: Buffer): Promise<Buffer> {
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      deflate(input, { level: 6 }, (err, result) => (err ? reject(err) : resolve(result)));
    });
  } catch {
    // Compressing caller-supplied bytes failing is a writer defect; only persisted data is "corrupt".
    throw new TextVersioningError('internal');
  }
}

function finish(parts: Buffer[]): Buffer {
  const out = Buffer.concat(parts);
  if (out.length > MAX_PHYSICAL_BYTES) throw new TextVersioningError('too-large');
  return out;
}

export async function encodeSnapshot(bytes: Buffer): Promise<Buffer> {
  if (!Buffer.isBuffer(bytes) || !validLength(bytes.length)) throw new TextVersioningError('invalid-input');
  const input = Buffer.from(bytes);
  const header = Buffer.alloc(SNAPSHOT_HEADER_BYTES);
  MAGIC.copy(header, 0);
  header[4] = TAG_SNAPSHOT;
  header.writeUInt32BE(input.length, 5);
  header.writeUInt32BE(input.length, 9);
  return finish([header, await deflateLevel6(input)]);
}

export async function encodeDeltaEnvelope(targetBytes: number, anchor: TextRevisionRef, payload: Buffer): Promise<Buffer> {
  if (
    !validLength(targetBytes) ||
    !Buffer.isBuffer(payload) ||
    !validLength(payload.length) ||
    typeof anchor !== 'object' ||
    anchor === null ||
    !Number.isSafeInteger(anchor.generation) ||
    anchor.generation < 1 ||
    typeof anchor.revisionId !== 'string' ||
    !SHA256_HEX.test(anchor.revisionId)
  ) {
    throw new TextVersioningError('invalid-input');
  }
  const input = Buffer.from(payload);
  const header = Buffer.alloc(DELTA_HEADER_BYTES);
  MAGIC.copy(header, 0);
  header[4] = TAG_DELTA;
  header.writeUInt32BE(targetBytes, 5);
  header.writeUInt32BE(input.length, 9);
  header.writeBigUInt64BE(BigInt(anchor.generation), 13);
  Buffer.from(anchor.revisionId, 'hex').copy(header, 21);
  return finish([header, await deflateLevel6(input)]);
}