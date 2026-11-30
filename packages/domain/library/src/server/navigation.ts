import { createHash } from 'node:crypto';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, eq, sql } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import type { Database, Transaction } from '@offscreen/db';
import {
  DocumentVersioningError,
  type Content,
  type RevisionRef as D01RevisionRef,
} from '@offscreen/document-versioning';
import type {
  ArtifactRef,
  ArtifactRead,
  ArtifactSummary,
  Authority,
  BrowseInput,
  CompareInput,
  CompareResult,
  Cursor,
  Descriptor,
  FindInput,
  GrantTuple,
  InvocationId,
  KnowledgeView,
  MissionScope,
  MutationReceipt,
  Page,
  Passage,
  ProjectionId,
  Purpose,
  Range,
  ReadInput,
  ReadResult,
  Role,
  RootRef,
  Sha256,
  Selection,
  Shelf,
  Slice,
  SourceHandle,
  StageSnapshot,
  UUID,
  Visibility,
} from '../contracts/index.js';
import {
  isAllowedMetadataTriple,
  parseSourceHandle,
} from '../contracts/identity.js';
import { parseMemberMetadata } from '../contracts/identity.js';
import {
  parseArtifactRef,
  parseBrowseInput,
  parseCompareInput,
  parseDescriptor,
  parseFindInput,
  parsePassage,
  parseRange,
  parseShelf,
} from '../contracts/knowledge.js';
import {
  createNamespaceResolver,
  type NamespaceDescriptorTuple,
} from '../internal/namespace.js';
import {
  cursorMatchesBrowseRequest,
  cursorMatchesFindRequest,
  fitPageToSerializedByteCap,
  prefixDescendantRange,
  sortGrantAttachmentIds,
} from '../internal/selection.js';
import { libraryPolicy } from '../internal/transaction.js';
import {
  libraryActiveArtifact,
  libraryAdoption,
  libraryArtifactVersion,
  libraryAttachment,
  libraryAttachmentGrant,
  libraryAttachmentSet,
  libraryMutation,
  libraryRelease,
  libraryRoot,
  libraryScope,
  libraryStage,
} from '../persistence/schema.js';
import type {
  AuthorityPort,
  NamespaceConfig,
  NamespaceRef,
  OwnedCampaignRef,
  ReadBinding,
  TrustedReadScope,
} from './access.js';
import { LibraryError } from './capture.js';
import { commitmentNamespace } from './identity-codec.js';

type NavigationPersistenceSchema = {
  libraryAdoption: typeof libraryAdoption;
  libraryActiveArtifact: typeof libraryActiveArtifact;
  libraryArtifactVersion: typeof libraryArtifactVersion;
  libraryAttachment: typeof libraryAttachment;
  libraryAttachmentGrant: typeof libraryAttachmentGrant;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryMutation: typeof libraryMutation;
  libraryRelease: typeof libraryRelease;
  libraryRoot: typeof libraryRoot;
  libraryScope: typeof libraryScope;
  libraryStage: typeof libraryStage;
};

type LibraryQueryTx = NodePgTransaction<
  NavigationPersistenceSchema,
  ExtractTablesWithRelations<NavigationPersistenceSchema>
>;

function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type NavigationDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
}>;

export type BoundMissionReadScope = Readonly<{
  kind: 'mission';
  scope: MissionScope;
  view: KnowledgeView;
}>;

export type BoundHistoryReadScope = Readonly<{
  kind: 'history';
  campaign: OwnedCampaignRef;
  sceneId: UUID;
  view: KnowledgeView;
}>;

const GENERATION_MAX = 9_007_199_254_740_991n;

type ResolvedShelf =
  | Readonly<{
      kind: 'story';
      attachmentId: UUID;
      libraryId: UUID;
      root: RootRef;
      ordinal: number;
    }>
  | Readonly<{
      kind: 'reference';
      attachmentId: UUID;
      alias: string;
      purpose: Purpose;
      libraryId: UUID;
      root: RootRef;
      ordinal: number;
      releaseId: UUID;
      label: string;
    }>;

type MembershipRow = Readonly<{
  path: string;
  slotId: UUID;
  scopeId: UUID;
  documentId: UUID;
  versionId: UUID;
  revisionId: string;
  generation: bigint;
  title: string;
  role: Role;
  authority: Authority;
  visibility: Visibility;
}>;

function assertBoundMission(
  bound: BoundMissionReadScope,
): asserts bound is BoundMissionReadScope & { kind: 'mission' } {
  if (bound.kind !== 'mission') {
    throw new LibraryError('invalid-input');
  }
}

function assertBoundHistory(
  bound: BoundHistoryReadScope,
): asserts bound is BoundHistoryReadScope & { kind: 'history' } {
  if (bound.kind !== 'history') {
    throw new LibraryError('invalid-input');
  }
}

const UTF8_ENCODER = new TextEncoder();
const COMPARE_SLICE_LENGTH = 4096;
const MAX_SLICE_UTF8_BYTES = 16_384;

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

function sha256Utf8(text: string): Sha256 {
  return createHash('sha256').update(UTF8_ENCODER.encode(text)).digest('hex') as Sha256;
}

function viewsMatch(expected: KnowledgeView, actual: KnowledgeView): boolean {
  return (
    expected.storyRoot.libraryId === actual.storyRoot.libraryId &&
    expected.storyRoot.rootId === actual.storyRoot.rootId &&
    expected.storyRoot.digest === actual.storyRoot.digest &&
    expected.storyRoot.format === actual.storyRoot.format &&
    expected.attachments.id === actual.attachments.id &&
    expected.attachments.digest === actual.attachments.digest
  );
}

function assertHandleView(handle: SourceHandle, view: KnowledgeView): void {
  if (!viewsMatch(view, handle.view)) {
    throw new LibraryError('invalid-input');
  }
}

function invokeDocumentVersioning(error: unknown): never {
  if (error instanceof DocumentVersioningError) {
    if (error.code === 'missing') {
      throw new LibraryError('unavailable');
    }
    if (error.code === 'busy') {
      throw new LibraryError('busy');
    }
    throw new LibraryError('unavailable');
  }
  throw error;
}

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

function projectedReadText(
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

function parseMissionReadInput(value: unknown): ReadInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new LibraryError('invalid-input');
  }
  const record = value as Record<string, unknown>;
  try {
    const handle = parseSourceHandle(record.handle);
    if (
      typeof record.offset !== 'number' ||
      !Number.isSafeInteger(record.offset) ||
      record.offset < 0
    ) {
      throw new LibraryError('invalid-input');
    }
    if (typeof record.length !== 'number' || !Number.isSafeInteger(record.length)) {
      throw new LibraryError('invalid-input');
    }
    return {
      handle,
      offset: record.offset,
      length: record.length,
    };
  } catch (error) {
    if (error instanceof LibraryError) {
      throw error;
    }
    throw new LibraryError('invalid-input');
  }
}

function validateReadLength(offset: number, length: number, totalLength: number): void {
  if (offset > totalLength) {
    throw new LibraryError('invalid-input');
  }
  if (offset === totalLength) {
    return;
  }
  if (length < 1 || length > 4096) {
    throw new LibraryError('invalid-input');
  }
}

function grantsChanged(
  captured: readonly GrantTuple[],
  current: readonly GrantTuple[],
): boolean {
  if (captured.length !== current.length) {
    return true;
  }
  return captured.some(
    (grant, index) =>
      current[index] === undefined ||
      current[index]![0] !== grant[0] ||
      current[index]![1] !== grant[1] ||
      current[index]![2] !== grant[2] ||
      current[index]![3] !== grant[3] ||
      current[index]![4] !== grant[4],
  );
}

function grantsEqual(
  left: readonly GrantTuple[],
  right: readonly GrantTuple[],
): boolean {
  return !grantsChanged(left, right);
}

function grantTuplesFromStageRow(
  row: typeof libraryStage.$inferSelect,
): GrantTuple[] {
  const stored = row.capturedGrantTuples;
  if (!Array.isArray(stored)) {
    throw new LibraryError('corrupt');
  }
  return stored as GrantTuple[];
}

type LoadedMissionStage = Readonly<{
  row: typeof libraryStage.$inferSelect;
  grants: GrantTuple[];
}>;

async function loadMissionStageRow(
  tx: Transaction,
  binding: ReadBinding & { kind: 'mission' },
  view: KnowledgeView,
): Promise<LoadedMissionStage> {
  const [stageRow] = await libraryQuery(tx)
    .select()
    .from(libraryStage)
    .where(eq(libraryStage.missionId, binding.scope.missionId));
  if (stageRow === undefined) {
    throw new LibraryError('corrupt');
  }
  const grants = grantTuplesFromStageRow(stageRow);
  if (stageRow.operationId !== binding.activeOperationId) {
    throw new LibraryError('not-eligible');
  }
  if (
    stageRow.missionId !== binding.scope.missionId ||
    stageRow.operationId !== binding.scope.operationId ||
    stageRow.campaignId !== binding.scope.campaignId ||
    stageRow.ownerId !== binding.scope.ownerId
  ) {
    throw new LibraryError('not-eligible');
  }
  if (
    stageRow.storyLibraryId !== view.storyRoot.libraryId ||
    stageRow.storyRootId !== view.storyRoot.rootId ||
    stageRow.attachmentSetId !== view.attachments.id
  ) {
    throw new LibraryError('not-eligible');
  }
  if (!grantsEqual(grants, binding.grants)) {
    throw new LibraryError('not-eligible');
  }
  return { row: stageRow, grants };
}

async function assertOpenMissionStage(
  tx: Transaction,
  binding: ReadBinding & { kind: 'mission' },
  view: KnowledgeView,
): Promise<LoadedMissionStage> {
  const loaded = await loadMissionStageRow(tx, binding, view);
  if (loaded.row.state !== 'open') {
    throw new LibraryError('not-eligible');
  }
  return loaded;
}

type SelectedArtifact = Readonly<{
  ref: ArtifactRef;
  stageId: UUID;
  artifactKind: 'scratch' | 'candidate';
  scopeId: UUID;
  documentId: UUID;
  versionId: UUID;
  revisionId: string;
  generation: bigint;
  targetPath: string | null;
  targetSlotId: UUID | null;
  targetBaseVersionId: UUID | null;
  summary: ArtifactSummary;
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: D01RevisionRef;
}>;

function artifactSummaryFromVersionRow(
  ref: ArtifactRef,
  row: typeof libraryArtifactVersion.$inferSelect,
): ArtifactSummary {
  const revision = {
    documentId: String(row.documentId),
    revisionId: revisionIdFromSql(String(row.revisionId)),
    generation: generationFromSql(row.generation),
  };
  if (row.kind === 'scratch') {
    const metadata = parseMemberMetadata(row.metadata);
    return {
      kind: 'scratch',
      artifact: ref,
      title: metadata.title,
      revision,
    };
  }
  if (row.kind !== 'candidate') {
    throw new LibraryError('corrupt');
  }
  if (row.targetPath === null) {
    throw new LibraryError('corrupt');
  }
  return {
    kind: 'candidate',
    artifact: ref,
    targetPath: row.targetPath,
    baseVersionId:
      row.targetBaseVersionId === null
        ? null
        : (String(row.targetBaseVersionId) as UUID),
    metadata: parseMemberMetadata(row.metadata),
    revision,
  };
}

function artifactsMatch(left: SelectedArtifact, right: SelectedArtifact): boolean {
  return (
    left.ref.stageId === right.ref.stageId &&
    left.ref.artifactId === right.ref.artifactId &&
    left.ref.versionId === right.ref.versionId &&
    left.artifactKind === right.artifactKind &&
    left.scopeId === right.scopeId &&
    left.documentId === right.documentId &&
    left.versionId === right.versionId &&
    left.revisionId === right.revisionId &&
    left.generation === right.generation &&
    left.targetPath === right.targetPath &&
    left.targetSlotId === right.targetSlotId &&
    left.targetBaseVersionId === right.targetBaseVersionId
  );
}

async function selectMissionArtifact(
  tx: Transaction,
  binding: ReadBinding & { kind: 'mission' },
  view: KnowledgeView,
  ref: ArtifactRef,
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedArtifact> {
  const { row: stageRow } = await assertOpenMissionStage(tx, binding, view);
  if (ref.stageId !== stageRow.id) {
    throw new LibraryError('not-found');
  }

  const [pointer] = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, ref.stageId),
        eq(libraryActiveArtifact.artifactId, ref.artifactId),
      ),
    );
  if (pointer === undefined) {
    throw new LibraryError('not-found');
  }
  if (String(pointer.versionId) !== ref.versionId) {
    throw new LibraryError('not-found');
  }

  const [versionRow] = await libraryQuery(tx)
    .select()
    .from(libraryArtifactVersion)
    .where(
      and(
        eq(libraryArtifactVersion.stageId, ref.stageId),
        eq(libraryArtifactVersion.artifactId, ref.artifactId),
        eq(libraryArtifactVersion.versionId, ref.versionId),
      ),
    );
  if (versionRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (versionRow.scopeId !== stageRow.storyScopeId) {
    throw new LibraryError('not-eligible');
  }

  const namespace = await loadScopeNamespace(
    tx,
    versionRow.scopeId as UUID,
    namespaces,
  );
  const d01Ref: D01RevisionRef = {
    documentId: String(versionRow.documentId),
    revisionId: revisionIdFromSql(String(versionRow.revisionId)),
    generation: generationFromSql(versionRow.generation),
  };

  return {
    ref,
    stageId: ref.stageId,
    artifactKind: versionRow.kind as 'scratch' | 'candidate',
    scopeId: String(versionRow.scopeId) as UUID,
    documentId: String(versionRow.documentId) as UUID,
    versionId: String(versionRow.versionId) as UUID,
    revisionId: String(versionRow.revisionId),
    generation: versionRow.generation,
    targetPath: versionRow.targetPath ?? null,
    targetSlotId:
      versionRow.targetSlotId === null
        ? null
        : (String(versionRow.targetSlotId) as UUID),
    targetBaseVersionId:
      versionRow.targetBaseVersionId === null
        ? null
        : (String(versionRow.targetBaseVersionId) as UUID),
    summary: artifactSummaryFromVersionRow(ref, versionRow),
    namespaceRef: namespace.namespaceRef,
    descriptor: namespace.descriptor,
    d01Ref,
  };
}

async function listActiveArtifactSummaries(
  tx: Transaction,
  stageId: UUID,
): Promise<ArtifactSummary[]> {
  const pointers = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(eq(libraryActiveArtifact.stageId, stageId));

  const summaries: ArtifactSummary[] = [];
  for (const pointer of pointers) {
    const ref: ArtifactRef = {
      stageId,
      artifactId: pointer.artifactId as UUID,
      versionId: pointer.versionId as UUID,
    };
    const [versionRow] = await libraryQuery(tx)
      .select()
      .from(libraryArtifactVersion)
      .where(
        and(
          eq(libraryArtifactVersion.stageId, stageId),
          eq(libraryArtifactVersion.artifactId, ref.artifactId),
          eq(libraryArtifactVersion.versionId, ref.versionId),
        ),
      );
    if (versionRow === undefined) {
      throw new LibraryError('corrupt');
    }
    summaries.push(artifactSummaryFromVersionRow(ref, versionRow));
  }
  return summaries;
}

type SelectedMember = Readonly<{
  row: MembershipRow;
  libraryId: UUID;
  ordinal: number;
  attachmentId: UUID;
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: D01RevisionRef;
}>;

function takeScalarSlice(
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

async function loadScopeNamespace(
  tx: Transaction,
  scopeId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<Readonly<{ namespaceRef: NamespaceRef; descriptor: NamespaceDescriptorTuple }>> {
  const matches = namespaces.filter((entry) => entry.scopeId === scopeId);
  if (matches.length !== 1) {
    throw new LibraryError('conflict');
  }
  const config = matches[0]!;
  const commitment = commitmentNamespace({
    scopeId: config.scopeId,
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
  });
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  if (
    scope === undefined ||
    scope.namespaceDescriptor !== commitment.canonical ||
    scope.namespaceDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  return {
    namespaceRef: {
      storageScopeId: scopeId,
      namespaceDigest: commitment.digest,
    },
    descriptor: JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple,
  };
}

async function selectMemberAtOrdinal(
  tx: Transaction,
  libraryId: UUID,
  ordinal: number,
  memberVersionId: UUID,
  attachmentId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedMember> {
  const supplied = await libraryQuery(tx).execute(sql`
    SELECT
      s.path,
      s.id AS slot_id,
      s.scope_id,
      s.document_id,
      s.born_ordinal,
      v.id AS version_id,
      v.revision_id,
      v.generation,
      v.title,
      v.role,
      v.authority,
      v.visibility
    FROM library_member_version v
    INNER JOIN library_member_slot s
      ON s.library_id = v.library_id
      AND s.id = v.slot_id
      AND s.scope_id = v.scope_id
      AND s.document_id = v.document_id
    WHERE v.library_id = ${libraryId}
      AND v.id = ${memberVersionId}
  `);
  const suppliedRows = supplied.rows as Array<Record<string, unknown>>;
  if (suppliedRows.length !== 1 || suppliedRows[0] === undefined) {
    throw new LibraryError('not-found');
  }
  const suppliedRow = suppliedRows[0]!;

  const newest = await libraryQuery(tx).execute(sql`
  SELECT v.id AS version_id
  FROM library_member_slot s
  LEFT JOIN LATERAL (
    SELECT id
    FROM library_member_version v
    WHERE v.library_id = s.library_id
      AND v.slot_id = s.id
      AND v.ordinal <= ${ordinal}
    ORDER BY v.ordinal DESC
    LIMIT 1
  ) v ON true
  WHERE s.library_id = ${libraryId}
    AND s.id = ${suppliedRow.slot_id}
    AND s.born_ordinal <= ${ordinal}
  `);
  const newestRows = newest.rows as Array<Record<string, unknown>>;
  if (newestRows.length !== 1 || newestRows[0] === undefined) {
    throw new LibraryError('corrupt');
  }
  const newestId = newestRows[0].version_id;
  if (newestId === undefined || newestId === null) {
    throw new LibraryError('corrupt');
  }
  if (String(newestId) !== String(suppliedRow.version_id)) {
    throw new LibraryError('not-found');
  }

  const row: MembershipRow = {
    path: String(suppliedRow.path),
    slotId: String(suppliedRow.slot_id) as UUID,
    scopeId: String(suppliedRow.scope_id) as UUID,
    documentId: String(suppliedRow.document_id) as UUID,
    versionId: String(suppliedRow.version_id) as UUID,
    revisionId: String(suppliedRow.revision_id),
    generation: BigInt(String(suppliedRow.generation)),
    title: String(suppliedRow.title),
    role: String(suppliedRow.role) as Role,
    authority: String(suppliedRow.authority) as Authority,
    visibility: String(suppliedRow.visibility) as Visibility,
  };

  if (!isAllowedMetadataTriple(row.role, row.authority, row.visibility)) {
    throw new LibraryError('not-eligible');
  }

  const namespace = await loadScopeNamespace(tx, row.scopeId, namespaces);
  const d01Ref: D01RevisionRef = {
    documentId: row.documentId,
    revisionId: revisionIdFromSql(row.revisionId),
    generation: generationFromSql(row.generation),
  };

  return {
    row,
    libraryId,
    ordinal,
    attachmentId,
    namespaceRef: namespace.namespaceRef,
    descriptor: namespace.descriptor,
    d01Ref,
  };
}

async function selectMissionMember(
  tx: Transaction,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  handle: SourceHandle,
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedMember> {
  assertHandleView(handle, view);
  const shelf = await resolveShelf(tx, view, grants, handle.attachmentId);
  return selectMemberAtOrdinal(
    tx,
    shelf.libraryId,
    shelf.ordinal,
    handle.memberVersionId,
    handle.attachmentId,
    namespaces,
  );
}

async function selectHistoryPassageMember(
  tx: Transaction,
  bound: BoundHistoryReadScope,
  binding: ReadBinding & { kind: 'history' },
  namespaces: readonly NamespaceConfig[],
): Promise<SelectedMember> {
  if (!viewsMatch(bound.view, binding.view)) {
    throw new LibraryError('conflict');
  }
  if (binding.sceneId !== bound.sceneId) {
    throw new LibraryError('conflict');
  }
  if (
    binding.campaign.ownerId !== bound.campaign.ownerId ||
    binding.campaign.campaignId !== bound.campaign.campaignId
  ) {
    throw new LibraryError('conflict');
  }
  assertHandleView(binding.passageHandle, bound.view);

  const [adoptionRow] = await libraryQuery(tx)
    .select()
    .from(libraryAdoption)
    .where(
      and(
        eq(libraryAdoption.receiptId, binding.adoption.id),
        eq(libraryAdoption.receiptDigest, binding.adoption.digest),
        eq(libraryAdoption.passageMemberVersionId, binding.passageHandle.memberVersionId),
        eq(libraryAdoption.passageLibraryId, bound.view.storyRoot.libraryId),
      ),
    );
  if (adoptionRow === undefined) {
    throw new LibraryError('not-found');
  }

  const member = await selectMemberAtOrdinal(
    tx,
    bound.view.storyRoot.libraryId,
    adoptionRow.admittedOrdinal,
    binding.passageHandle.memberVersionId,
    binding.passageHandle.attachmentId,
    namespaces,
  );

  if (binding.passage.storageScopeId !== member.row.scopeId) {
    throw new LibraryError('conflict');
  }
  if (binding.passage.revision.documentId !== member.row.documentId) {
    throw new LibraryError('conflict');
  }
  if (
    binding.passage.revision.revisionId !==
    revisionIdFromSql(member.row.revisionId)
  ) {
    throw new LibraryError('conflict');
  }
  if (
    binding.passage.revision.generation !== generationFromSql(member.row.generation)
  ) {
    throw new LibraryError('conflict');
  }

  return member;
}

function membersMatch(left: SelectedMember, right: SelectedMember): boolean {
  return (
    left.libraryId === right.libraryId &&
    left.ordinal === right.ordinal &&
    left.attachmentId === right.attachmentId &&
    left.row.versionId === right.row.versionId &&
    left.row.slotId === right.row.slotId &&
    left.row.documentId === right.row.documentId &&
    left.row.revisionId === right.row.revisionId &&
    left.row.generation === right.row.generation &&
    left.namespaceRef.storageScopeId === right.namespaceRef.storageScopeId &&
    left.namespaceRef.namespaceDigest === right.namespaceRef.namespaceDigest
  );
}

function revisionIdFromSql(value: string): Sha256 {
  const hex = value.replaceAll('-', '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new LibraryError('corrupt');
  }
  return hex.padStart(64, '0') as Sha256;
}

function generationFromSql(value: bigint): number {
  if (value < 1n || value > GENERATION_MAX) {
    throw new LibraryError('corrupt');
  }
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new LibraryError('corrupt');
  }
  return Number(value);
}

function rootRefFromRow(
  libraryId: UUID,
  row: typeof libraryRoot.$inferSelect,
): RootRef {
  if (row.format !== 'library.root.v1') {
    throw new LibraryError('corrupt');
  }
  return {
    libraryId,
    rootId: row.id as UUID,
    digest: row.digest as Sha256,
    format: 'library.root.v1',
  };
}

async function loadAttachmentSet(
  tx: Transaction,
  view: KnowledgeView,
): Promise<typeof libraryAttachmentSet.$inferSelect> {
  const [setRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(
      and(
        eq(libraryAttachmentSet.id, view.attachments.id),
        eq(libraryAttachmentSet.digest, view.attachments.digest),
      ),
    );
  if (setRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (setRow.storyLibraryId !== view.storyRoot.libraryId) {
    throw new LibraryError('conflict');
  }
  return setRow;
}

async function loadRootOrdinal(
  tx: Transaction,
  libraryId: UUID,
  root: RootRef,
): Promise<{ row: typeof libraryRoot.$inferSelect; ordinal: number }> {
  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, libraryId),
        eq(libraryRoot.id, root.rootId),
        eq(libraryRoot.digest, root.digest),
        eq(libraryRoot.format, 'library.root.v1'),
      ),
    );
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  return { row, ordinal: row.ordinal };
}

async function resolveShelf(
  tx: Transaction,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  attachmentId: UUID,
): Promise<ResolvedShelf> {
  const setRow = await loadAttachmentSet(tx, view);

  if (attachmentId === setRow.storyAttachmentId) {
    if (
      view.storyRoot.libraryId !== setRow.storyLibraryId ||
      view.storyRoot.format !== 'library.root.v1'
    ) {
      throw new LibraryError('conflict');
    }
    const { row, ordinal } = await loadRootOrdinal(tx, view.storyRoot.libraryId, view.storyRoot);
    return {
      kind: 'story',
      attachmentId: setRow.storyAttachmentId as UUID,
      libraryId: view.storyRoot.libraryId,
      root: rootRefFromRow(view.storyRoot.libraryId, row),
      ordinal,
    };
  }

  const [attachmentRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachment)
    .where(
      and(eq(libraryAttachment.setId, setRow.id), eq(libraryAttachment.id, attachmentId)),
    );
  if (attachmentRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (attachmentRow.setId !== setRow.id) {
    throw new LibraryError('not-found');
  }

  const grantTuple = grants.find((grant) => grant[0] === attachmentId);
  if (grantTuple === undefined) {
    throw new LibraryError('not-eligible');
  }

  const [releaseRow] = await libraryQuery(tx)
    .select()
    .from(libraryRelease)
    .where(eq(libraryRelease.id, attachmentRow.releaseId));
  if (releaseRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (releaseRow.id !== grantTuple[1] || releaseRow.epoch !== grantTuple[2]) {
    throw new LibraryError('not-eligible');
  }
  if (releaseRow.eligibility === 'withdrawn') {
    throw new LibraryError('not-eligible');
  }

  const [rootRow] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, releaseRow.libraryId),
        eq(libraryRoot.ordinal, releaseRow.ordinal),
        eq(libraryRoot.id, releaseRow.rootId),
      ),
    );
  if (rootRow === undefined) {
    throw new LibraryError('corrupt');
  }

  const [grantRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentGrant)
    .where(
      and(
        eq(libraryAttachmentGrant.setId, setRow.id),
        eq(libraryAttachmentGrant.attachmentId, attachmentId),
      ),
    );
  if (grantRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (
    grantRow.grantId !== grantTuple[3] ||
    grantRow.epoch !== grantTuple[4] ||
    grantRow.state !== 'active'
  ) {
    throw new LibraryError('not-eligible');
  }

  const root = rootRefFromRow(releaseRow.libraryId as UUID, rootRow);
  return {
    kind: 'reference',
    attachmentId: attachmentId,
    alias: attachmentRow.alias,
    purpose: attachmentRow.purpose as Purpose,
    libraryId: releaseRow.libraryId as UUID,
    root,
    ordinal: releaseRow.ordinal,
    releaseId: releaseRow.id as UUID,
    label: releaseRow.label,
  };
}

async function tryResolveReferenceShelf(
  tx: Transaction,
  view: KnowledgeView,
  grant: GrantTuple,
): Promise<Shelf | null> {
  const attachmentId = grant[0];
  try {
    const setRow = await loadAttachmentSet(tx, view);
    if (attachmentId === setRow.storyAttachmentId) {
      return null;
    }
    const shelf = await resolveShelf(tx, view, [grant], attachmentId);
    if (shelf.kind !== 'reference') {
      return null;
    }
    return parseShelf({
      attachmentId: shelf.attachmentId,
      alias: shelf.alias,
      purpose: shelf.purpose,
      root: shelf.root,
      releaseId: shelf.releaseId,
      label: shelf.label,
    });
  } catch (error) {
    if (error instanceof LibraryError) {
      if (
        error.code === 'not-found' ||
        error.code === 'not-eligible' ||
        error.code === 'conflict'
      ) {
        return null;
      }
    }
    throw error;
  }
}

async function queryMembership(
  tx: Transaction,
  shelf: ResolvedShelf,
  prefix: string,
  afterPath: string | null,
): Promise<{ broken: boolean; rows: MembershipRow[] }> {
  const range = prefixDescendantRange(prefix);
  const libraryId = shelf.libraryId;
  const ordinal = shelf.ordinal;

  const rangeSql =
    range.lower === null
      ? sql``
      : sql`AND s.path >= ${range.lower} AND s.path < ${range.upper}`;
  const afterSql =
    afterPath === null || afterPath === ''
      ? sql``
      : sql`AND s.path > ${afterPath}`;

  const result = await libraryQuery(tx).execute(sql`
    WITH chosen AS MATERIALIZED (
      SELECT
        s.path,
        s.id AS slot_id,
        s.scope_id,
        s.document_id,
        v.id AS version_id,
        v.revision_id,
        v.generation,
        v.title,
        v.role,
        v.authority,
        v.visibility
      FROM library_member_slot s
      LEFT JOIN LATERAL (
        SELECT
          id,
          revision_id,
          generation,
          scope_id,
          document_id,
          title,
          role,
          authority,
          visibility
        FROM library_member_version v
        WHERE v.library_id = s.library_id
          AND v.slot_id = s.id
          AND v.ordinal <= ${ordinal}
        ORDER BY v.ordinal DESC
        LIMIT 1
      ) v ON true
      WHERE s.library_id = ${libraryId}
        AND s.born_ordinal <= ${ordinal}
        ${rangeSql}
        ${afterSql}
    )
    SELECT
      path,
      slot_id,
      scope_id,
      document_id,
      version_id,
      revision_id,
      generation,
      title,
      role,
      authority,
      visibility
    FROM chosen
    ORDER BY path COLLATE "C"
  `);

  const rows = result.rows as Array<Record<string, unknown>>;
  if (rows.length === 0) {
    return { broken: false, rows: [] };
  }

  const broken = rows.some((raw) => raw.version_id === undefined || raw.version_id === null);
  const members: MembershipRow[] = [];
  for (const raw of rows) {
    if (raw.path === undefined || raw.path === null) {
      continue;
    }
    if (raw.version_id === undefined || raw.version_id === null) {
      continue;
    }
    members.push({
      path: String(raw.path),
      slotId: String(raw.slot_id) as UUID,
      scopeId: String(raw.scope_id) as UUID,
      documentId: String(raw.document_id) as UUID,
      versionId: String(raw.version_id) as UUID,
      revisionId: String(raw.revision_id),
      generation: BigInt(String(raw.generation)),
      title: String(raw.title),
      role: String(raw.role) as Role,
      authority: String(raw.authority) as Authority,
      visibility: String(raw.visibility) as Visibility,
    });
  }

  return { broken, rows: members };
}

function matchesMetadataQuery(row: MembershipRow, query: string | null): boolean {
  if (query === null) {
    return true;
  }
  return row.title.includes(query) || row.path.includes(query);
}

function rowToDescriptor(
  row: MembershipRow,
  view: KnowledgeView,
  attachmentId: UUID,
): Descriptor {
  const descriptor: Descriptor = {
    handle: {
      view,
      attachmentId,
      memberVersionId: row.versionId,
    },
    path: row.path,
    title: row.title,
    role: row.role,
    authority: row.authority,
    visibility: row.visibility,
    revision: {
      documentId: row.documentId,
      revisionId: revisionIdFromSql(row.revisionId),
      generation: generationFromSql(row.generation),
    },
  };
  return parseDescriptor(descriptor);
}

async function verifyLastPathVisible(
  tx: Transaction,
  shelf: ResolvedShelf,
  prefix: string,
  query: string | null,
  lastPath: string,
): Promise<void> {
  const { broken, rows } = await queryMembership(tx, shelf, prefix, null);
  if (broken) {
    throw new LibraryError('corrupt');
  }
  const match = rows.find((row) => row.path === lastPath);
  if (match === undefined) {
    throw new LibraryError('conflict');
  }
  if (
    !isAllowedMetadataTriple(match.role, match.authority, match.visibility) ||
    !matchesMetadataQuery(match, query)
  ) {
    throw new LibraryError('conflict');
  }
}

function buildCursor(input: Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
  attachmentId: UUID;
  prefix: string;
  query: string | null;
  limit: number;
  grants: readonly GrantTuple[];
  lastPath: string;
}>): Cursor {
  return {
    format: 'library.cursor.v1',
    scope: input.scope,
    view: input.view,
    attachmentId: input.attachmentId,
    prefix: input.prefix,
    query: input.query,
    limit: input.limit,
    grants: input.grants,
    lastPath: input.lastPath,
  };
}

async function paginateShelf(
  tx: Transaction,
  bound: BoundMissionReadScope,
  binding: ReadBinding & { kind: 'mission' },
  shelf: ResolvedShelf,
  attachmentId: UUID,
  prefix: string,
  query: string | null,
  limit: number,
  continuation: Cursor | undefined,
): Promise<Page> {
  if (continuation !== undefined) {
    const matches =
      query === null
        ? cursorMatchesBrowseRequest(
            continuation,
            bound.scope,
            bound.view,
            { attachmentId, prefix, limit },
            binding.grants,
          )
        : cursorMatchesFindRequest(
            continuation,
            bound.scope,
            bound.view,
            { attachmentId, prefix, limit, query },
            binding.grants,
          );
    if (!matches) {
      throw new LibraryError('invalid-input');
    }
    await verifyLastPathVisible(tx, shelf, prefix, query, continuation.lastPath);
  }

  const afterPath = continuation?.lastPath ?? null;
  const { broken, rows } = await queryMembership(tx, shelf, prefix, afterPath);
  if (broken) {
    throw new LibraryError('corrupt');
  }

  const visible: Descriptor[] = [];
  let probeCount = 0;
  for (const row of rows) {
    if (!isAllowedMetadataTriple(row.role, row.authority, row.visibility)) {
      continue;
    }
    if (!matchesMetadataQuery(row, query)) {
      continue;
    }
    probeCount += 1;
    if (probeCount > limit) {
      break;
    }
    visible.push(rowToDescriptor(row, bound.view, attachmentId));
  }

  const hasMoreFromQuery = probeCount > limit;
  const cappedEntries = visible.slice(0, limit);

  return fitPageToSerializedByteCap({
    entries: cappedEntries,
    hasMoreFromQuery,
    buildContinuation: (lastPath) =>
      buildCursor({
        scope: bound.scope,
        view: bound.view,
        attachmentId,
        prefix,
        query,
        limit,
        grants: binding.grants,
        lastPath,
      }),
  });
}

function parseInputOrInvalid<T>(parse: (value: unknown) => T, value: unknown): T {
  try {
    return parse(value);
  } catch {
    throw new LibraryError('invalid-input');
  }
}

async function withMissionReadBinding<T>(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  run: (tx: Transaction, binding: ReadBinding & { kind: 'mission' }) => Promise<T>,
): Promise<T> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const trusted: TrustedReadScope = {
      kind: 'mission',
      scope: bound.scope,
      view: bound.view,
    };
    const binding = await deps.authority.checkRead(tx, trusted);
    if (binding.kind !== 'mission') {
      throw new LibraryError('not-eligible');
    }
  return run(tx, binding);
  });
}

export async function listShelves(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
): Promise<readonly Shelf[]> {
  assertBoundMission(bound);

  return withMissionReadBinding(deps, bound, remainingMs, async (tx, binding) => {
    const setRow = await loadAttachmentSet(tx, bound.view);
    const { row: storyRootRow } = await loadRootOrdinal(tx, bound.view.storyRoot.libraryId, bound.view.storyRoot);

    const shelves: Shelf[] = [
      parseShelf({
        attachmentId: setRow.storyAttachmentId,
        alias: 'story',
        purpose: 'story',
        root: rootRefFromRow(bound.view.storyRoot.libraryId, storyRootRow),
      }),
    ];

    for (const attachmentId of sortGrantAttachmentIds(binding.grants)) {
      const grant = binding.grants.find((entry) => entry[0] === attachmentId);
      if (grant === undefined) {
        continue;
      }
      const reference = await tryResolveReferenceShelf(tx, bound.view, grant);
      if (reference !== null) {
        shelves.push(reference);
      }
    }

    return shelves;
  });
}

export async function browse(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  rawInput: unknown,
): Promise<Page> {
  assertBoundMission(bound);
  const input = parseInputOrInvalid(parseBrowseInput, rawInput);

  return withMissionReadBinding(deps, bound, remainingMs, async (tx, binding) => {
    const shelf = await resolveShelf(tx, bound.view, binding.grants, input.attachmentId);
    return paginateShelf(
      tx,
      bound,
      binding,
      shelf,
      input.attachmentId,
      input.prefix ?? '',
      null,
      input.limit,
      input.continuation,
    );
  });
}

export async function find(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  rawInput: unknown,
): Promise<Page> {
  assertBoundMission(bound);
  const input = parseInputOrInvalid(parseFindInput, rawInput);

  return withMissionReadBinding(deps, bound, remainingMs, async (tx, binding) => {
    const shelf = await resolveShelf(tx, bound.view, binding.grants, input.attachmentId);
    return paginateShelf(
      tx,
      bound,
      binding,
      shelf,
      input.attachmentId,
      input.prefix ?? '',
      input.query,
      input.limit,
      input.continuation,
    );
  });
}

type MissionReadCapture = Readonly<{
  input: ReadInput;
  member: SelectedMember;
  grants: readonly GrantTuple[];
}>;

export async function read(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  rawInput: unknown,
): Promise<ReadResult> {
  assertBoundMission(bound);
  const input = parseMissionReadInput(rawInput);

  const capture = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const binding = await deps.authority.checkRead(tx, {
        kind: 'mission',
        scope: bound.scope,
        view: bound.view,
      });
      if (binding.kind !== 'mission') {
        throw new LibraryError('not-eligible');
      }
      const member = await selectMissionMember(
        tx,
        bound.view,
        binding.grants,
        input.handle,
        deps.namespaces,
      );
      return {
        input,
        member,
        grants: binding.grants,
      } satisfies MissionReadCapture;
    },
  );

  let projected: Readonly<{ text: string; projectionId: ProjectionId }> = {
    text: '',
    projectionId: 'markdown.v1',
  };
  const resolver = createNamespaceResolver(deps.namespaces);
  try {
    const versioning = resolver.resolveNamespace(
      capture.member.namespaceRef,
      capture.member.descriptor,
    );
    try {
      const result = await versioning.read(capture.member.d01Ref);
      projected = projectedReadText(result.record.content);
    } catch (error) {
      invokeDocumentVersioning(error);
    }
  } finally {
    resolver.close();
  }

  await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const binding = await deps.authority.checkRead(tx, {
      kind: 'mission',
      scope: bound.scope,
      view: bound.view,
    });
    if (binding.kind !== 'mission') {
      throw new LibraryError('not-eligible');
    }
    const member = await selectMissionMember(
      tx,
      bound.view,
      binding.grants,
      capture.input.handle,
      deps.namespaces,
    );
    if (!membersMatch(capture.member, member)) {
      throw new LibraryError('conflict');
    }
    if (grantsChanged(capture.grants, binding.grants)) {
      throw new LibraryError('not-eligible');
    }
  });

  const totalLength = [...projected.text].length;
  validateReadLength(capture.input.offset, capture.input.length, totalLength);
  const slice = takeScalarSlice(
    projected.text,
    capture.input.offset,
    capture.input.length,
    projected.projectionId,
  );
  const descriptor = rowToDescriptor(
    capture.member.row,
    bound.view,
    capture.member.attachmentId,
  );

  return {
    descriptor,
    slice,
    sliceSha256: sha256Utf8(slice.text),
    scope: bound.scope,
    capturedGrantTuples: capture.grants,
  };
}

type CompareOperand =
  | Readonly<{ kind: 'member'; selected: SelectedMember }>
  | Readonly<{ kind: 'artifact'; selected: SelectedArtifact }>;

type CompareCapture = Readonly<{
  left: CompareOperand;
  right: CompareOperand;
  grants: readonly GrantTuple[];
}>;

function compareOperandScopeId(operand: CompareOperand): UUID {
  return operand.kind === 'member'
    ? operand.selected.row.scopeId
    : operand.selected.scopeId;
}

function compareOperandDocumentId(operand: CompareOperand): UUID {
  return operand.kind === 'member'
    ? operand.selected.row.documentId
    : operand.selected.documentId;
}

function compareOperandsMatch(captured: CompareOperand, current: CompareOperand): boolean {
  if (captured.kind !== current.kind) {
    return false;
  }
  if (captured.kind === 'member' && current.kind === 'member') {
    return membersMatch(captured.selected, current.selected);
  }
  if (captured.kind === 'artifact' && current.kind === 'artifact') {
    return artifactsMatch(captured.selected, current.selected);
  }
  return false;
}

async function resolveCompareOperand(
  tx: Transaction,
  bound: BoundMissionReadScope,
  binding: ReadBinding & { kind: 'mission' },
  selection: Selection,
  namespaces: readonly NamespaceConfig[],
): Promise<CompareOperand> {
  if (selection.kind === 'member') {
    return {
      kind: 'member',
      selected: await selectMissionMember(
        tx,
        bound.view,
        binding.grants,
        selection.handle,
        namespaces,
      ),
    };
  }
  return {
    kind: 'artifact',
    selected: await selectMissionArtifact(
      tx,
      binding,
      bound.view,
      selection.artifact,
      namespaces,
    ),
  };
}

export async function compare(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  rawInput: unknown,
): Promise<CompareResult> {
  assertBoundMission(bound);
  const input: CompareInput = parseInputOrInvalid(parseCompareInput, rawInput);

  const capture = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const binding = await deps.authority.checkRead(tx, {
        kind: 'mission',
        scope: bound.scope,
        view: bound.view,
      });
      if (binding.kind !== 'mission') {
        throw new LibraryError('not-eligible');
      }
      const left = await resolveCompareOperand(
        tx,
        bound,
        binding,
        input.left,
        deps.namespaces,
      );
      const right = await resolveCompareOperand(
        tx,
        bound,
        binding,
        input.right,
        deps.namespaces,
      );
      if (
        compareOperandScopeId(left) !== compareOperandScopeId(right) ||
        compareOperandDocumentId(left) !== compareOperandDocumentId(right)
      ) {
        throw new LibraryError('invalid-input');
      }
      return {
        left,
        right,
        grants: binding.grants,
      } satisfies CompareCapture;
    },
  );

  let sameRevision = false;
  let sameContent = false;
  let leftContent: Content | null = null;
  let rightContent: Content | null = null;

  const leftD01 = capture.left.selected;
  const rightD01 = capture.right.selected;

  const resolver = createNamespaceResolver(deps.namespaces);
  try {
    const versioning = resolver.resolveNamespace(
      leftD01.namespaceRef,
      leftD01.descriptor,
    );
    try {
      const compared = await versioning.compare(
        leftD01.d01Ref,
        rightD01.d01Ref,
      );
      sameRevision = compared.sameRevision;
      sameContent = compared.sameContent;
      leftContent = compared.left;
      rightContent = compared.right;
    } catch (error) {
      invokeDocumentVersioning(error);
    }
  } finally {
    resolver.close();
  }

  await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const binding = await deps.authority.checkRead(tx, {
      kind: 'mission',
      scope: bound.scope,
      view: bound.view,
    });
    if (binding.kind !== 'mission') {
      throw new LibraryError('not-eligible');
    }
    const left = await resolveCompareOperand(
      tx,
      bound,
      binding,
      input.left,
      deps.namespaces,
    );
    const right = await resolveCompareOperand(
      tx,
      bound,
      binding,
      input.right,
      deps.namespaces,
    );
    if (!compareOperandsMatch(capture.left, left) || !compareOperandsMatch(capture.right, right)) {
      throw new LibraryError('conflict');
    }
    if (grantsChanged(capture.grants, binding.grants)) {
      throw new LibraryError('not-eligible');
    }
  });

  const leftProjected = projectedReadText(leftContent!);
  const rightProjected = projectedReadText(rightContent!);

  return {
    sameRevision,
    sameContent,
    left: takeScalarSlice(
      leftProjected.text,
      0,
      COMPARE_SLICE_LENGTH,
      leftProjected.projectionId,
    ),
    right: takeScalarSlice(
      rightProjected.text,
      0,
      COMPARE_SLICE_LENGTH,
      rightProjected.projectionId,
    ),
  };
}

function parseReadArtifactInput(value: unknown): ArtifactRef & Range {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new LibraryError('invalid-input');
  }
  const record = value as Record<string, unknown>;
  try {
    const artifact = parseArtifactRef(record.artifact);
    const range = parseRange({ offset: record.offset, length: record.length });
    return {
      ...artifact,
      offset: range.offset,
      length: range.length,
    };
  } catch (error) {
    if (error instanceof LibraryError) {
      throw error;
    }
    throw new LibraryError('invalid-input');
  }
}

type ArtifactReadCapture = Readonly<{
  input: ArtifactRef & Range;
  artifact: SelectedArtifact;
  grants: readonly GrantTuple[];
}>;

export async function inspectStage(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
): Promise<StageSnapshot> {
  assertBoundMission(bound);

  return withMissionReadBinding(deps, bound, remainingMs, async (tx, binding) => {
    const { row } = await assertOpenMissionStage(tx, binding, bound.view);
    const artifacts = await listActiveArtifactSummaries(tx, row.id as UUID);
    return {
      stageId: row.id as UUID,
      fence: row.fence,
      state: row.state as StageSnapshot['state'],
      pending: row.pendingInvocationId !== null,
      artifacts,
    };
  });
}

export async function readArtifact(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  rawInput: unknown,
): Promise<ArtifactRead> {
  assertBoundMission(bound);
  const input = parseReadArtifactInput(rawInput);

  const capture = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const binding = await deps.authority.checkRead(tx, {
        kind: 'mission',
        scope: bound.scope,
        view: bound.view,
      });
      if (binding.kind !== 'mission') {
        throw new LibraryError('not-eligible');
      }
      const artifact = await selectMissionArtifact(
        tx,
        binding,
        bound.view,
        input,
        deps.namespaces,
      );
      return {
        input,
        artifact,
        grants: binding.grants,
      } satisfies ArtifactReadCapture;
    },
  );

  let projected: Readonly<{ text: string; projectionId: ProjectionId }> = {
    text: '',
    projectionId: 'markdown.v1',
  };
  const resolver = createNamespaceResolver(deps.namespaces);
  try {
    const versioning = resolver.resolveNamespace(
      capture.artifact.namespaceRef,
      capture.artifact.descriptor,
    );
    try {
      const result = await versioning.read(capture.artifact.d01Ref);
      projected = projectedReadText(result.record.content);
    } catch (error) {
      invokeDocumentVersioning(error);
    }
  } finally {
    resolver.close();
  }

  await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const binding = await deps.authority.checkRead(tx, {
      kind: 'mission',
      scope: bound.scope,
      view: bound.view,
    });
    if (binding.kind !== 'mission') {
      throw new LibraryError('not-eligible');
    }
    const artifact = await selectMissionArtifact(
      tx,
      binding,
      bound.view,
      capture.input,
      deps.namespaces,
    );
    if (!artifactsMatch(capture.artifact, artifact)) {
      throw new LibraryError('conflict');
    }
    if (grantsChanged(capture.grants, binding.grants)) {
      throw new LibraryError('not-eligible');
    }
  });

  const totalLength = [...projected.text].length;
  validateReadLength(capture.input.offset, capture.input.length, totalLength);
  const slice = takeScalarSlice(
    projected.text,
    capture.input.offset,
    capture.input.length,
    projected.projectionId,
  );

  return {
    summary: capture.artifact.summary,
    slice,
  };
}

export async function discloseMutationReceipt(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
  remainingMs: number,
  invocationId: InvocationId,
): Promise<MutationReceipt> {
  assertBoundMission(bound);

  return withMissionReadBinding(deps, bound, remainingMs, async (tx, binding) => {
    const { row: stageRow } = await assertOpenMissionStage(tx, binding, bound.view);

    const [mutationRow] = await libraryQuery(tx)
      .select()
      .from(libraryMutation)
      .where(
        and(
          eq(libraryMutation.stageId, stageRow.id),
          eq(libraryMutation.invocationId, invocationId),
        ),
      );
    if (mutationRow === undefined) {
      throw new LibraryError('not-found');
    }

    if (mutationRow.status === 'discarded') {
      return { disposition: 'discarded', invocationId };
    }

    if (
      mutationRow.status === 'pending' ||
      mutationRow.status === 'refused' ||
      mutationRow.status === 'quarantined'
    ) {
      throw new LibraryError('not-eligible');
    }

    if (mutationRow.status !== 'applied') {
      throw new LibraryError('corrupt');
    }

    if (
      mutationRow.settledFence === null ||
      mutationRow.reservedArtifactId === null ||
      mutationRow.reservedArtifactVersionId === null
    ) {
      throw new LibraryError('corrupt');
    }

    const artifactId = mutationRow.reservedArtifactId as UUID;
    const versionId = mutationRow.reservedArtifactVersionId as UUID;
    const artifactRef: ArtifactRef = {
      stageId: stageRow.id as UUID,
      artifactId,
      versionId,
    };

    const [pointer] = await libraryQuery(tx)
      .select()
      .from(libraryActiveArtifact)
      .where(
        and(
          eq(libraryActiveArtifact.stageId, stageRow.id),
          eq(libraryActiveArtifact.artifactId, artifactId),
        ),
      );
    if (
      pointer === undefined ||
      String(pointer.versionId) !== versionId
    ) {
      return { disposition: 'superseded', invocationId };
    }

    const [versionRow] = await libraryQuery(tx)
      .select()
      .from(libraryArtifactVersion)
      .where(
        and(
          eq(libraryArtifactVersion.stageId, stageRow.id),
          eq(libraryArtifactVersion.artifactId, artifactId),
          eq(libraryArtifactVersion.versionId, versionId),
        ),
      );
    if (versionRow === undefined) {
      throw new LibraryError('corrupt');
    }

    const digest = mutationRow.requestDigest;
    if (!/^[0-9a-f]{64}$/.test(digest)) {
      throw new LibraryError('corrupt');
    }

    return {
      disposition: 'applied',
      invocationId,
      requestDigest: digest as Sha256,
      settledFence: mutationRow.settledFence,
      artifact: artifactSummaryFromVersionRow(artifactRef, versionRow),
    };
  });
}

export function makeMissionReader(
  deps: NavigationDependencies,
  bound: BoundMissionReadScope,
) {
  return {
    listShelves: (remainingMs: number) => listShelves(deps, bound, remainingMs),
    browse: (remainingMs: number, rawInput: unknown) =>
      browse(deps, bound, remainingMs, rawInput),
    find: (remainingMs: number, rawInput: unknown) =>
      find(deps, bound, remainingMs, rawInput),
    read: (remainingMs: number, rawInput: unknown) =>
      read(deps, bound, remainingMs, rawInput),
    compare: (remainingMs: number, rawInput: unknown) =>
      compare(deps, bound, remainingMs, rawInput),
    inspectStage: (remainingMs: number) => inspectStage(deps, bound, remainingMs),
    readArtifact: (remainingMs: number, rawInput: unknown) =>
      readArtifact(deps, bound, remainingMs, rawInput),
    discloseMutationReceipt: (remainingMs: number, receiptInvocationId: InvocationId) =>
      discloseMutationReceipt(deps, bound, remainingMs, receiptInvocationId),
  };
}

export function makeHistoryReader(
  deps: NavigationDependencies,
  bound: BoundHistoryReadScope,
) {
  return {
    readPassage: (remainingMs: number) => readPassage(deps, bound, remainingMs),
  };
}

type HistoryPassageCapture = Readonly<{
  member: SelectedMember;
  view: KnowledgeView;
}>;

export async function readPassage(
  deps: NavigationDependencies,
  bound: BoundHistoryReadScope,
  remainingMs: number,
): Promise<Readonly<{ view: KnowledgeView; passage: Passage }>> {
  assertBoundHistory(bound);

  const capture = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const binding = await deps.authority.checkRead(tx, {
        kind: 'history',
        campaign: bound.campaign,
        sceneId: bound.sceneId,
        view: bound.view,
      });
      if (binding.kind !== 'history') {
        throw new LibraryError('not-eligible');
      }
      const member = await selectHistoryPassageMember(
        tx,
        bound,
        binding,
        deps.namespaces,
      );
      return {
        member,
        view: binding.view,
      } satisfies HistoryPassageCapture;
    },
  );

  let passage: Passage = { title: '', paragraphs: [] };
  const resolver = createNamespaceResolver(deps.namespaces);
  try {
    const versioning = resolver.resolveNamespace(
      capture.member.namespaceRef,
      capture.member.descriptor,
    );
    try {
      const result = await versioning.read(capture.member.d01Ref);
      passage = passageFromContent(result.record.content);
    } catch (error) {
      invokeDocumentVersioning(error);
    }
  } finally {
    resolver.close();
  }

  await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const binding = await deps.authority.checkRead(tx, {
      kind: 'history',
      campaign: bound.campaign,
      sceneId: bound.sceneId,
      view: bound.view,
    });
    if (binding.kind !== 'history') {
      throw new LibraryError('not-eligible');
    }
    const member = await selectHistoryPassageMember(
      tx,
      bound,
      binding,
      deps.namespaces,
    );
    if (!membersMatch(capture.member, member)) {
      throw new LibraryError('conflict');
    }
    if (!viewsMatch(capture.view, binding.view)) {
      throw new LibraryError('conflict');
    }
  });

  return {
    view: capture.view,
    passage,
  };
}