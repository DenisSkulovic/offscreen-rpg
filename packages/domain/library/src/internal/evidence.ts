import { createHash } from 'node:crypto';
import type { Content } from '@offscreen/document-versioning';
import type {
  Authority,
  EvidenceRef,
  GrantTuple,
  MissionScope,
  Visibility,
  ProjectionId,
  Purpose,
  Role,
  RootRef,
  Sha256,
  Slice,
  SourceHandle,
  UUID,
} from '../contracts/index.js';
import type { ConsultationRecord, Passage } from '../contracts/knowledge.js';
import { parsePassage } from '../contracts/knowledge.js';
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

export type EvidenceRelation = ConsultationEvidence['relation'];
export type EvidenceSourceFacts = Readonly<{
  role: Role;
  authority: Authority;
  purpose: Purpose | null;
}>;
export type EvidenceTargetFacts = Readonly<{ role: Role; authority: Authority }>;

const DESCRIPTIVE_CANON_ROLES: ReadonlySet<Role> = new Set([
  'lore',
  'identity',
  'relationship',
  'narrative-thread',
  'source-passage',
]);

/**
 * Single provenance policy (CONTRACT section 2). Source-side rules; independent of target.
 * - reference roles (world/rule) must carry source authority and their own labelled purpose
 *   for every relation, because the selected purpose is part of the source identity.
 * - supports: descriptive canon / canonical source passage, or labelled world/rule reference.
 * - attributed-report: lore with attributed authority only.
 * - inspiration: any otherwise permitted selected source; never factual proof.
 */
export function assertEvidenceSourcePolicy(
  relation: EvidenceRelation,
  source: EvidenceSourceFacts,
): void {
  if (source.role === 'world-reference' || source.role === 'rule-reference') {
    const expected: Purpose = source.role === 'world-reference' ? 'world' : 'rules';
    if (source.authority !== 'source' || source.purpose !== expected) {
      throw new LibraryError('not-eligible');
    }
    if (relation === 'attributed-report') {
      throw new LibraryError('not-eligible');
    }
    return;
  }
  if (relation === 'inspiration') {
    return;
  }
  if (relation === 'attributed-report') {
    if (source.role !== 'lore' || source.authority !== 'attributed') {
      throw new LibraryError('not-eligible');
    }
    return;
  }
  // supports
  if (!DESCRIPTIVE_CANON_ROLES.has(source.role) || source.authority !== 'canon') {
    throw new LibraryError('not-eligible');
  }
}

/** Target-side restrictions; applies identically to creation and revision (resolved metadata). */
export function assertEvidenceTargetPolicy(
  relation: EvidenceRelation,
  target: EvidenceTargetFacts,
): void {
  if (relation === 'supports' && target.role === 'private-possibility') {
    throw new LibraryError('not-eligible');
  }
  if (
    relation === 'attributed-report' &&
    (target.role !== 'lore' || target.authority !== 'attributed')
  ) {
    throw new LibraryError('not-eligible');
  }
}

export function assertSealConsultationSourceRole(
  evidence: ConsultationEvidence,
  source: EvidenceSourceFacts,
): void {
  assertEvidenceSourcePolicy(evidence.relation, source);
}

export function assertConsultationSourceRole(
  target: EvidenceTargetFacts,
  evidence: ConsultationEvidence,
  source: EvidenceSourceFacts,
): void {
  assertEvidenceSourcePolicy(evidence.relation, source);
  assertEvidenceTargetPolicy(evidence.relation, target);
}

/** Positive nonempty range; rejects duplicate exact (consultationId, relation) tuples. */
export function assertEvidenceListShape(list: readonly EvidenceRef[]): void {
  const seen = new Set<string>();
  for (const entry of list) {
    if (!isConsultationEvidence(entry)) {
      continue;
    }
    if (!Number.isSafeInteger(entry.length) || entry.length < 1 || entry.offset < 0) {
      throw new LibraryError('not-eligible');
    }
    const key = `${entry.consultationId}\u0000${entry.relation}`;
    if (seen.has(key)) {
      throw new LibraryError('not-eligible');
    }
    seen.add(key);
  }
}

/** Record-only identity check (no source read); used for repeat entries of an already byte-verified consultation. */
export function verifyConsultationEvidenceBytesAgainstRecord(
  evidence: ConsultationEvidence,
  record: ConsultationRecord,
): void {
  if (
    !handlesEqual(evidence.handle, record.handle) ||
    record.projectionId !== evidence.projectionId ||
    record.offset !== evidence.offset ||
    record.actualLength !== evidence.length ||
    evidence.length < 1 ||
    evidence.sliceSha256 !== record.sliceSha256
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
  if (evidence.offset >= totalLength || evidence.length < 1 || evidence.length > 4096) {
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
/**
 * Candidate provenance decision. A reserved-scene development entry (exact scene) is valid
 * candidate provenance but is not a consultation: it is never read evidence nor factual
 * support. A consultation entry is subject to target policy and list shape. Inspiration is a valid
 * consultation relation but is never factual proof (source policy refuses it as supports).
 */
export function assertCandidateProvenance(
  provenance: readonly EvidenceRef[],
  reservedSceneId: UUID,
  target: EvidenceTargetFacts,
): void {
  if (provenance.length < 1) {
    throw new LibraryError('not-eligible');
  }
  let hasConsultation = false;
  let hasReservedScene = false;
  for (const entry of provenance) {
    if ('kind' in entry && entry.kind === 'reserved-scene') {
      if (entry.sceneId !== reservedSceneId) {
        throw new LibraryError('not-eligible');
      }
      hasReservedScene = true;
      continue;
    }
    if (!isConsultationEvidence(entry)) {
      throw new LibraryError('not-eligible');
    }
    hasConsultation = true;
    assertEvidenceTargetPolicy(entry.relation, target);
  }
  assertEvidenceListShape(provenance);
  if (!hasConsultation && !hasReservedScene) {
    throw new LibraryError('not-eligible');
  }
}

// ---------------------------------------------------------------------------
// Bounded evidence-snapshot codec (private; domain-separated, plain data only).
// ---------------------------------------------------------------------------

export const EVIDENCE_SNAPSHOT_TAG = 'library.evidence-snapshot.v1';

export type EvidenceSnapshotEntry = Readonly<{
  consultationId: UUID;
  scope: MissionScope;
  handle: SourceHandle;
  projectionId: ProjectionId;
  offset: number;
  actualLength: number;
  sliceSha256: Sha256;
  capturedGrantTuples: readonly GrantTuple[];
  /** Selected member identity. */
  libraryId: UUID;
  root: RootRef;
  attachmentId: UUID;
  slotId: UUID;
  memberVersionId: UUID;
  /** Exact scoped D01 document / revision / generation. */
  document: Readonly<{ documentId: string; revisionId: string; generation: number }>;
  /** Exact namespace identity. */
  namespace: Readonly<{
    storageScopeId: UUID;
    namespaceDigest: Sha256;
    descriptor: readonly unknown[];
  }>;
  role: Role;
  authority: Authority;
  visibility: Visibility;
  shelfKind: 'story' | 'reference';
  purpose: Purpose | null;
}>;

export type EvidenceSnapshot = Readonly<{
  tuple: readonly [typeof EVIDENCE_SNAPSHOT_TAG, readonly (readonly unknown[])[]];
  digest: Sha256;
}>;

function snapshotEntryTuple(entry: EvidenceSnapshotEntry): readonly unknown[] {
  const handle = entry.handle;
  return [
    entry.consultationId,
    [
      entry.scope.ownerId,
      entry.scope.campaignId,
      entry.scope.operationId,
      entry.scope.missionId,
    ],
    [
      handle.view.storyRoot.libraryId,
      handle.view.storyRoot.rootId,
      handle.view.storyRoot.digest,
      handle.view.storyRoot.format,
      handle.view.attachments.id,
      handle.view.attachments.digest,
      handle.attachmentId,
      handle.memberVersionId,
    ],
    entry.projectionId,
    entry.offset,
    entry.actualLength,
    entry.sliceSha256,
    entry.capturedGrantTuples.map((grant) => [
      grant[0],
      grant[1],
      grant[2],
      grant[3],
      grant[4],
    ]),
    entry.libraryId,
    [entry.root.libraryId, entry.root.rootId, entry.root.digest, entry.root.format],
    entry.attachmentId,
    entry.slotId,
    entry.memberVersionId,
    [entry.document.documentId, entry.document.revisionId, entry.document.generation],
    [
      entry.namespace.storageScopeId,
      entry.namespace.namespaceDigest,
      [...entry.namespace.descriptor],
    ],
    entry.role,
    entry.authority,
    entry.visibility,
    entry.shelfKind,
    entry.purpose,
  ];
}

/**
 * Deterministic snapshot of the exact evidence a mutation or seal relied on. Entries are sorted
 * by consultation UUID. A repeated consultation ID must be FULL record equal (any difference
 * refuses); it is then represented once. The empty evidence list has a stable digest.
 */
export function buildEvidenceSnapshot(
  entries: readonly EvidenceSnapshotEntry[],
): EvidenceSnapshot {
  const byId = new Map<string, string>();
  const tuples = new Map<string, readonly unknown[]>();
  for (const entry of entries) {
    const tuple = snapshotEntryTuple(entry);
    const json = JSON.stringify(tuple);
    const prior = byId.get(entry.consultationId);
    if (prior !== undefined) {
      if (prior !== json) {
        throw new LibraryError('not-eligible');
      }
      continue;
    }
    byId.set(entry.consultationId, json);
    tuples.set(entry.consultationId, tuple);
  }
  const sortedIds = [...tuples.keys()].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const list = sortedIds.map((id) => tuples.get(id)!);
  const tuple = [EVIDENCE_SNAPSHOT_TAG, list] as const;
  const digest = createHash('sha256')
    .update(UTF8_ENCODER.encode(JSON.stringify(tuple)))
    .digest('hex') as Sha256;
  return { tuple, digest };
}

export function assertEvidenceSnapshotDigest(expected: Sha256, actual: Sha256): void {
  if (typeof expected !== 'string' || typeof actual !== 'string' || expected !== actual) {
    throw new LibraryError('conflict');
  }
}
