import { DocumentVersioningError, MAX_LOGICAL_RECORD_BYTES } from '../model.js';

// Contract section 4.2: bounded greedy COPY/ADD delta. COPY = 0,u32 BE offset,u32 BE length.
// ADD = 1,u32 BE length,literal. No search beyond the first aligned block per 8-byte key.
const BLOCK = 64;
const KEY_BYTES = 8;
const MAX_OPS = 16_384;
const MAX_PATCH_BYTES = 1_048_576;
const SLICE_BYTES = 65_536;

const TAG_COPY = 0;
const TAG_ADD = 1;
const COPY_HEADER = 9;
const ADD_HEADER = 5;

/** Byte accounting shared by every loop of one operation; the count survives yields. */
type Work = { sinceYield: number };

const yieldToLoop = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Account `bytes` (<= SLICE_BYTES) of upcoming work. Returns a promise only when the work would
 * cross the slice budget since the last yield; callers must await it before doing the work.
 */
function charge(work: Work, bytes: number): Promise<void> | null {
  if (work.sinceYield + bytes > SLICE_BYTES) {
    return yieldToLoop().then(() => {
      work.sinceYield = bytes;
    });
  }
  work.sinceYield += bytes;
  return null;
}

function corrupt(): never {
  throw new DocumentVersioningError('corrupt');
}

function requireBuffer(value: unknown): asserts value is Buffer {
  if (!Buffer.isBuffer(value)) throw new DocumentVersioningError('invalid-input');
}

function requireBound(length: number): void {
  if (length > MAX_LOGICAL_RECORD_BYTES) throw new DocumentVersioningError('too-large');
}

/** Copy `length` bytes in slices so a large literal or COPY never crosses the budget in one step. */
async function copySliced(
  work: Work,
  from: Buffer,
  fromStart: number,
  to: Buffer,
  toStart: number,
  length: number,
): Promise<void> {
  let done = 0;
  while (done < length) {
    const n = Math.min(SLICE_BYTES, length - done);
    const wait = charge(work, n);
    if (wait) await wait;
    from.copy(to, toStart + done, fromStart + done, fromStart + done + n);
    done += n;
  }
}

/**
 * Deterministic bounded delta of `target` against `base`. Returns null only when the operation
 * or patch cap would be exceeded; the caller then stores a snapshot.
 */
export async function encodeDelta(base: Buffer, target: Buffer): Promise<Buffer | null> {
  requireBuffer(base);
  requireBuffer(target);
  requireBound(base.length);
  requireBound(target.length);
  const work: Work = { sinceYield: 0 };

  // Phase 1 — index complete 64-byte blocks in the base; first offset per 8-byte key only.
  const index = new Map<bigint, number>();
  for (let off = 0; off + BLOCK <= base.length; off += BLOCK) {
    const wait = charge(work, BLOCK);
    if (wait) await wait;
    const key = base.readBigUInt64LE(off);
    if (!index.has(key)) index.set(key, off);
  }

  const out = Buffer.allocUnsafe(MAX_PATCH_BYTES);
  let outLen = 0;
  let ops = 0;

  const emitAdd = async (from: number, to: number): Promise<boolean> => {
    const len = to - from;
    if (len <= 0) return true;
    if (ops + 1 > MAX_OPS || outLen + ADD_HEADER + len > MAX_PATCH_BYTES) return false;
    const wait = charge(work, ADD_HEADER);
    if (wait) await wait;
    out[outLen] = TAG_ADD;
    out.writeUInt32BE(len, outLen + 1);
    outLen += ADD_HEADER;
    await copySliced(work, target, from, out, outLen, len);
    outLen += len;
    ops += 1;
    return true;
  };

  // Phase 2 — scan target for aligned block matches; extend runs with COPY, else buffer ADD literals.
  let i = 0;
  let start = 0;
  while (i + BLOCK <= target.length) {
    let wait = charge(work, KEY_BYTES);
    if (wait) await wait;
    const off = index.get(target.readBigUInt64LE(i));
    if (off !== undefined) {
      wait = charge(work, BLOCK);
      if (wait) await wait;
    }
    if (off === undefined || !target.subarray(i, i + BLOCK).equals(base.subarray(off, off + BLOCK))) {
      i += 1;
      continue;
    }
    if (!(await emitAdd(start, i))) return null;
    let n = BLOCK;
    for (;;) {
      const limit = Math.min(target.length - (i + n), base.length - (off + n), SLICE_BYTES);
      if (limit <= 0) break;
      wait = charge(work, limit);
      if (wait) await wait;
      let k = 0;
      while (k < limit && target[i + n + k] === base[off + n + k]) k += 1;
      n += k;
      if (k < limit) break;
    }
    if (ops + 1 > MAX_OPS || outLen + COPY_HEADER > MAX_PATCH_BYTES) return null;
    wait = charge(work, COPY_HEADER);
    if (wait) await wait;
    out[outLen] = TAG_COPY;
    out.writeUInt32BE(off, outLen + 1);
    out.writeUInt32BE(n, outLen + 5);
    outLen += COPY_HEADER;
    ops += 1;
    i += n;
    start = i;
  }
  if (!(await emitAdd(start, target.length))) return null;

  const result = Buffer.allocUnsafe(outLen);
  await copySliced(work, out, 0, result, 0, outLen);
  return result;
}

/** Strict decoder. Any malformed patch is `corrupt`; output length must equal `targetBytes`. */
export async function applyDelta(base: Buffer, payload: Buffer, targetBytes: number): Promise<Buffer> {
  requireBuffer(base);
  requireBuffer(payload);
  if (!Number.isSafeInteger(targetBytes) || targetBytes < 0) {
    throw new DocumentVersioningError('invalid-input');
  }
  requireBound(base.length);
  requireBound(targetBytes);
  if (payload.length > MAX_PATCH_BYTES) corrupt();

  const work: Work = { sinceYield: 0 };
  const out = Buffer.alloc(targetBytes);
  let p = 0;
  let w = 0;
  let ops = 0;

  while (p < payload.length) {
    if (ops >= MAX_OPS) corrupt();
    ops += 1;
    const tag = payload[p];
    p += 1;
    if (p + 4 > payload.length) corrupt();
    const first = payload.readUInt32BE(p);
    p += 4;

    if (tag === TAG_COPY) {
      if (p + 4 > payload.length) corrupt();
      const len = payload.readUInt32BE(p);
      p += 4;
      if (len === 0 || first + len > base.length || w + len > targetBytes) corrupt();
      await copySliced(work, base, first, out, w, len);
      w += len;
    } else if (tag === TAG_ADD) {
      if (first === 0 || p + first > payload.length || w + first > targetBytes) corrupt();
      await copySliced(work, payload, p, out, w, first);
      p += first;
      w += first;
    } else {
      corrupt();
    }

    const wait = charge(work, 1);
    if (wait) await wait;
  }

  if (w !== targetBytes) corrupt();
  return out;
}