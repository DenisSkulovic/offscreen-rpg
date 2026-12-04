import type { ObjectStorage } from '@offscreen/object-storage';
import { applyDelta } from '../encoding/delta.js';
import { inflatePayload, parseEnvelope, type PhysicalHeader } from '../encoding/physical.js';
import { MAX_ANCHOR_DISTANCE, REF_FORMAT, TextVersioningError, type TextRevisionRef } from '../model.js';
import { captureRef, copyRef, decodeRevision, type LogicalRevision } from '../revision.js';
import { getGenesisPhysical, getPhysical } from './origin.js';

export type VerifiedRevision = LogicalRevision & {
  /** Full snapshot the physical object depends on: itself for a snapshot. Never returned to callers. */
  anchor: { ref: TextRevisionRef; bytes: Buffer };
};

const corrupt = (): TextVersioningError => new TextVersioningError('corrupt');

/** Only a fixed-code TextVersioningError ever escapes; anything unexpected on persisted data is corrupt. */
function sanitize(error: unknown): TextVersioningError {
  return error instanceof TextVersioningError ? new TextVersioningError(error.code) : corrupt();
}

async function snapshotBytes(header: PhysicalHeader): Promise<Buffer> {
  if (header.encoding !== 'snapshot') throw corrupt();
  const bytes = await inflatePayload(header);
  if (bytes.length !== header.targetBytes) throw corrupt();
  return bytes;
}

function finish(target: LogicalRevision, anchor: LogicalRevision | null): VerifiedRevision {
  const a = anchor ?? target;
  return {
    ref: copyRef(target.ref),
    parent: target.parent === null ? null : copyRef(target.parent),
    text: target.text,
    bytes: Buffer.from(target.bytes),
    anchor: { ref: copyRef(a.ref), bytes: Buffer.from(a.bytes) },
  };
}

async function reconstruct(
  store: ObjectStorage,
  header: PhysicalHeader,
  expected: TextRevisionRef,
): Promise<VerifiedRevision> {
  if (header.encoding === 'snapshot') {
    return finish(decodeRevision(await snapshotBytes(header), expected), null);
  }

  // Delta path: one same-text earlier full snapshot (second GET), never a chain.
  const distance = expected.generation - header.anchorGeneration;
  if (expected.generation === 1 || distance < 1 || distance > MAX_ANCHOR_DISTANCE) throw corrupt();
  const anchorRef: TextRevisionRef = {
    format: REF_FORMAT,
    textId: expected.textId,
    generation: header.anchorGeneration,
    revisionId: header.anchorRevisionId,
  };
  const anchorHeader = parseEnvelope(await getPhysical(store, anchorRef));
  if (anchorHeader.encoding !== 'snapshot') throw corrupt();
  const anchor = decodeRevision(await snapshotBytes(anchorHeader), anchorRef);
  const patch = await inflatePayload(header);
  const targetBytes = await applyDelta(anchor.bytes, patch, header.targetBytes);
  return finish(decodeRevision(targetBytes, expected), anchor);
}

export async function readVerified(store: ObjectStorage, ref: TextRevisionRef): Promise<VerifiedRevision> {
  try {
    const expected = captureRef(ref);
    const header = parseEnvelope(await getPhysical(store, expected));
    return await reconstruct(store, header, expected);
  } catch (error) {
    throw sanitize(error);
  }
}

/** Reads the genesis object whatever its digest; derives the actual ref. Never falls back or writes. */
export async function readGenesisWinner(store: ObjectStorage, textId: string): Promise<VerifiedRevision> {
  try {
    const header = parseEnvelope(await getGenesisPhysical(store, textId));
    const target = decodeRevision(await snapshotBytes(header));
    if (target.ref.textId !== textId || target.ref.generation !== 1 || target.parent !== null) throw corrupt();
    return finish(target, null);
  } catch (error) {
    throw sanitize(error);
  }
}
