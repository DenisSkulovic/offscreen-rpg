import { createHash } from 'node:crypto';
import type { Content } from '@offscreen/document-versioning';
import type {
  EvidenceRef,
  ProjectionId,
  Role,
  Sha256,
  Slice,
  SourceHandle,
  UUID,
} from '../contracts/index.js';
import type { ConsultationRecord, Passage } from '../contracts/knowledge.js';
import { parsePassage } from '../contracts/knowledge.js';
import type { Mutation } from '../contracts/workbench.js';
import { LibraryError } from '../server/capture.js';

export type ConsultationEvidence = Readonly<{
  handle: SourceHandle;
  relation: 'supports' | 'attributed-report' | 'inspiration';
  projectionId: ProjectionId;
  offset: number;
  length: number;
  consultationId: UUID;
  sliceSha256: Sha256;
}>;

export function isConsultationEvidence(entry: EvidenceRef): entry is ConsultationEvidence {
  return !('kind' in entry);
}

const UTF8_ENCODER = new TextEncoder();
const MAX_SLICE_UTF8_BYTES = 16_384;

function passageFromContent(content: Content): Passage {
  if (
    content.kind !== 'json' ||
    content.schemaId !== 'offscreen.narrative-passage.v1' ||
    typeof content.data !== 'object' ||
    content.data === null ||
    Array.isArray(content.data)
  ) {
    throw new LibraryError('corrupt');
  }
  const record = content.data as { title?: unknown; paragraphs?: unknown };
  return parsePassage({ title: record.title, paragraphs: record.paragraphs });
}

export function projectDocumentContent(
  content: Content,
): Readonly<{ text: string; projectionId: ProjectionId }> {
  if (content.kind === 'markdown') {
    return { text: content.body, projectionId: 'markdown.v1' };
  }
  if (
    content.kind === 'json' &&
    content.schemaId === 'offscreen.narrative-passage.v1'
  ) {
    const passage = passageFromContent(content);
    return {
      text: `${passage.title}\n\n${passage.paragraphs.join('\n\n')}`,
      projectionId: 'passage-text.v1',
    };
  }
  throw new LibraryError('corrupt');
}

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

export function takeEvidenceSlice(
  body: string,
  offset: number,
  length: number,
  projectionId: ProjectionId,
): Slice {
  const scalars = [...body];
  const totalLength = scalars.length;
  if (offset > totalLength) {
    throw new LibraryError('invalid-input');
  }
  if (offset === totalLength) {
    return {
      projectionId,
      text: '',
      offset,
      actualLength: 0,
      totalLength,
      nextOffset: null,
    };
  }

  const collected: string[] = [];
  let actualLength = 0;
  let byteCount = 0;
  for (
    let index = offset;
    index < scalars.length && actualLength < length;
    index += 1
  ) {
    const piece = scalars[index]!;
    const pieceBytes = utf8ByteLength(piece);
    if (byteCount + pieceBytes > MAX_SLICE_UTF8_BYTES) {
      break;
    }
    collected.push(piece);
    byteCount += pieceBytes;
    actualLength += 1;
  }

  const text = collected.join('');
  const endOffset = offset + actualLength;
  const nextOffset = endOffset >= totalLength ? null : endOffset;
  return {
    projectionId,
    text,
    offset,
    actualLength,
    totalLength,
    nextOffset,
  };
}

export function sha256Utf8Slice(text: string): Sha256 {
  return createHash('sha256')
    .update(UTF8_ENCODER.encode(text))
    .digest('hex') as Sha256;
}

function handlesEqual(left: SourceHandle, right: SourceHandle): boolean {
  return (
    left.view.storyRoot.libraryId === right.view.storyRoot.libraryId &&
    left.view.storyRoot.rootId === right.view.storyRoot.rootId &&
    left.view.storyRoot.digest === right.view.storyRoot.digest &&
    left.view.storyRoot.format === right.view.storyRoot.format &&
    left.view.attachments.id === right.view.attachments.id &&
    left.view.attachments.digest === right.view.attachments.digest &&
    left.attachmentId === right.attachmentId &&
    left.memberVersionId === right.memberVersionId
  );
}

export function assertSealConsultationSourceRole(
  evidence: ConsultationEvidence,
  sourceRole: Role,
): void {
  if (sourceRole === 'private-possibility' && evidence.relation === 'supports') {
    throw new LibraryError('not-eligible');
  }
}

export function assertConsultationSourceRole(
  mutation: Mutation,
  evidence: ConsultationEvidence,
  sourceRole: Role,
): void {
  if (
    sourceRole === 'private-possibility' &&
    evidence.relation === 'supports'
  ) {
    throw new LibraryError('not-eligible');
  }
  if (
    mutation.kind === 'create-candidate' &&
    mutation.role === 'private-possibility' &&
    evidence.relation === 'supports'
  ) {
    throw new LibraryError('not-eligible');
  }
  if (
    evidence.relation === 'attributed-report' &&
    mutation.kind === 'create-candidate' &&
    mutation.role !== 'attributed-lore'
  ) {
    throw new LibraryError('not-eligible');
  }
}

export function verifyConsultationEvidenceBytes(
  evidence: ConsultationEvidence,
  record: ConsultationRecord,
  projected: Readonly<{ text: string; projectionId: ProjectionId }>,
): void {
  if (!handlesEqual(evidence.handle, record.handle)) {
    throw new LibraryError('not-eligible');
  }
  if (record.projectionId !== evidence.projectionId) {
    throw new LibraryError('not-eligible');
  }
  if (record.offset !== evidence.offset) {
    throw new LibraryError('not-eligible');
  }
  if (record.actualLength !== evidence.length) {
    throw new LibraryError('not-eligible');
  }
  if (projected.projectionId !== evidence.projectionId) {
    throw new LibraryError('not-eligible');
  }

  const totalLength = [...projected.text].length;
  if (evidence.offset > totalLength) {
    throw new LibraryError('not-eligible');
  }
  if (evidence.offset === totalLength && evidence.length !== 0) {
    throw new LibraryError('not-eligible');
  }
  if (evidence.offset < totalLength && (evidence.length < 1 || evidence.length > 4096)) {
    throw new LibraryError('not-eligible');
  }

  const slice = takeEvidenceSlice(
    projected.text,
    evidence.offset,
    evidence.length,
    projected.projectionId,
  );
  const digest = sha256Utf8Slice(slice.text);
  if (digest !== evidence.sliceSha256 || digest !== record.sliceSha256) {
    throw new LibraryError('not-eligible');
  }
  if (slice.projectionId !== record.projectionId) {
    throw new LibraryError('not-eligible');
  }
  if (slice.offset !== record.offset || slice.actualLength !== record.actualLength) {
    throw new LibraryError('not-eligible');
  }
}