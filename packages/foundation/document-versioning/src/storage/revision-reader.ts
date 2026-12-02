import type { ObjectStorage } from '@offscreen/object-storage';
import { applyDelta } from '../encoding/delta.js';
import { decodeRecord, type LogicalRevision } from '../logical/logical-record.js';
import {
  DocumentVersioningError,
  MAX_ANCHOR_DISTANCE,
  type RevisionRecord,
  type RevisionRef,
} from '../model.js';
import { captureRef, compatibleContent } from '../validation.js';
import { getGenesisPhysical, getPhysical } from './origin.js';
import { inflatePayload, parseEnvelope, type PhysicalHeader } from '../encoding/physical.js';

export type VerifiedRevision = {
  record: RevisionRecord;
  ref: RevisionRef;
  bytes: Buffer;
  anchor: { ref: RevisionRef; bytes: Buffer };
};

const corrupt = (): DocumentVersioningError => new DocumentVersioningError('corrupt');

/** Only fixed-code DocumentVersioningError ever escapes; anything else is corrupt. */
function sanitize(error: unknown): DocumentVersioningError {
  return error instanceof DocumentVersioningError ? new DocumentVersioningError(error.code) : corrupt();
}

async function snapshotBytes(header: PhysicalHeader): Promise<Buffer> {
  if (header.encoding !== 'snapshot') throw corrupt();
  const bytes = await inflatePayload(header);
  if (bytes.length !== header.targetBytes) throw corrupt();
  return bytes;
}

function copyRef(ref: RevisionRef): RevisionRef {
  return { documentId: ref.documentId, revisionId: ref.revisionId, generation: ref.generation };
}

function finish(target: LogicalRevision, anchor: LogicalRevision | null): VerifiedRevision {
  const a = anchor ?? target;
  return {
    record: target.record,
    ref: copyRef(target.ref),
    bytes: Buffer.from(target.bytes),
    anchor: { ref: copyRef(a.ref), bytes: Buffer.from(a.bytes) },
  };
}

async function reconstruct(
  store: ObjectStorage,
  header: PhysicalHeader,
  expected: RevisionRef,
): Promise<VerifiedRevision> {
  if (header.encoding === 'snapshot') {
    const target = decodeRecord(await snapshotBytes(header), expected);
    return finish(target, null);
  }

  // Delta path: verify anchor distance, fetch anchor snapshot (second GET), apply patch, check content compatibility.
  const distance = expected.generation - header.anchorGeneration;
  if (expected.generation === 1 || distance < 1 || distance > MAX_ANCHOR_DISTANCE) throw corrupt();
  const anchorRef: RevisionRef = {
    documentId: expected.documentId,
    generation: header.anchorGeneration,
    revisionId: header.anchorRevisionId,
  };
  const anchorHeader = parseEnvelope(await getPhysical(store, anchorRef));
  if (anchorHeader.encoding !== 'snapshot') throw corrupt();
  const anchor = decodeRecord(await snapshotBytes(anchorHeader), anchorRef);
  const patch = await inflatePayload(header);
  const targetBytes = await applyDelta(anchor.bytes, patch, header.targetBytes);
  const target = decodeRecord(targetBytes, expected);
  if (!compatibleContent(anchor.record.content, target.record.content)) throw corrupt();
  return finish(target, anchor);
}

export async function readVerified(store: ObjectStorage, ref: RevisionRef): Promise<VerifiedRevision> {
  try {
    const expected = captureRef(ref);
    const header = parseEnvelope(await getPhysical(store, expected));
    return await reconstruct(store, header, expected);
  } catch (error) {
    throw sanitize(error);
  }
}

/** Reads the genesis object whatever its digest; derives the actual ref. Never falls back or writes. */
export async function readGenesisWinner(store: ObjectStorage, documentId: string): Promise<VerifiedRevision> {
  try {
    const header = parseEnvelope(await getGenesisPhysical(store, documentId));
    const target = decodeRecord(await snapshotBytes(header));
    if (target.record.documentId !== documentId || target.record.generation !== 1 || target.record.parent !== null) {
      throw corrupt();
    }
    return finish(target, null);
  } catch (error) {
    throw sanitize(error);
  }
}