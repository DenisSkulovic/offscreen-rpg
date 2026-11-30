import { createHash } from 'node:crypto';
import { canonicalBytes } from './canonical.js';
import {
  DocumentVersioningError,
  MAX_LOGICAL_RECORD_BYTES,
  captureContent,
  captureRecord,
  captureRef,
  type Content,
  type RevisionRecord,
  type RevisionRef,
} from './model.js';

export type LogicalRevision = { record: RevisionRecord; ref: RevisionRef; bytes: Buffer };

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function build(record: RevisionRecord, bytes: Buffer): LogicalRevision {
  const ref: RevisionRef = {
    documentId: record.documentId,
    revisionId: sha256Hex(bytes),
    generation: record.generation,
  };
  return { record, ref, bytes };
}

export function encodeRecord(record: RevisionRecord): LogicalRevision {
  const captured = captureRecord(record);
  const bytes = canonicalBytes(captured);
  return build(captured, bytes);
}

const corrupt = (): DocumentVersioningError => new DocumentVersioningError('corrupt');

export function decodeRecord(bytes: Uint8Array, expected?: RevisionRef): LogicalRevision {
  const wanted = expected === undefined ? undefined : captureRef(expected);
  let result: LogicalRevision;
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_LOGICAL_RECORD_BYTES) throw corrupt();
    const input = Buffer.from(bytes); // private copy; the caller may mutate its own view
    if (input.length >= 3 && input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf) throw corrupt();
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
    const record = captureRecord(JSON.parse(text) as unknown);
    const canonical = canonicalBytes(record);
    if (!canonical.equals(input)) throw corrupt();
    result = build(record, input);
  } catch {
    throw corrupt();
  }
  if (
    wanted !== undefined &&
    (result.ref.documentId !== wanted.documentId ||
      result.ref.generation !== wanted.generation ||
      result.ref.revisionId !== wanted.revisionId)
  ) {
    throw corrupt();
  }
  return result;
}

export function sameContent(a: Content, b: Content): boolean {
  const left = captureContent(a);
  const right = captureContent(b);
  if (left.kind !== right.kind) return false;
  if (left.kind === 'json' && right.kind === 'json' && left.schemaId !== right.schemaId) return false;
  return canonicalBytes(left).equals(canonicalBytes(right));
}
