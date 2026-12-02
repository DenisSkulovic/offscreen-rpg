import { createHash } from 'node:crypto';
import { applyDelta, encodeDelta } from './delta.js';
import { encodeDeltaEnvelope, encodeSnapshot } from './physical.js';
import { DocumentVersioningError, MAX_ANCHOR_DISTANCE, MAX_LOGICAL_RECORD_BYTES, type RevisionRef } from '../model.js';
import { captureRef } from '../validation.js';

export type AnchorInput = { ref: RevisionRef; bytes: Buffer };
export type DeltaCandidateEncoder = (base: Buffer, target: Buffer) => Promise<Buffer | null>;

/** Policy: delta iff 100 * deltaBytes <= 65 * snapshotBytes (tie selects delta). */
export function deltaWins(deltaBytes: number, snapshotBytes: number): boolean {
  return 100 * deltaBytes <= 65 * snapshotBytes;
}

const sha256Hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

function validBytes(b: unknown): b is Buffer {
  return Buffer.isBuffer(b) && b.length >= 1 && b.length <= MAX_LOGICAL_RECORD_BYTES;
}

/** Sole selection body. Invalid trusted input refuses; only a null candidate falls back to snapshot. */
export async function chooseEncodingWithDeltaEncoder(
  target: Buffer,
  targetRef: RevisionRef,
  anchor: AnchorInput,
  encodeCandidate: DeltaCandidateEncoder,
): Promise<Buffer> {
  if (typeof anchor !== 'object' || anchor === null || typeof encodeCandidate !== 'function') {
    throw new DocumentVersioningError('invalid-input');
  }
  const tRef = captureRef(targetRef);
  const aRef = captureRef(anchor.ref);
  const anchorBytes = anchor.bytes;
  if (!validBytes(target) || !validBytes(anchorBytes)) throw new DocumentVersioningError('invalid-input');
  if (aRef.documentId !== tRef.documentId) throw new DocumentVersioningError('parent-mismatch');
  if (aRef.generation >= tRef.generation) throw new DocumentVersioningError('invalid-input');
  if (sha256Hex(target) !== tRef.revisionId || sha256Hex(anchorBytes) !== aRef.revisionId) {
    throw new DocumentVersioningError('invalid-input');
  }
  const targetCopy = Buffer.from(target);
  const anchorCopy = Buffer.from(anchorBytes);

  // Phase 1 — always materialize the snapshot candidate for size comparison.
  const snapshot = await encodeSnapshot(targetCopy);
  if (tRef.generation - aRef.generation > MAX_ANCHOR_DISTANCE) return snapshot;

  // Phase 2 — attempt a verified delta; null patch or failed round-trip keeps the snapshot.
  let patch: Buffer | null;
  try {
    patch = await encodeCandidate(Buffer.from(anchorCopy), Buffer.from(targetCopy));
  } catch {
    throw new DocumentVersioningError('corrupt');
  }
  if (patch === null) return snapshot;

  let rebuilt: Buffer;
  try {
    if (!Buffer.isBuffer(patch)) throw new DocumentVersioningError('corrupt');
    rebuilt = await applyDelta(anchorCopy, Buffer.from(patch), targetCopy.length);
  } catch {
    throw new DocumentVersioningError('corrupt');
  }
  if (rebuilt.length !== targetCopy.length || !rebuilt.equals(targetCopy)) {
    throw new DocumentVersioningError('corrupt');
  }

  // Phase 3 — pick the smaller complete envelope (tie favors delta).
  const delta = await encodeDeltaEnvelope(targetCopy.length, aRef, patch);
  return deltaWins(delta.length, snapshot.length) ? delta : snapshot;
}

export function chooseEncoding(target: Buffer, targetRef: RevisionRef, anchor: AnchorInput): Promise<Buffer> {
  return chooseEncodingWithDeltaEncoder(target, targetRef, anchor, encodeDelta);
}