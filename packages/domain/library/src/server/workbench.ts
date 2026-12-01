import { createHash, randomUUID } from 'node:crypto';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import { DatabaseTransactionError, type Database, type Transaction } from '@offscreen/db';
import type {
  ArtifactRef,
  ArtifactSummary,
  BodyRef,
  EvidenceRef,
  GrantTuple,
  InvocationId,
  KnowledgeView,
  MissionScope,
  MemberMetadata,
  MutationReceipt,
  RevisionRef,
  Role,
  Authority,
  Purpose,
  Visibility,
  Sha256,
  SourceHandle,
  StageSealRef,
  UUID,
} from '../contracts/index.js';
import {
  parseBodyRef,
  parseEvidenceRef,
  parseKnowledgeView,
  parseMemberMetadata,
  parseMemberPath,
  parseMissionScope,
  parseRevisionRef,
  parseSourceHandle,
  parseStageSealRef,
  parseTitle,
  parseSha256,
  parseUuid,
} from '../contracts/identity.js';
import { parseArtifactRef } from '../contracts/knowledge.js';
import {
  type Mutation,
  type MutationCandidateRole,
  type MutationRequest,
  parseMutation,
  parseMutationRequest,
} from '../contracts/workbench.js';
import {
  buildOpeningOperationCharge,
  createBudgetPartition,
  verifyOpeningAdmissionOperationCharge,
  type BudgetPartition,
  type StoredCharge,
} from '../internal/capacity.js';
import { validateCurrentGrants } from '../internal/grants.js';
import { assertProspectiveRowFits, assertRowFits } from '../internal/row-accounting.js';
import {
  PLACEHOLDER_UUID,
  assertBoundedExecutorId,
  assertBoundedOutcomeCode,
  assertMutationUpdate,
  maxActiveArtifactRow,
  maxArtifactVersionRow,
  maxMutationRow,
  maxStageRow,
  precheckMaxShape,
} from '../internal/row-shapes.js';
import { selectEvidenceMember } from '../internal/selection.js';
import {
  DocumentVersioningError,
  type DocumentVersioning,
} from '@offscreen/document-versioning';
import {
  acknowledgePermitIssue,
  abandonEffectSlot,
  authorizeOriginPermit,
  issuePermit,
  markEffectReturned,
  assertCurrentAttempt,
  quarantineEffectSlot,
  type ExpectedAttempt,
  recoverIssuePermit,
  replayEffectPermit,
  retireHolderForRecovery,
  settleEffectVerified,
  type ConfirmedRevisionRef,
  type EffectAttempt,
  type EffectSlot,
  type RecoveryKey,
  createReservedEffectSlot,
} from '../internal/effects.js';
import {
  type EvidenceTargetFacts,
  assertConsultationSourceRole,
  assertCandidateProvenance,
  assertEvidenceListShape,
  assertEvidenceSnapshotDigest,
  assertEvidenceSourcePolicy,
  assertEvidenceTargetPolicy,
  assertSealConsultationSourceRole,
  buildEvidenceSnapshot,
  type EvidenceSnapshotEntry,
  isConsultationEvidence,
  projectDocumentContent,
  verifyConsultationEvidenceBytes,
  verifyConsultationEvidenceBytesAgainstRecord,
} from '../internal/evidence.js';
import {
  type NamespaceDescriptorTuple,
  type NamespaceResolver,
} from '../internal/namespace.js';
import { libraryPolicy } from '../internal/transaction.js';
import {
  libraryActiveArtifact,
  libraryArtifactVersion,
  libraryAttachmentSet,
  libraryBudgetCharge,
  libraryFixtureBudget,
  libraryMemberSlot,
  libraryMemberVersion,
  libraryMutation,
  libraryRoot,
  libraryScope,
  librarySeal,
  libraryStage,
} from '../persistence/schema.js';
import type { ConsultationRecord } from '../contracts/knowledge.js';
import type {
  AuthorityPort,
  EligibleBinding,
  ExecutorContext,
  InvocationBinding,
  NamespaceConfig,
  NamespaceRef,
  ValidatedBodyBinding,
} from './access.js';
import {
  assertNoUnresolvedCustody,
  assertRetainedMutationAccounting,
  decideAbandonEligibility,
} from '../internal/mutation-accounting.js';
import { captureLibraryValue, LibraryError } from './capture.js';
import {
  commitmentNamespace,
  commitmentSeal,
  mutationCommitment,
  type Commitment,
  type SelectedArtifactCommitmentInput,
} from './identity-codec.js';

const MUTATION_REQUEST_BYTE_CAP = 128 * 1024;
const MAX_STAGE_ARTIFACTS = 16;
const MAX_SEAL_SELECTED_ARTIFACTS = 8;
const MAX_SEAL_DISTINCT_CONSULTATIONS = 32;
const GENERATION_MAX = 9_007_199_254_740_991n;

type WorkbenchPersistenceSchema = {
  libraryActiveArtifact: typeof libraryActiveArtifact;
  libraryArtifactVersion: typeof libraryArtifactVersion;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryBudgetCharge: typeof libraryBudgetCharge;
  libraryMemberSlot: typeof libraryMemberSlot;
  libraryMemberVersion: typeof libraryMemberVersion;
  libraryMutation: typeof libraryMutation;
  libraryScope: typeof libraryScope;
  librarySeal: typeof librarySeal;
  libraryStage: typeof libraryStage;
};

type LibraryQueryTx = NodePgTransaction<
  WorkbenchPersistenceSchema,
  ExtractTablesWithRelations<WorkbenchPersistenceSchema>
>;

function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type WorkbenchDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  resolver: NamespaceResolver;
  executor: ExecutorContext;
}>;

export type MutationDispatchResult = Readonly<{
  invocationId: InvocationId;
  requestDigest: Sha256;
  permitId: UUID;
  attemptNumber: 1 | 2;
  confirmedRevision: ConfirmedRevisionRef;
  /** Verified evidence-snapshot digest (empty-evidence digest when no consultations). */
  evidenceSnapshotDigest: Sha256;
}>;

const QUARANTINE_DOCUMENT_VERSIONING_CODES = new Set([
  'invalid-input',
  'conflict',
  'parent-mismatch',
  'incompatible-content',
  'identity-conflict',
  'corrupt',
  'too-large',
]);

export type WorkbenchBoundMission = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
}>;

export type MutationReserveResult =
  | MutationReceipt
  | Readonly<{
      disposition: 'pending';
      invocationId: InvocationId;
      requestDigest: Sha256;
    }>;

function digestUtf8Canonical(canonical: string): Sha256 {
  return createHash('sha256').update(canonical).digest('hex') as Sha256;
}

function propagateTransactionError(error: unknown): never {
  if (error instanceof LibraryError) {
    throw error;
  }
  if (error instanceof DatabaseTransactionError && error.category === 'commit-unknown') {
    throw new LibraryError('uncertain');
  }
  throw error;
}

function missionScopeEqual(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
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

function grantsEqual(
  left: readonly GrantTuple[],
  right: readonly GrantTuple[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index]!;
    const b = right[index]!;
    for (let field = 0; field < 5; field += 1) {
      if (a[field] !== b[field]) {
        return false;
      }
    }
  }
  return true;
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

function generationFromSql(value: bigint): number {
  if (value < 1n || value > GENERATION_MAX) {
    throw new LibraryError('corrupt');
  }
  const asNumber = Number(value);
  if (!Number.isSafeInteger(asNumber)) {
    throw new LibraryError('corrupt');
  }
  return asNumber;
}

function revisionsMatch(
  left: RevisionRef,
  documentId: UUID,
  revisionId: string,
  generation: bigint,
): boolean {
  return (
    left.documentId === documentId &&
    left.revisionId === revisionId &&
    left.generation === generationFromSql(generation)
  );
}

function assertHandleView(handle: SourceHandle, view: KnowledgeView): void {
  if (!viewsMatch(view, handle.view)) {
    throw new LibraryError('invalid-input');
  }
}

type CapturedMissionMutationInput = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
  request: MutationRequest;
}>;

function captureMissionMutationInput(
  bound: WorkbenchBoundMission,
  rawRequest: MutationRequest,
): CapturedMissionMutationInput {
  const capturedScope = captureLibraryValue(bound.scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedView = captureLibraryValue(bound.view, MUTATION_REQUEST_BYTE_CAP);
  const capturedRequest = captureLibraryValue(rawRequest, MUTATION_REQUEST_BYTE_CAP);
  return {
    scope: parseMissionScope(capturedScope),
    view: parseKnowledgeView(capturedView),
    request: parseMutationRequest(capturedRequest),
  };
}

function mutationRequestCommitment(
  scope: MissionScope,
  stageId: UUID,
  request: MutationRequest,
): Readonly<{ canonical: string; digest: Sha256 }> {
  const commitment = mutationCommitment(scope, stageId, request);
  return { canonical: commitment.canonical, digest: commitment.digest };
}

function assertInvocationBinding(
  binding: InvocationBinding,
  scope: MissionScope,
  stageId: UUID,
  canonical: string,
  digest: Sha256,
  request: MutationRequest,
): void {
  if (!missionScopeEqual(binding.scope, scope)) {
    throw new LibraryError('not-eligible');
  }
  if (binding.stageId !== stageId) {
    throw new LibraryError('not-eligible');
  }
  if (binding.invocationId !== request.invocationId) {
    throw new LibraryError('not-eligible');
  }
  if (binding.requestDigest !== digest) {
    throw new LibraryError('not-eligible');
  }
  if (binding.expectedFence !== request.expectedFence) {
    throw new LibraryError('not-eligible');
  }
}

function assertEligibleRunning(binding: EligibleBinding, scope: MissionScope, view: KnowledgeView): void {
  if (binding.phase !== 'running') {
    throw new LibraryError('not-eligible');
  }
  if (!missionScopeEqual(binding.reservation.scope, scope)) {
    throw new LibraryError('conflict');
  }
  if (!viewsMatch(binding.view, view)) {
    throw new LibraryError('conflict');
  }
  if (!grantsEqual(binding.grants, binding.reservation.base.grants)) {
    throw new LibraryError('conflict');
  }
}

function consultationIds(provenance: readonly EvidenceRef[]): UUID[] {
  const ids: UUID[] = [];
  for (const entry of provenance) {
    if (!isConsultationEvidence(entry)) {
      continue;
    }
    ids.push(entry.consultationId);
  }
  return ids;
}

function mutationProvenance(mutation: Mutation): readonly EvidenceRef[] {
  if (
    mutation.kind === 'create-scratch' ||
    mutation.kind === 'revise-scratch' ||
    mutation.kind === 'discard'
  ) {
    return [];
  }
  return mutation.provenance;
}

function validateProvenanceRules(
  mutation: Mutation,
  creative: boolean,
  reservedSceneId: UUID,
  target: EvidenceTargetFacts,
): void {
  if (
    mutation.kind === 'create-scratch' ||
    mutation.kind === 'revise-scratch' ||
    mutation.kind === 'discard'
  ) {
    return;
  }
  if (!creative) {
    throw new LibraryError('not-eligible');
  }
  const provenance = mutation.provenance;
  if (provenance.length < 1) {
    throw new LibraryError('not-eligible');
  }
  assertCandidateProvenance(provenance, reservedSceneId, target);
}

function requiresCreativePermission(mutation: Mutation): boolean {
  return (
    mutation.kind === 'create-candidate' ||
    mutation.kind === 'revise-candidate' ||
    mutation.kind === 'revise-member'
  );
}

/** Exported only as a narrow test seam (not part of the package entrypoint). */
export async function verifyOperationCharge(
  tx: Transaction,
  binding: EligibleBinding,
  operationId: UUID,
): Promise<void> {
  const budgetId = binding.reservation.budgetId;
  // Plain reads inside the existing transaction: no new lock, lock order unchanged.
  const [budgetRow] = await libraryQuery(tx)
    .select()
    .from(libraryFixtureBudget)
    .where(eq(libraryFixtureBudget.id, budgetId));
  if (budgetRow === undefined) {
    throw new LibraryError('not-found');
  }
  assertRowFits('library_fixture_budget', budgetRow);
  const rows = await libraryQuery(tx)
    .select()
    .from(libraryBudgetCharge)
    .where(eq(libraryBudgetCharge.budgetId, budgetId));
  let partition = createBudgetPartition(budgetId);
  for (const row of rows) {
    assertRowFits('library_budget_charge', row);
    const stored: StoredCharge = {
      budgetId: row.budgetId,
      kind: row.chargeKind as StoredCharge['kind'],
      logicalKey: row.logicalKey,
      canonical: row.bindingCanonical,
      digest: row.bindingDigest,
      units: row.units,
      chargedBytes: row.chargedBytes.toString(),
    };
    if (digestUtf8Canonical(row.bindingCanonical) !== row.bindingDigest) {
      throw new LibraryError('corrupt');
    }
    const key = `${stored.kind}:${stored.logicalKey}`;
    if (partition.charges.has(key)) {
      throw new LibraryError('corrupt');
    }
    partition = {
      ...partition,
      charges: new Map(partition.charges).set(key, stored),
    };
  }
  const operationCharge = buildOpeningOperationCharge(
    {
      ...binding.reservation,
      namespace: {
        scopeId: binding.reservation.namespace.storageScopeId,
        namespaceDigest: binding.reservation.namespace.namespaceDigest,
      },
    },
    operationId,
  );
  verifyOpeningAdmissionOperationCharge(partition, operationCharge);
}

async function assertNamespaceBinding(
  tx: Transaction,
  stageScopeId: UUID,
  namespaceDigest: Sha256,
): Promise<void> {
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, stageScopeId));
  if (scope === undefined) {
    throw new LibraryError('corrupt');
  }
  if (scope.namespaceDigest !== namespaceDigest) {
    throw new LibraryError('conflict');
  }
}

function artifactSummaryFromVersionRow(
  ref: ArtifactRef,
  row: typeof libraryArtifactVersion.$inferSelect,
): ArtifactSummary {
  const revision = {
    documentId: String(row.documentId),
    revisionId: String(row.revisionId),
    generation: generationFromSql(row.generation),
  };
  if (row.kind === 'scratch') {
    const stored = row.metadata;
    if (typeof stored !== 'object' || stored === null) {
      throw new LibraryError('corrupt');
    }
    const titleValue = (stored as { title?: unknown }).title;
    if (titleValue === undefined) {
      throw new LibraryError('corrupt');
    }
    return {
      kind: 'scratch',
      artifact: ref,
      title: parseTitle(titleValue),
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

async function projectMutationReceipt(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
): Promise<MutationReceipt> {
  const invocationId = mutationRow.invocationId as InvocationId;

  if (mutationRow.status === 'discarded') {
    return { disposition: 'discarded', invocationId };
  }

  if (mutationRow.status === 'pending') {
    throw new LibraryError('not-eligible');
  }

  if (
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
  const artifactRef: ArtifactRef = { stageId, artifactId, versionId };

  const [pointer] = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, stageId),
        eq(libraryActiveArtifact.artifactId, artifactId),
      ),
    );
  if (pointer === undefined || String(pointer.versionId) !== versionId) {
    return { disposition: 'superseded', invocationId };
  }

  const [versionRow] = await libraryQuery(tx)
    .select()
    .from(libraryArtifactVersion)
    .where(
      and(
        eq(libraryArtifactVersion.stageId, stageId),
        eq(libraryArtifactVersion.artifactId, artifactId),
        eq(libraryArtifactVersion.versionId, versionId),
      ),
    );
  if (versionRow === undefined) {
    throw new LibraryError('corrupt');
  }

  return {
    disposition: 'applied',
    invocationId,
    requestDigest: mutationRow.requestDigest as Sha256,
    settledFence: mutationRow.settledFence,
    artifact: artifactSummaryFromVersionRow(artifactRef, versionRow),
  };
}

async function loadStoryAttachmentId(
  tx: Transaction,
  attachmentSetId: UUID,
  storyLibraryId: UUID,
): Promise<UUID> {
  const [setRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, attachmentSetId));
  if (
    setRow === undefined ||
    setRow.storyLibraryId !== storyLibraryId
  ) {
    throw new LibraryError('corrupt');
  }
  return setRow.storyAttachmentId as UUID;
}

async function assertStoryMemberForRevision(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
  view: KnowledgeView,
  handle: SourceHandle,
  storyAttachmentId: UUID,
): Promise<
  Readonly<{ slotId: UUID; memberVersionId: UUID; libraryId: UUID; documentId: UUID }>
> {
  assertHandleView(handle, view);
  if (handle.attachmentId !== storyAttachmentId) {
    throw new LibraryError('not-eligible');
  }
  const libraryId = view.storyRoot.libraryId;
  const supplied = await libraryQuery(tx).execute(sql`
    SELECT s.id AS slot_id, v.id AS version_id, v.document_id AS document_id
    FROM library_member_version v
    INNER JOIN library_member_slot s
      ON s.library_id = v.library_id
      AND s.id = v.slot_id
      AND s.scope_id = v.scope_id
      AND s.document_id = v.document_id
    WHERE v.library_id = ${libraryId}
      AND v.id = ${handle.memberVersionId}
  `);
  const suppliedRows = supplied.rows as Array<Record<string, unknown>>;
  if (suppliedRows.length !== 1 || suppliedRows[0] === undefined) {
    throw new LibraryError('not-found');
  }
  const newest = await libraryQuery(tx).execute(sql`
    SELECT v.id AS version_id
    FROM library_member_slot s
    LEFT JOIN LATERAL (
      SELECT id
      FROM library_member_version v
      WHERE v.library_id = s.library_id
        AND v.slot_id = s.id
        AND v.ordinal <= ${stageRow.storyOrdinal}
      ORDER BY v.ordinal DESC
      LIMIT 1
    ) v ON true
    WHERE s.library_id = ${libraryId}
      AND s.id = ${suppliedRows[0].slot_id}
      AND s.born_ordinal <= ${stageRow.storyOrdinal}
  `);
  const newestRows = newest.rows as Array<Record<string, unknown>>;
  if (
    newestRows.length !== 1 ||
    newestRows[0] === undefined ||
    String(newestRows[0].version_id) !== String(suppliedRows[0].version_id)
  ) {
    throw new LibraryError('not-found');
  }
  return {
    slotId: String(suppliedRows[0].slot_id) as UUID,
    memberVersionId: String(suppliedRows[0].version_id) as UUID,
    libraryId,
    documentId: String(suppliedRows[0].document_id) as UUID,
  };
}

async function loadActiveArtifactVersion(
  tx: Transaction,
  stageId: UUID,
  ref: ArtifactRef,
  expectedKind?: 'scratch' | 'candidate',
): Promise<typeof libraryArtifactVersion.$inferSelect> {
  if (ref.stageId !== stageId) {
    throw new LibraryError('not-found');
  }
  const [pointer] = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, stageId),
        eq(libraryActiveArtifact.artifactId, ref.artifactId),
      ),
    );
  if (pointer === undefined || String(pointer.versionId) !== ref.versionId) {
    throw new LibraryError('not-found');
  }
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
    throw new LibraryError('not-found');
  }
  if (expectedKind !== undefined && versionRow.kind !== expectedKind) {
    throw new LibraryError('not-eligible');
  }
  return versionRow;
}

async function assertNoPathPrefixCollision(
  tx: Transaction,
  stageId: UUID,
  path: string,
): Promise<void> {
  const pointers = await libraryQuery(tx)
    .select()
    .from(libraryActiveArtifact)
    .where(eq(libraryActiveArtifact.stageId, stageId));
  for (const pointer of pointers) {
    if (pointer.targetPath === null) {
      continue;
    }
    const existing = pointer.targetPath;
    if (
      existing === path ||
      existing.startsWith(`${path}/`) ||
      path.startsWith(`${existing}/`)
    ) {
      throw new LibraryError('conflict');
    }
  }
}

async function assertNewCandidatePath(
  tx: Transaction,
  stageId: UUID,
  libraryId: UUID,
  path: string,
): Promise<void> {
  const [slotCollision] = await libraryQuery(tx)
    .select({ id: libraryMemberSlot.id })
    .from(libraryMemberSlot)
    .where(and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.path, path)));
  if (slotCollision !== undefined) {
    throw new LibraryError('conflict');
  }
  const [activeCollision] = await libraryQuery(tx)
    .select({ artifactId: libraryActiveArtifact.artifactId })
    .from(libraryActiveArtifact)
    .where(
      and(
        eq(libraryActiveArtifact.stageId, stageId),
        eq(libraryActiveArtifact.targetPath, path),
      ),
    );
  if (activeCollision !== undefined) {
    throw new LibraryError('conflict');
  }
  await assertNoPathPrefixCollision(tx, stageId, path);
}

async function assertMutationCapacity(
  tx: Transaction,
  stageId: UUID,
  createsArtifact: boolean,
): Promise<void> {
  if (createsArtifact) {
    const pointers = await libraryQuery(tx)
      .select({ artifactId: libraryActiveArtifact.artifactId })
      .from(libraryActiveArtifact)
      .where(eq(libraryActiveArtifact.stageId, stageId));
    if (pointers.length >= MAX_STAGE_ARTIFACTS) {
      throw new LibraryError('limit-exceeded');
    }
  }
}

async function assertRetainedAccounting(
  tx: Transaction,
  stageId: UUID,
  invocationId: string,
  proposedCanonical: string,
): Promise<void> {
  const retained = await libraryQuery(tx)
    .select({
      invocationId: libraryMutation.invocationId,
      requestCanonical: libraryMutation.requestCanonical,
      status: libraryMutation.status,
    })
    .from(libraryMutation)
    .where(eq(libraryMutation.stageId, stageId));
  assertRetainedMutationAccounting(retained, invocationId, proposedCanonical);
}

function effectSlotFromCommitment(
  invocationId: InvocationId,
  canonical: string,
  digest: Sha256,
): ReturnType<typeof createReservedEffectSlot> {
  return createReservedEffectSlot({
    originalItemId: parseUuid(String(invocationId)),
    originalCanonical: canonical,
    originalDigest: digest,
  });
}

type ReservedMutationIds = Readonly<{
  artifactId: UUID;
  documentId: UUID;
  versionId: UUID;
  baseArtifactId: UUID | null;
  baseArtifactVersionId: UUID | null;
  baseLibraryId: UUID | null;
  baseSlotId: UUID | null;
  baseMemberVersionId: UUID | null;
}>;

async function resolveReservedIds(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
  view: KnowledgeView,
  request: MutationRequest,
  storyAttachmentId: UUID,
): Promise<ReservedMutationIds> {
  const stageId = stageRow.id as UUID;
  const mutation = request.mutation;
  const artifactId = parseUuid(randomUUID());
  const versionId = parseUuid(randomUUID());

  switch (mutation.kind) {
    case 'create-scratch': {
      return {
        artifactId,
        documentId: parseUuid(randomUUID()),
        versionId,
        baseArtifactId: null,
        baseArtifactVersionId: null,
        baseLibraryId: null,
        baseSlotId: null,
        baseMemberVersionId: null,
      };
    }
    case 'create-candidate': {
      return {
        artifactId,
        documentId: parseUuid(randomUUID()),
        versionId,
        baseArtifactId: null,
        baseArtifactVersionId: null,
        baseLibraryId: null,
        baseSlotId: null,
        baseMemberVersionId: null,
      };
    }
    case 'revise-scratch': {
      const versionRow = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'scratch',
      );
      if (
        !revisionsMatch(
          mutation.expectedRevision,
          versionRow.documentId as UUID,
          String(versionRow.revisionId),
          versionRow.generation,
        )
      ) {
        throw new LibraryError('conflict');
      }
      return {
        artifactId: mutation.artifact.artifactId,
        documentId: versionRow.documentId as UUID,
        versionId: parseUuid(randomUUID()),
        baseArtifactId: mutation.artifact.artifactId,
        baseArtifactVersionId: mutation.artifact.versionId,
        baseLibraryId: null,
        baseSlotId: null,
        baseMemberVersionId: null,
      };
    }
    case 'revise-candidate': {
      const versionRow = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'candidate',
      );
      if (
        !revisionsMatch(
          mutation.expectedRevision,
          versionRow.documentId as UUID,
          String(versionRow.revisionId),
          versionRow.generation,
        )
      ) {
        throw new LibraryError('conflict');
      }
      return {
        artifactId: mutation.artifact.artifactId,
        documentId: versionRow.documentId as UUID,
        versionId: parseUuid(randomUUID()),
        baseArtifactId: mutation.artifact.artifactId,
        baseArtifactVersionId: mutation.artifact.versionId,
        baseLibraryId: null,
        baseSlotId: null,
        baseMemberVersionId: null,
      };
    }
    case 'revise-member': {
      const member = await assertStoryMemberForRevision(
        tx,
        stageRow,
        view,
        mutation.source,
        storyAttachmentId,
      );
      return {
        artifactId,
        documentId: member.documentId,
        versionId,
        baseArtifactId: null,
        baseArtifactVersionId: null,
        baseLibraryId: member.libraryId,
        baseSlotId: member.slotId,
        baseMemberVersionId: member.memberVersionId,
      };
    }
    case 'discard': {
      await loadActiveArtifactVersion(tx, stageId, mutation.artifact);
      return {
        artifactId: mutation.artifact.artifactId,
        documentId: parseUuid(randomUUID()),
        versionId: mutation.artifact.versionId,
        baseArtifactId: null,
        baseArtifactVersionId: null,
        baseLibraryId: null,
        baseSlotId: null,
        baseMemberVersionId: null,
      };
    }
    default: {
      const _exhaustive: never = mutation;
      return _exhaustive;
    }
  }
}

async function validateMutationTargets(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
  view: KnowledgeView,
  request: MutationRequest,
  binding: EligibleBinding,
  storyAttachmentId: UUID,
): Promise<void> {
  const mutation = request.mutation;
  const stageId = stageRow.id as UUID;
  const creative = binding.creativePermission === 'descriptive';

  if (requiresCreativePermission(mutation) && !creative) {
    throw new LibraryError('not-eligible');
  }

  if (mutation.kind === 'create-candidate') {
    await assertNewCandidatePath(tx, stageId, view.storyRoot.libraryId, mutation.path);
    validateProvenanceRules(
      mutation,
      creative,
      binding.reservation.sceneId,
      candidateRoleAuthority(mutation.role),
    );
  }

  if (mutation.kind === 'revise-member') {
    await assertStoryMemberForRevision(
      tx,
      stageRow,
      view,
      mutation.source,
      storyAttachmentId,
    );
    validateProvenanceRules(
      mutation,
      creative,
      binding.reservation.sceneId,
      await loadMemberBaseTargetFacts(tx, stageRow.id as UUID, view, mutation.source),
    );
  }

  if (mutation.kind === 'revise-candidate') {
    const priorVersion = await loadActiveArtifactVersion(
      tx,
      stageId,
      mutation.artifact,
      'candidate',
    );
    validateProvenanceRules(
      mutation,
      creative,
      binding.reservation.sceneId,
      factsFromStoredMetadata(priorVersion.metadata),
    );
  }

  if (mutation.kind === 'create-scratch' || mutation.kind === 'create-candidate') {
    await assertMutationCapacity(tx, stageId, true);
    return;
  }

  if (mutation.kind === 'revise-scratch') {
    await loadActiveArtifactVersion(tx, stageId, mutation.artifact, 'scratch');
    await assertMutationCapacity(tx, stageId, false);
    return;
  }

  if (mutation.kind === 'revise-candidate') {
    await loadActiveArtifactVersion(tx, stageId, mutation.artifact, 'candidate');
    await assertMutationCapacity(tx, stageId, false);
    return;
  }

  if (mutation.kind === 'revise-member') {
    await assertMutationCapacity(tx, stageId, true);
    return;
  }
}

function factsFromStoredMetadata(metadata: unknown): EvidenceTargetFacts {
  const meta = parseMemberMetadata(metadata);
  return { role: meta.role, authority: meta.authority };
}

/** Real persisted metadata columns of library_member_version (typed Drizzle declaration). */
export const MEMBER_VERSION_METADATA_COLUMNS = {
  libraryId: libraryMemberVersion.libraryId,
  slotId: libraryMemberVersion.slotId,
  id: libraryMemberVersion.id,
  title: libraryMemberVersion.title,
  role: libraryMemberVersion.role,
  authority: libraryMemberVersion.authority,
  visibility: libraryMemberVersion.visibility,
  provenance: libraryMemberVersion.provenance,
} as const;

/**
 * Load the exact immutable member version (library_id, id; optionally slot_id) and
 * reconstruct its MemberMetadata from the real columns. Same read, no new lock.
 */
export async function loadMemberVersionMetadata(
  tx: Transaction,
  libraryId: UUID,
  versionId: UUID,
  expectedSlotId?: UUID,
): Promise<ReturnType<typeof parseMemberMetadata>> {
  const rows = await libraryQuery(tx)
    .select(MEMBER_VERSION_METADATA_COLUMNS)
    .from(libraryMemberVersion)
    .where(
      and(
        eq(libraryMemberVersion.libraryId, libraryId),
        eq(libraryMemberVersion.id, versionId),
      ),
    );
  if (rows.length !== 1 || rows[0] === undefined) {
    throw new LibraryError('not-found');
  }
  const row = rows[0] as Record<string, unknown>;
  for (const key of Object.keys(MEMBER_VERSION_METADATA_COLUMNS)) {
    if (!Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined || row[key] === null) {
      throw new LibraryError('corrupt');
    }
  }
  if (
    String(row.libraryId) !== libraryId ||
    String(row.id) !== versionId ||
    (expectedSlotId !== undefined && String(row.slotId) !== expectedSlotId)
  ) {
    throw new LibraryError('corrupt');
  }
  try {
    return parseMemberMetadata({
      role: row.role,
      authority: row.authority,
      visibility: row.visibility,
      title: row.title,
      provenance: row.provenance,
    });
  } catch {
    throw new LibraryError('corrupt');
  }
}

export async function loadMemberBaseTargetFacts(
  tx: Transaction,
  _stageId: UUID,
  view: KnowledgeView,
  handle: SourceHandle,
): Promise<EvidenceTargetFacts> {
  const meta = await loadMemberVersionMetadata(
    tx,
    view.storyRoot.libraryId as UUID,
    handle.memberVersionId as UUID,
  );
  return { role: meta.role, authority: meta.authority };
}

/** Resolve target facts from the pending mutation's exact immutable base binding. */
export async function resolvePendingTargetFacts(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
  mutation: Mutation,
): Promise<EvidenceTargetFacts | null> {
  if (mutation.kind === 'create-candidate') {
    return candidateRoleAuthority(mutation.role);
  }
  if (mutation.kind === 'revise-member') {
    if (mutationRow.baseLibraryId === null || mutationRow.baseMemberVersionId === null) {
      throw new LibraryError('corrupt');
    }
    const meta = await loadMemberVersionMetadata(
      tx,
      mutationRow.baseLibraryId as UUID,
      mutationRow.baseMemberVersionId as UUID,
      mutationRow.baseSlotId === null ? undefined : (mutationRow.baseSlotId as UUID),
    );
    return { role: meta.role, authority: meta.authority };
  }
  if (mutation.kind === 'revise-candidate') {
    if (mutationRow.baseArtifactId === null || mutationRow.baseArtifactVersionId === null) {
      throw new LibraryError('corrupt');
    }
    const [row] = await libraryQuery(tx)
      .select()
      .from(libraryArtifactVersion)
      .where(
        and(
          eq(libraryArtifactVersion.stageId, stageId),
          eq(libraryArtifactVersion.artifactId, mutationRow.baseArtifactId),
          eq(libraryArtifactVersion.versionId, mutationRow.baseArtifactVersionId),
        ),
      );
    if (row === undefined || row.kind !== 'candidate') {
      throw new LibraryError('not-found');
    }
    return factsFromStoredMetadata(row.metadata);
  }
  return null;
}

async function verifyConsultations(
  tx: Transaction,
  authority: AuthorityPort,
  scope: MissionScope,
  mutation: Mutation,
): Promise<void> {
  if (
    mutation.kind === 'create-scratch' ||
    mutation.kind === 'revise-scratch' ||
    mutation.kind === 'discard'
  ) {
    return;
  }
  const ids = consultationIds(mutation.provenance);
  if (ids.length === 0) {
    return;
  }
  const records = await authority.checkConsultations(tx, scope, ids);
  if (records.length !== ids.length) {
    throw new LibraryError('not-eligible');
  }
  const seen = new Set(records.map((record) => record.consultationId));
  for (const id of ids) {
    if (!seen.has(id)) {
      throw new LibraryError('not-eligible');
    }
  }
}

async function assertNoOtherPending(
  tx: Transaction,
  stageId: UUID,
  pendingInvocationId: string | null,
  invocationId: UUID,
): Promise<void> {
  const retained = await libraryQuery(tx)
    .select({
      invocationId: libraryMutation.invocationId,
      requestCanonical: libraryMutation.requestCanonical,
      status: libraryMutation.status,
    })
    .from(libraryMutation)
    .where(eq(libraryMutation.stageId, stageId));
  assertNoUnresolvedCustody(pendingInvocationId, retained, invocationId);
}

type MutationTransactionInput = CapturedMissionMutationInput &
  Readonly<{
    remainingMs: number;
    discardOnly: boolean;
  }>;

/**
 * LIB-E1-R06 T02: before the reservation insert (and so before any permit issuance or origin),
 * prove the MAXIMUM retained shape of the mutation row (both attempts, max confirmed ref, max
 * executor/outcome), the eventual artifact version, active pointer and stage rows fit their caps.
 */
function precheckMutationReservation(
  stageRow: typeof libraryStage.$inferSelect,
  mutationValues: Readonly<Record<string, unknown>>,
  mutation: Mutation,
  reserved: ReservedMutationIds,
  executorId: string,
): void {
  assertBoundedExecutorId(executorId);
  precheckMaxShape('library_mutation', maxMutationRow(mutationValues));
  precheckMaxShape('library_stage', maxStageRow(stageRow));
  if (mutation.kind === 'discard') {
    return;
  }
  const scratch = mutation.kind === 'create-scratch' || mutation.kind === 'revise-scratch';
  const metadata = scratch
    ? scratchMetadata(mutation.kind === 'create-scratch' ? mutation.title : 'x'.repeat(1024))
    : {
        ...candidateMetadataFromMutation(mutation),
        role: 'private-possibility',
        authority: 'noncanonical',
        visibility: 'storyteller-private',
      };
  const targetPath = scratch
    ? null
    : mutation.kind === 'create-candidate'
      ? parseMemberPath(mutation.path)
      : 'a'.repeat(1024); // revise paths come from retained slots; bounded placeholder
  const version = {
    stageId: stageRow.id,
    artifactId: reserved.artifactId,
    versionId: reserved.versionId,
    kind: scratch ? 'scratch' : 'candidate',
    scopeId: stageRow.storyScopeId,
    documentId: reserved.documentId,
    revisionId: '',
    generation: 0n,
    targetPath,
    targetSlotId: scratch ? null : PLACEHOLDER_UUID,
    targetBaseLibraryId: scratch ? null : PLACEHOLDER_UUID,
    targetBaseSlotId: scratch ? null : PLACEHOLDER_UUID,
    targetBaseVersionId: scratch ? null : PLACEHOLDER_UUID,
    baseRootLibraryId: null,
    baseRootOrdinal: null,
    baseRootId: null,
    metadata,
    creatingInvocationId: mutationValues.invocationId,
  };
  precheckMaxShape('library_artifact_version', maxArtifactVersionRow(version));
  precheckMaxShape(
    'library_active_artifact',
    maxActiveArtifactRow({
      stageId: stageRow.id,
      artifactId: reserved.artifactId,
      versionId: reserved.versionId,
      targetPath,
      targetSlotId: scratch ? null : PLACEHOLDER_UUID,
    }),
  );
}

async function runMutationReserveTransaction(
  deps: WorkbenchDependencies,
  input: MutationTransactionInput,
): Promise<MutationReserveResult | MutationReceipt> {
  const { scope, view, request } = input;

  return deps.database.transaction(
    libraryPolicy('mutation', input.remainingMs),
    async (tx) => {
      const binding = await deps.authority.lockEligible(tx, {
        scope,
        expectedView: view,
        action: 'reserve',
        invocationId: request.invocationId,
      });

      assertEligibleRunning(binding, scope, view);
      if (binding.invocation === null) {
        throw new LibraryError('not-eligible');
      }

      // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
      await validateCurrentGrants(tx, {
        view: view,
        grants: binding.grants,
        mode: 'write',
      });

      const [stageRow] = await libraryQuery(tx)
        .select()
        .from(libraryStage)
        .where(eq(libraryStage.missionId, scope.missionId))
        .for('update');
      if (stageRow === undefined) {
        throw new LibraryError('corrupt');
      }
      if (stageRow.state !== 'open') {
        throw new LibraryError('not-eligible');
      }
      if (stageRow.id !== binding.invocation.stageId) {
        throw new LibraryError('not-eligible');
      }
      if (stageRow.storyScopeId !== binding.reservation.namespace.storageScopeId) {
        throw new LibraryError('conflict');
      }
      if (
        stageRow.storyLibraryId !== view.storyRoot.libraryId ||
        stageRow.storyRootId !== view.storyRoot.rootId ||
        stageRow.attachmentSetId !== view.attachments.id
      ) {
        throw new LibraryError('not-eligible');
      }
      const stageGrants = grantTuplesFromStageRow(stageRow);
      if (!grantsEqual(stageGrants, binding.grants)) {
        throw new LibraryError('not-eligible');
      }

      const commitment = mutationRequestCommitment(
        scope,
        stageRow.id as UUID,
        request,
      );
      assertInvocationBinding(
        binding.invocation,
        scope,
        stageRow.id as UUID,
        commitment.canonical,
        commitment.digest,
        request,
      );

      const [existing] = await libraryQuery(tx)
        .select()
        .from(libraryMutation)
        .where(
          and(
            eq(libraryMutation.stageId, stageRow.id),
            eq(libraryMutation.invocationId, request.invocationId),
          ),
        );

      if (existing !== undefined) {
        if (
          existing.requestCanonical !== commitment.canonical ||
          existing.requestDigest !== commitment.digest
        ) {
          throw new LibraryError('conflict');
        }
        if (existing.status === 'pending') {
          return {
            disposition: 'pending',
            invocationId: request.invocationId,
            requestDigest: commitment.digest,
          };
        }
        return projectMutationReceipt(tx, stageRow.id as UUID, existing);
      }

      await assertNamespaceBinding(
        tx,
        parseUuid(String(stageRow.storyScopeId)),
        binding.reservation.namespace.namespaceDigest,
      );

      await verifyOperationCharge(tx, binding, scope.operationId);

      if (input.discardOnly) {
        if (request.mutation.kind !== 'discard') {
          throw new LibraryError('invalid-input');
        }
        if (request.expectedFence !== stageRow.fence) {
          throw new LibraryError('conflict');
        }
        await assertNoOtherPending(
          tx,
          parseUuid(String(stageRow.id)),
          stageRow.pendingInvocationId,
          parseUuid(String(request.invocationId)),
        );
        await assertRetainedAccounting(
          tx,
          parseUuid(String(stageRow.id)),
          request.invocationId,
          commitment.canonical,
        );
        await verifyConsultations(tx, deps.authority, scope, request.mutation);
        const storyAttachmentId = await loadStoryAttachmentId(
          tx,
          parseUuid(String(stageRow.attachmentSetId)),
          parseUuid(String(stageRow.storyLibraryId)),
        );
        await validateMutationTargets(tx, stageRow, view, request, binding, storyAttachmentId);
        const reserved = await resolveReservedIds(
          tx,
          stageRow,
          view,
          request,
          storyAttachmentId,
        );
        const newFence = stageRow.fence + 1;
        await libraryQuery(tx)
          .delete(libraryActiveArtifact)
          .where(
            and(
              eq(libraryActiveArtifact.stageId, stageRow.id),
              eq(libraryActiveArtifact.artifactId, reserved.artifactId),
              eq(libraryActiveArtifact.versionId, request.mutation.artifact.versionId),
            ),
          );
        const pendingPointer =
          stageRow.pendingInvocationId === request.invocationId
            ? null
            : stageRow.pendingInvocationId;
        const fence = newFence;
        assertProspectiveRowFits('library_stage', stageRow, { fence, pendingInvocationId: pendingPointer });
        await libraryQuery(tx)
          .update(libraryStage)
          .set({
            fence: newFence,
            pendingInvocationId: pendingPointer,
          })
          .where(eq(libraryStage.id, stageRow.id));
        const discardValues = {
          stageId: stageRow.id,
          invocationId: request.invocationId,
          requestDigest: commitment.digest,
          requestCanonical: commitment.canonical,
          scopeId: stageRow.storyScopeId,
          namespaceDigest: binding.reservation.namespace.namespaceDigest,
          expectedFence: request.expectedFence,
          // Discard binds the exact existing target; it reserves no new
          // document/version identity (the unique reserved-version index
          // stays owned by the original create/revise row).
          reservedArtifactId: request.mutation.artifact.artifactId,
          reservedDocumentId: null,
          reservedArtifactVersionId: null,
          baseArtifactId: request.mutation.artifact.artifactId,
          baseArtifactVersionId: request.mutation.artifact.versionId,
          baseLibraryId: null,
          baseSlotId: null,
          baseMemberVersionId: null,
          status: 'discarded',
          settledFence: newFence,
          settledDigest: null,
          outcomeCode: null,
          attemptCount: 0,
          permitState: [],
        };
        assertRowFits('library_mutation', maxMutationRow(discardValues));
        assertRowFits('library_mutation', discardValues);
        await libraryQuery(tx).insert(libraryMutation).values(discardValues);
        return {
          disposition: 'discarded',
          invocationId: request.invocationId,
        };
      }

      if (request.mutation.kind === 'discard') {
        throw new LibraryError('invalid-input');
      }

      if (request.expectedFence !== stageRow.fence) {
        throw new LibraryError('conflict');
      }

      await assertNoOtherPending(
        tx,
        parseUuid(String(stageRow.id)),
        stageRow.pendingInvocationId,
        parseUuid(String(request.invocationId)),
      );
      await assertRetainedAccounting(
        tx,
        parseUuid(String(stageRow.id)),
        request.invocationId,
        commitment.canonical,
      );

      const storyAttachmentId = await loadStoryAttachmentId(
        tx,
        parseUuid(String(stageRow.attachmentSetId)),
        parseUuid(String(stageRow.storyLibraryId)),
      );

      await verifyConsultations(tx, deps.authority, scope, request.mutation);
      await validateMutationTargets(
        tx,
        stageRow,
        view,
        request,
        binding,
        storyAttachmentId,
      );

      const reserved = await resolveReservedIds(
        tx,
        stageRow,
        view,
        request,
        storyAttachmentId,
      );

      const reserveValues = {
        stageId: stageRow.id,
        invocationId: request.invocationId,
        requestDigest: commitment.digest,
        requestCanonical: commitment.canonical,
        scopeId: stageRow.storyScopeId,
        namespaceDigest: binding.reservation.namespace.namespaceDigest,
        expectedFence: request.expectedFence,
        reservedArtifactId: reserved.artifactId,
        reservedDocumentId: reserved.documentId,
        reservedArtifactVersionId: reserved.versionId,
        baseArtifactId: reserved.baseArtifactId,
        baseArtifactVersionId: reserved.baseArtifactVersionId,
        baseLibraryId: reserved.baseLibraryId,
        baseSlotId: reserved.baseSlotId,
        baseMemberVersionId: reserved.baseMemberVersionId,
        status: 'pending',
        settledFence: null,
        settledDigest: null,
        outcomeCode: null,
        attemptCount: 0,
        permitState: [
          effectSlotFromCommitment(
            request.invocationId,
            commitment.canonical,
            commitment.digest,
          ),
        ],
      };
      precheckMutationReservation(
        stageRow,
        reserveValues,
        request.mutation,
        reserved,
        deps.executor.executorId,
      );
      assertRowFits('library_mutation', reserveValues);
      await libraryQuery(tx).insert(libraryMutation).values(reserveValues);

      assertProspectiveRowFits('library_stage', stageRow, { pendingInvocationId: request.invocationId });
      await libraryQuery(tx)
        .update(libraryStage)
        .set({ pendingInvocationId: request.invocationId })
        .where(eq(libraryStage.id, stageRow.id));

      return {
        disposition: 'pending',
        invocationId: request.invocationId,
        requestDigest: commitment.digest,
      };
    },
  );
}

export async function reserveMutation(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  request: MutationRequest,
  remainingMs: number,
): Promise<MutationReserveResult> {
  try {
    const captured = captureMissionMutationInput(bound, request);
    if (captured.request.mutation.kind === 'discard') {
      throw new LibraryError('invalid-input');
    }
    const result = await runMutationReserveTransaction(deps, {
      ...captured,
      remainingMs,
      discardOnly: false,
    });
    if ('disposition' in result && result.disposition === 'pending') {
      return result;
    }
    return result as MutationReceipt;
  } catch (error) {
    propagateTransactionError(error);
  }
}

export async function discardArtifact(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  request: MutationRequest,
  remainingMs: number,
): Promise<MutationReceipt> {
  try {
    const captured = captureMissionMutationInput(bound, request);
    if (captured.request.mutation.kind !== 'discard') {
      throw new LibraryError('invalid-input');
    }
    const result = await runMutationReserveTransaction(deps, {
      ...captured,
      remainingMs,
      discardOnly: true,
    });
    if ('disposition' in result && result.disposition !== 'discarded') {
      throw new LibraryError('corrupt');
    }
    return result as MutationReceipt;
  } catch (error) {
    propagateTransactionError(error);
  }
}

function latestEffectAttempt(slot: EffectSlot): EffectAttempt | undefined {
  return slot.attempts.length === 0 ? undefined : slot.attempts[slot.attempts.length - 1];
}

function parseMutationPermitState(
  raw: unknown,
  row: typeof libraryMutation.$inferSelect,
): EffectSlot {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new LibraryError('corrupt');
  }
  const slot = raw[0] as EffectSlot;
  if (String(slot.originalItemId) !== String(row.invocationId)) {
    throw new LibraryError('corrupt');
  }
  if (slot.originalCanonical !== row.requestCanonical || slot.originalDigest !== row.requestDigest) {
    throw new LibraryError('corrupt');
  }
  return slot;
}

function maxMutationAttemptCount(slot: EffectSlot): number {
  return slot.attemptCount;
}

type ConsultationSourceRef = Readonly<{
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: RevisionRef;
  role: Role;
  authority: Authority;
  visibility: Visibility;
  shelfKind: 'story' | 'reference';
  purpose: Purpose | null;
}>;

/**
 * Recompute the exact evidence snapshot under current authority: reload consultation records,
 * re-select every consulted source (exact member, revision, namespace), re-apply the source
 * policy for every relationship and return the snapshot digest. Only the entry read is
 * deduplicated by consultation ID; repeated IDs must be fully record-equal.
 */
async function computeEvidenceSnapshotDigest(
  deps: WorkbenchDependencies,
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  evidenceLists: readonly (readonly EvidenceRef[])[],
): Promise<Sha256> {
  const ids = distinctConsultationIdsFromEvidence(evidenceLists);
  if (ids.length === 0) {
    return buildEvidenceSnapshot([]).digest;
  }
  const records = await deps.authority.checkConsultations(tx, scope, ids);
  if (records.length !== ids.length) {
    throw new LibraryError('not-eligible');
  }
  const recordById = new Map(records.map((record) => [record.consultationId, record]));
  const entries: EvidenceSnapshotEntry[] = [];
  for (const list of evidenceLists) {
    for (const entry of list) {
      if (!isConsultationEvidence(entry)) {
        continue;
      }
      const record = recordById.get(entry.consultationId);
      if (record === undefined || !missionScopeEqual(record.scope, scope)) {
        throw new LibraryError('not-eligible');
      }
      verifyConsultationEvidenceBytesAgainstRecord(entry, record);
      const selected = await selectEvidenceMember(tx, {
        view,
        grants,
        handle: entry.handle,
        namespaces: deps.namespaces,
      });
      const { member } = selected;
      assertEvidenceSourcePolicy(entry.relation, {
        role: member.row.role,
        authority: member.row.authority,
        purpose: selected.purpose,
      });
      entries.push({
        consultationId: entry.consultationId,
        scope: record.scope,
        handle: entry.handle,
        projectionId: entry.projectionId,
        offset: entry.offset,
        actualLength: entry.length,
        sliceSha256: entry.sliceSha256,
        capturedGrantTuples: record.capturedGrantTuples,
        libraryId: member.libraryId,
        root: selected.root,
        attachmentId: member.attachmentId,
        slotId: member.row.slotId,
        memberVersionId: member.row.versionId,
        document: {
          documentId: member.d01Ref.documentId,
          revisionId: member.d01Ref.revisionId,
          generation: member.d01Ref.generation,
        },
        namespace: {
          storageScopeId: member.namespaceRef.storageScopeId,
          namespaceDigest: member.namespaceRef.namespaceDigest,
          descriptor: member.descriptor,
        },
        role: member.row.role,
        authority: member.row.authority,
        visibility: member.row.visibility,
        shelfKind: selected.shelfKind,
        purpose: selected.purpose,
      });
    }
  }
  return buildEvidenceSnapshot(entries).digest;
}

/** Recompute and require equality with the verified digest; never accepts an absent digest. */
async function recheckEvidenceSnapshot(
  deps: WorkbenchDependencies,
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  evidenceLists: readonly (readonly EvidenceRef[])[],
  expected: Sha256 | undefined,
): Promise<void> {
  if (expected === undefined) {
    throw new LibraryError('invalid-input');
  }
  const verified = parseSha256(expected);
  const actual = await computeEvidenceSnapshotDigest(
    deps,
    tx,
    scope,
    view,
    grants,
    evidenceLists,
  );
  assertEvidenceSnapshotDigest(verified, actual);
}

async function resolveConsultationSource(
  tx: Transaction,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  handle: SourceHandle,
  namespaces: readonly NamespaceConfig[],
): Promise<ConsultationSourceRef> {
  const selected = await selectEvidenceMember(tx, { view, grants, handle, namespaces });
  const { member } = selected;
  return {
    namespaceRef: member.namespaceRef,
    descriptor: member.descriptor,
    d01Ref: member.d01Ref,
    role: member.row.role,
    authority: member.row.authority,
    visibility: member.row.visibility,
    shelfKind: selected.shelfKind,
    purpose: selected.purpose,
  };
}

async function loadPendingMutationContext(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  view: KnowledgeView,
  request: MutationRequest,
  remainingMs: number,
): Promise<
  Readonly<{
    stageId: UUID;
    mutationRow: typeof libraryMutation.$inferSelect;
    consultations: readonly ConsultationRecord[];
    consultationSources: ReadonlyMap<UUID, ConsultationSourceRef>;
    target: EvidenceTargetFacts | null;
    evidenceSnapshotDigest: Sha256;
  }>
> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const [stageRow] = await libraryQuery(tx)
      .select()
      .from(libraryStage)
      .where(eq(libraryStage.missionId, scope.missionId));
    if (stageRow === undefined) {
      throw new LibraryError('not-found');
    }
    if (stageRow.state !== 'open') {
      throw new LibraryError('not-eligible');
    }
    const [mutationRow] = await libraryQuery(tx)
      .select()
      .from(libraryMutation)
      .where(
        and(
          eq(libraryMutation.stageId, stageRow.id),
          eq(libraryMutation.invocationId, request.invocationId),
        ),
      );
    if (mutationRow === undefined) {
      throw new LibraryError('not-eligible');
    }
    if (mutationRow.status !== 'pending') {
      throw new LibraryError('not-eligible');
    }
    if (mutationRow.scopeId !== stageRow.storyScopeId) {
      throw new LibraryError('conflict');
    }

    const provenance = mutationProvenance(request.mutation);
    const ids = consultationIds(provenance);
    let consultations: readonly ConsultationRecord[] = [];
    const consultationSources = new Map<UUID, ConsultationSourceRef>();
    if (ids.length > 0) {
      consultations = await deps.authority.checkConsultations(tx, scope, ids);
      if (consultations.length !== ids.length) {
        throw new LibraryError('not-eligible');
      }
      const seen = new Set(consultations.map((record) => record.consultationId));
      for (const id of ids) {
        if (!seen.has(id as UUID)) {
          throw new LibraryError('not-eligible');
        }
      }
      for (const entry of provenance) {
        if (!isConsultationEvidence(entry)) {
          continue;
        }
        consultationSources.set(
          entry.consultationId,
          await resolveConsultationSource(
            tx,
            view,
            grantTuplesFromStageRow(stageRow),
            entry.handle,
            deps.namespaces,
          ),
        );
      }
    }

    const target = await resolvePendingTargetFacts(
      tx,
      stageRow.id as UUID,
      mutationRow,
      request.mutation,
    );
    const evidenceSnapshotDigest = await computeEvidenceSnapshotDigest(
      deps,
      tx,
      scope,
      view,
      grantTuplesFromStageRow(stageRow),
      [provenance],
    );

    return {
      stageId: stageRow.id as UUID,
      mutationRow,
      consultations,
      consultationSources,
      target,
      evidenceSnapshotDigest,
    };
  });
}

async function verifyMutationConsultationsOffLock(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  mutation: Mutation,
  consultations: readonly ConsultationRecord[],
  consultationSources: ReadonlyMap<UUID, ConsultationSourceRef>,
  target: EvidenceTargetFacts | null,
): Promise<void> {
  if (
    mutation.kind === 'create-scratch' ||
    mutation.kind === 'revise-scratch' ||
    mutation.kind === 'discard'
  ) {
    return;
  }
  assertEvidenceListShape(mutation.provenance);
  if (consultations.length === 0) {
    return;
  }
  if (target === null) {
    throw new LibraryError('corrupt');
  }
  // Origin reads are deduplicated by exact consultation ID; every relationship is still validated.
  const verifiedReads = new Set<UUID>();

  const recordById = new Map(consultations.map((record) => [record.consultationId, record]));
  const resolver = deps.resolver;
  for (const entry of mutationProvenance(mutation)) {
    if (!isConsultationEvidence(entry)) {
      continue;
    }
    const record = recordById.get(entry.consultationId);
    if (record === undefined) {
      throw new LibraryError('not-eligible');
    }
    if (!missionScopeEqual(record.scope, scope)) {
      throw new LibraryError('not-eligible');
    }
    const source = consultationSources.get(entry.consultationId);
    if (source === undefined) {
      throw new LibraryError('not-eligible');
    }
    assertConsultationSourceRole(target, entry, source);
    if (verifiedReads.has(entry.consultationId)) {
      verifyConsultationEvidenceBytesAgainstRecord(entry, record);
      continue;
    }
    verifiedReads.add(entry.consultationId);
    const versioning = resolver.resolveNamespace(
      source.namespaceRef,
      source.descriptor,
    );
    try {
      const readResult = await versioning.read(source.d01Ref);
      const projected = projectDocumentContent(readResult.record.content);
      verifyConsultationEvidenceBytes(entry, record, projected);
    } catch (error) {
      if (error instanceof DocumentVersioningError) {
        throw new LibraryError('unavailable');
      }
      if (error instanceof LibraryError) {
        throw error;
      }
      throw new LibraryError('unavailable');
    }
  }
}

type ConfirmedMutationPermit = Readonly<{
  stageId: UUID;
  slot: EffectSlot;
  permitId: UUID;
  attemptNumber: 1 | 2;
  replayedPermit: boolean;
  requestDigest: Sha256;
}>;

async function issueConfirmedMutationPermit(
  deps: WorkbenchDependencies,
  input: CapturedMissionMutationInput,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
  consultations: readonly ConsultationRecord[],
  consultationSources: ReadonlyMap<UUID, ConsultationSourceRef>,
  evidenceSnapshotDigest: Sha256,
  remainingMs: number,
): Promise<ConfirmedMutationPermit> {
  const { scope, view, request } = input;
  const commitment = mutationRequestCommitment(scope, stageId, request);

  try {
    return await deps.database.transaction(
      libraryPolicy('mutation', remainingMs),
      async (tx) => {
        const binding = await deps.authority.lockEligible(tx, {
          scope,
          expectedView: view,
          action: 'dispatch',
          invocationId: request.invocationId,
        });
        assertEligibleRunning(binding, scope, view);
        if (binding.invocation === null) {
          throw new LibraryError('not-eligible');
        }
        assertInvocationBinding(
          binding.invocation,
          scope,
          stageId,
          commitment.canonical,
          commitment.digest,
          request,
        );

        // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
        await validateCurrentGrants(tx, {
          view: view,
          grants: binding.grants,
          mode: 'write',
        });

        await recheckEvidenceSnapshot(
          deps,
          tx,
          scope,
          view,
          binding.grants,
          [mutationProvenance(request.mutation)],
          evidenceSnapshotDigest,
        );

        const [stageRow] = await libraryQuery(tx)
          .select()
          .from(libraryStage)
          .where(eq(libraryStage.id, stageId))
          .for('update');
        if (stageRow === undefined) {
          throw new LibraryError('corrupt');
        }
        if (stageRow.state !== 'open') {
          throw new LibraryError('not-eligible');
        }
        if (stageRow.fence !== mutationRow.expectedFence) {
          throw new LibraryError('conflict');
        }
        if (stageRow.storyScopeId !== mutationRow.scopeId) {
          throw new LibraryError('conflict');
        }
        const stageGrants = grantTuplesFromStageRow(stageRow);
        if (!grantsEqual(stageGrants, binding.grants)) {
          throw new LibraryError('not-eligible');
        }
        await assertNamespaceBinding(
          tx,
          parseUuid(String(stageRow.storyScopeId)),
          binding.reservation.namespace.namespaceDigest,
        );
        if (mutationRow.namespaceDigest !== binding.reservation.namespace.namespaceDigest) {
          throw new LibraryError('conflict');
        }

        const [currentRow] = await libraryQuery(tx)
          .select()
          .from(libraryMutation)
          .where(
            and(
              eq(libraryMutation.stageId, stageId),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          )
          .for('update');
        if (currentRow === undefined || currentRow.status !== 'pending') {
          throw new LibraryError('not-eligible');
        }
        if (
          currentRow.requestCanonical !== commitment.canonical ||
          currentRow.requestDigest !== commitment.digest
        ) {
          throw new LibraryError('conflict');
        }

        for (const record of consultations) {
          if (!grantsEqual(record.capturedGrantTuples, binding.grants)) {
            throw new LibraryError('not-eligible');
          }
        }

        let slot = parseMutationPermitState(currentRow.permitState, currentRow);
        const existingAttempt = latestEffectAttempt(slot);
        let replayedPermit = false;
        let permitId: UUID;
        let attemptNumber: 1 | 2;

        if (existingAttempt !== undefined && existingAttempt.state === 'issued') {
          const replayed = replayEffectPermit(slot);
          replayedPermit = true;
          permitId = replayed.permitId;
          attemptNumber = replayed.attemptNumber;
        } else {
          if (existingAttempt !== undefined && existingAttempt.state === 'verified') {
            throw new LibraryError('not-eligible');
          }
          assertBoundedExecutorId(deps.executor.executorId);
          const issued = issuePermit(slot, {
            executorId: deps.executor.executorId,
            attemptId: parseUuid(randomUUID()),
            permitId: parseUuid(randomUUID()),
          });
          slot = acknowledgePermitIssue(issued, 'confirmed');
          const attempt = latestEffectAttempt(slot);
          if (attempt === undefined || attempt.state !== 'issued') {
            throw new LibraryError('corrupt');
          }
          permitId = attempt.permitId;
          attemptNumber = attempt.attemptNumber;
          assertMutationUpdate(currentRow, {
              permitState: [slot],
              attemptCount: maxMutationAttemptCount(slot),
            });
          await libraryQuery(tx)
            .update(libraryMutation)
            .set({
              permitState: [slot],
              attemptCount: maxMutationAttemptCount(slot),
            })
            .where(
              and(
                eq(libraryMutation.stageId, stageId),
                eq(libraryMutation.invocationId, request.invocationId),
              ),
            );
        }

        return {
          stageId,
          slot,
          permitId,
          attemptNumber,
          replayedPermit,
          requestDigest: commitment.digest,
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function loadMutationNamespace(
  deps: WorkbenchDependencies,
  scopeId: UUID,
  namespaceDigest: Sha256,
  remainingMs: number,
): Promise<
  Readonly<{ descriptor: NamespaceDescriptorTuple; namespaceRef: NamespaceRef }>
> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const matches = deps.namespaces.filter((config) => config.scopeId === scopeId);
    if (matches.length !== 1) {
      throw new LibraryError('conflict');
    }
    const namespaceConfig = matches[0]!;
    const commitment = commitmentNamespace({
      deploymentId: namespaceConfig.deploymentId,
      endpoint: namespaceConfig.endpoint,
      region: namespaceConfig.region,
      bucket: namespaceConfig.bucket,
    });
    if (commitment.digest !== namespaceDigest) {
      throw new LibraryError('conflict');
    }
    const [scope] = await libraryQuery(tx)
      .select()
      .from(libraryScope)
      .where(eq(libraryScope.id, scopeId));
    if (
      scope === undefined ||
      scope.namespaceDescriptor !== commitment.canonical ||
      scope.deploymentId !== namespaceConfig.deploymentId ||
      scope.bucket !== namespaceConfig.bucket ||
      scope.namespaceDigest !== namespaceDigest
    ) {
      throw new LibraryError('conflict');
    }
    return {
      descriptor: JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple,
      namespaceRef: {
        storageScopeId: scopeId,
        namespaceDigest,
      },
    };
  });
}

async function persistReturnedMutationPermit(
  deps: WorkbenchDependencies,
  stageId: UUID,
  invocationId: UUID,
  permitId: UUID,
  attemptNumber: 1 | 2,
  outcomeCode: string,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('mutation', remainingMs), async (tx) => {
      const [row] = await libraryQuery(tx)
        .select()
        .from(libraryMutation)
        .where(
          and(
            eq(libraryMutation.stageId, stageId),
            eq(libraryMutation.invocationId, invocationId),
          ),
        )
        .for('update');
      if (row === undefined) {
        throw new LibraryError('not-found');
      }
      const slot = parseMutationPermitState(row.permitState, row);
      const current = assertCurrentAttempt(slot, {
        permitId,
        attemptNumber,
        executorId: deps.executor.executorId,
      });
      if (current.state !== 'issued') {
        throw new LibraryError('conflict');
      }
      assertBoundedOutcomeCode(outcomeCode);
      const nextSlot = markEffectReturned(slot, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode,
      });
      assertMutationUpdate(row, {
          permitState: [nextSlot],
          attemptCount: maxMutationAttemptCount(nextSlot),
        });
      await libraryQuery(tx)
        .update(libraryMutation)
        .set({
          permitState: [nextSlot],
          attemptCount: maxMutationAttemptCount(nextSlot),
        })
        .where(
          and(
            eq(libraryMutation.stageId, stageId),
            eq(libraryMutation.invocationId, invocationId),
          ),
        );
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function quarantineMutationPermit(
  deps: WorkbenchDependencies,
  stageId: UUID,
  invocationId: UUID,
  remainingMs: number,
  expected: ExpectedAttempt,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('mutation', remainingMs), async (tx) => {
      const [row] = await libraryQuery(tx)
        .select()
        .from(libraryMutation)
        .where(
          and(
            eq(libraryMutation.stageId, stageId),
            eq(libraryMutation.invocationId, invocationId),
          ),
        )
        .for('update');
      if (row === undefined) {
        throw new LibraryError('not-found');
      }
      const slot = parseMutationPermitState(row.permitState, row);
      const nextSlot = quarantineEffectSlot(slot, expected);
      assertMutationUpdate(row, {
          status: 'quarantined',
          permitState: [nextSlot],
          attemptCount: maxMutationAttemptCount(nextSlot),
        });
      await libraryQuery(tx)
        .update(libraryMutation)
        .set({
          status: 'quarantined',
          permitState: [nextSlot],
          attemptCount: maxMutationAttemptCount(nextSlot),
        })
        .where(
          and(
            eq(libraryMutation.stageId, stageId),
            eq(libraryMutation.invocationId, invocationId),
          ),
        );
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

function confirmedRefFromD01(ref: {
  documentId: string;
  revisionId: string;
  generation: number;
}): ConfirmedRevisionRef {
  return {
    documentId: parseUuid(ref.documentId),
    revisionId: parseSha256(ref.revisionId),
    generation: ref.generation,
  };
}

async function loadMemberParentRevision(
  deps: WorkbenchDependencies,
  mutationRow: typeof libraryMutation.$inferSelect,
  remainingMs: number,
): Promise<RevisionRef> {
  if (
    mutationRow.baseMemberVersionId === null ||
    mutationRow.baseLibraryId === null
  ) {
    throw new LibraryError('corrupt');
  }
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const loaded = await libraryQuery(tx).execute(sql`
      SELECT document_id, revision_id, generation
      FROM library_member_version
      WHERE library_id = ${mutationRow.baseLibraryId}
        AND id = ${mutationRow.baseMemberVersionId}
    `);
    const rows = loaded.rows as Array<Record<string, unknown>>;
    if (rows.length !== 1 || rows[0] === undefined) {
      throw new LibraryError('not-found');
    }
    const row = rows[0]!;
    return {
      documentId: String(row.document_id),
      revisionId: String(row.revision_id),
      generation: generationFromSql(BigInt(String(row.generation))),
    };
  });
}

async function invokeMutationDocumentOrigin(
  deps: WorkbenchDependencies,
  confirmed: ConfirmedMutationPermit,
  mutationRow: typeof libraryMutation.$inferSelect,
  request: MutationRequest,
  versioning: DocumentVersioning,
  remainingMs: number,
): Promise<ConfirmedRevisionRef> {
  authorizeOriginPermit(confirmed.slot, confirmed.permitId, deps.executor.executorId);
  const mutation = request.mutation;

  if (confirmed.replayedPermit) {
    const attempt = latestEffectAttempt(confirmed.slot);
    if (attempt?.confirmedRef !== undefined) {
      return attempt.confirmedRef;
    }
    throw new LibraryError('uncertain');
  }

  const documentId = mutationRow.reservedDocumentId as UUID;
  if (documentId === null) {
    throw new LibraryError('corrupt');
  }
  const body =
    mutation.kind === 'discard' ? '' : mutation.body;
  const content = { kind: 'markdown' as const, body };

  let revisionRef;
  try {
    if (mutation.kind === 'create-scratch' || mutation.kind === 'create-candidate') {
      revisionRef = await versioning.create({ documentId, content });
    } else if (mutation.kind === 'revise-scratch' || mutation.kind === 'revise-candidate') {
      revisionRef = await versioning.revise({
        documentId,
        expectedParent: mutation.expectedRevision,
        content,
      });
    } else if (mutation.kind === 'revise-member') {
      const expectedParent = await loadMemberParentRevision(deps, mutationRow, remainingMs);
      revisionRef = await versioning.revise({
        documentId,
        expectedParent,
        content,
      });
    } else {
      throw new LibraryError('invalid-input');
    }
  } catch (error) {
    if (error instanceof DocumentVersioningError) {
      const code = error.code;
      if (code === 'unavailable' || code === 'busy') {
        await persistReturnedMutationPermit(
          deps,
          confirmed.stageId,
          parseUuid(String(request.invocationId)),
          confirmed.permitId,
          confirmed.attemptNumber,
          code,
          remainingMs,
        );
        throw new LibraryError('uncertain');
      }
      if (QUARANTINE_DOCUMENT_VERSIONING_CODES.has(code)) {
        await quarantineMutationPermit(
          deps,
          confirmed.stageId,
          parseUuid(String(request.invocationId)),
          remainingMs,
          {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        },
        );
        throw new LibraryError('conflict');
      }
      await quarantineMutationPermit(
        deps,
        confirmed.stageId,
        parseUuid(String(request.invocationId)),
        remainingMs,
        {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        },
      );
      throw new LibraryError('conflict');
    }
    throw error;
  }

  return confirmedRefFromD01(revisionRef);
}

export async function dispatchMutation(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  request: MutationRequest,
  remainingMs: number,
): Promise<MutationDispatchResult> {
  const capturedScope = captureLibraryValue(bound.scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedView = captureLibraryValue(bound.view, MUTATION_REQUEST_BYTE_CAP);
  const capturedRequest = captureLibraryValue(request, MUTATION_REQUEST_BYTE_CAP);
  const scope = parseMissionScope(capturedScope);
  const view = parseKnowledgeView(capturedView);
  const parsedRequest = parseMutationRequest(capturedRequest);
  if (parsedRequest.mutation.kind === 'discard') {
    throw new LibraryError('invalid-input');
  }

  const input: CapturedMissionMutationInput = { scope, view, request: parsedRequest };

  const pending = await loadPendingMutationContext(
    deps,
    scope,
    view,
    parsedRequest,
    remainingMs,
  );
  const commitment = mutationRequestCommitment(scope, pending.stageId, parsedRequest);
  if (
    pending.mutationRow.requestCanonical !== commitment.canonical ||
    pending.mutationRow.requestDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }

  await verifyMutationConsultationsOffLock(
    deps,
    scope,
    parsedRequest.mutation,
    pending.consultations,
    pending.consultationSources,
    pending.target,
  );

  // Validate the durable namespace against the captured trusted configuration
  // BEFORE any permit is minted; a mismatch must leave zero durable permit state.
  const namespace = await loadMutationNamespace(
    deps,
    pending.mutationRow.scopeId as UUID,
    pending.mutationRow.namespaceDigest as Sha256,
    remainingMs,
  );
  const versioning = deps.resolver.resolveNamespace(
    namespace.namespaceRef,
    namespace.descriptor,
  );

  const confirmed = await issueConfirmedMutationPermit(
    deps,
    input,
    pending.stageId,
    pending.mutationRow,
    pending.consultations,
    pending.consultationSources,
    pending.evidenceSnapshotDigest,
    remainingMs,
  );

  const confirmedRevision: ConfirmedRevisionRef = await invokeMutationDocumentOrigin(
    deps,
    confirmed,
    pending.mutationRow,
    parsedRequest,
    versioning,
    remainingMs,
  );

  return {
    invocationId: parsedRequest.invocationId,
    requestDigest: confirmed.requestDigest,
    permitId: confirmed.permitId,
    attemptNumber: confirmed.attemptNumber,
    confirmedRevision,
    evidenceSnapshotDigest: pending.evidenceSnapshotDigest,
  };
}

export type HeldReceipt = Readonly<{
  originalId: UUID;
  disposition: 'held' | 'quarantined' | 'abandoned';
}>;

function slotRecoveryKey(slot: EffectSlot): RecoveryKey {
  return {
    originalId: slot.originalItemId,
    expectedRequestDigest: slot.originalDigest,
  };
}

function decodeRevisionTuple(value: unknown): RevisionRef {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseRevisionRef({
    documentId: String(value[0]),
    revisionId: String(value[1]),
    generation: Number(value[2]),
  });
}

function decodeArtifactTuple(value: unknown): ArtifactRef {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseArtifactRef({
    stageId: String(value[0]) as UUID,
    artifactId: String(value[1]) as UUID,
    versionId: String(value[2]) as UUID,
  });
}

function decodeViewTuple(value: unknown): KnowledgeView {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new LibraryError('corrupt');
  }
  const storyTuple = value[0];
  const attachmentsTuple = value[1];
  if (!Array.isArray(storyTuple) || storyTuple.length !== 4) {
    throw new LibraryError('corrupt');
  }
  if (!Array.isArray(attachmentsTuple) || attachmentsTuple.length !== 2) {
    throw new LibraryError('corrupt');
  }
  return parseKnowledgeView({
    storyRoot: {
      libraryId: String(storyTuple[0]) as UUID,
      rootId: String(storyTuple[1]) as UUID,
      digest: String(storyTuple[2]) as Sha256,
      format: storyTuple[3],
    },
    attachments: {
      id: String(attachmentsTuple[0]) as UUID,
      digest: String(attachmentsTuple[1]) as Sha256,
    },
  });
}

function decodeHandleTuple(value: unknown): SourceHandle {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new LibraryError('corrupt');
  }
  return parseSourceHandle({
    view: decodeViewTuple(value[0]),
    attachmentId: String(value[1]) as UUID,
    memberVersionId: String(value[2]) as UUID,
  });
}

function decodeStoredProvenance(entries: unknown): readonly EvidenceRef[] {
  if (!Array.isArray(entries)) {
    throw new LibraryError('corrupt');
  }
  return entries.map((entry) => parseEvidenceRef(entry));
}

function decodeStoredMutationOperation(value: unknown): Mutation {
  if (!Array.isArray(value) || value.length === 0) {
    throw new LibraryError('corrupt');
  }
  const kind = value[0];
  switch (kind) {
    case 'create-scratch':
      if (value.length !== 3) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'create-scratch',
        title: parseTitle(value[1]),
        body: String(value[2]),
      };
    case 'revise-scratch':
      if (value.length !== 4) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'revise-scratch',
        artifact: decodeArtifactTuple(value[1]),
        expectedRevision: decodeRevisionTuple(value[2]),
        body: String(value[3]),
      };
    case 'create-candidate':
      if (value.length !== 6) {
        throw new LibraryError('corrupt');
      }
      return parseMutation({
        kind: 'create-candidate',
        path: value[1],
        role: value[2],
        title: value[3],
        provenance: value[4],
        body: value[5],
      }) as Extract<Mutation, { kind: 'create-candidate' }>;
    case 'revise-member':
      if (value.length !== 5) {
        throw new LibraryError('corrupt');
      }
      return parseMutation({
        kind: 'revise-member',
        source: decodeHandleTuple(value[1]),
        title: value[2],
        provenance: value[3],
        body: value[4],
      });
    case 'revise-candidate':
      if (value.length !== 6) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'revise-candidate',
        artifact: decodeArtifactTuple(value[1]),
        expectedRevision: decodeRevisionTuple(value[2]),
        title: parseTitle(value[3]),
        provenance: decodeStoredProvenance(value[4]),
        body: String(value[5]),
      };
    case 'discard':
      if (value.length !== 2) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'discard',
        artifact: decodeArtifactTuple(value[1]),
      };
    default:
      throw new LibraryError('corrupt');
  }
}

function mutationRequestFromStoredCanonical(
  canonical: string,
  expectedDigest: Sha256,
): MutationRequest {
  if (digestUtf8Canonical(canonical) !== expectedDigest) {
    throw new LibraryError('conflict');
  }
  const tuple = JSON.parse(canonical) as unknown;
  if (!Array.isArray(tuple) || tuple.length !== 6 || tuple[0] !== 'library.mutation.v1') {
    throw new LibraryError('corrupt');
  }
  return parseMutationRequest({
    invocationId: tuple[3],
    expectedFence: tuple[4],
    mutation: decodeStoredMutationOperation(tuple[5]),
  });
}

function candidateRoleAuthority(
  role: MutationCandidateRole,
): Readonly<{ role: Role; authority: MemberMetadata['authority'] }> {
  if (role === 'private-possibility') {
    return { role: 'private-possibility', authority: 'noncanonical' };
  }
  if (role === 'attributed-lore') {
    return { role: 'lore', authority: 'attributed' };
  }
  return { role: role as Role, authority: 'canon' };
}

function scratchMetadata(title: string): unknown {
  return { title: parseTitle(title) };
}

function candidateMetadataFromMutation(mutation: Mutation): MemberMetadata {
  if (mutation.kind === 'create-candidate') {
    const mapped = candidateRoleAuthority(mutation.role);
    return {
      role: mapped.role,
      authority: mapped.authority,
      visibility: 'storyteller-private',
      title: parseTitle(mutation.title),
      provenance: mutation.provenance,
    };
  }
  if (
    mutation.kind === 'revise-candidate' ||
    mutation.kind === 'revise-member'
  ) {
    return {
      role: 'lore',
      authority: 'canon',
      visibility: 'storyteller-private',
      title: parseTitle(mutation.title),
      provenance: mutation.provenance,
    };
  }
  throw new LibraryError('invalid-input');
}

async function loadMemberSlotPath(
  tx: Transaction,
  libraryId: UUID,
  slotId: UUID,
): Promise<string> {
  const [slot] = await libraryQuery(tx)
    .select({ path: libraryMemberSlot.path })
    .from(libraryMemberSlot)
    .where(
      and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.id, slotId)),
    );
  if (slot === undefined) {
    throw new LibraryError('not-found');
  }
  return parseMemberPath(slot.path);
}

type ResolvedArtifactVersionWrite = Readonly<{
  kind: 'scratch' | 'candidate';
  targetPath: string | null;
  targetSlotId: UUID | null;
  targetBaseLibraryId: UUID | null;
  targetBaseSlotId: UUID | null;
  targetBaseVersionId: UUID | null;
  metadata: unknown;
}>;

export async function resolveArtifactVersionWrite(
  tx: Transaction,
  stageId: UUID,
  mutationRow: typeof libraryMutation.$inferSelect,
  mutation: Mutation,
): Promise<ResolvedArtifactVersionWrite> {
  switch (mutation.kind) {
    case 'create-scratch':
      return {
        kind: 'scratch',
        targetPath: null,
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: scratchMetadata(mutation.title),
      };
    case 'revise-scratch': {
      const prior = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'scratch',
      );
      const stored = prior.metadata;
      if (typeof stored !== 'object' || stored === null) {
        throw new LibraryError('corrupt');
      }
      const titleValue = (stored as { title?: unknown }).title;
      if (titleValue === undefined) {
        throw new LibraryError('corrupt');
      }
      return {
        kind: 'scratch',
        targetPath: null,
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: scratchMetadata(String(titleValue)),
      };
    }
    case 'create-candidate':
      return {
        kind: 'candidate',
        targetPath: parseMemberPath(mutation.path),
        targetSlotId: null,
        targetBaseLibraryId: null,
        targetBaseSlotId: null,
        targetBaseVersionId: null,
        metadata: candidateMetadataFromMutation(mutation),
      };
    case 'revise-member': {
      if (
        mutationRow.baseLibraryId === null ||
        mutationRow.baseSlotId === null ||
        mutationRow.baseMemberVersionId === null
      ) {
        throw new LibraryError('corrupt');
      }
      const path = await loadMemberSlotPath(
        tx,
        mutationRow.baseLibraryId as UUID,
        mutationRow.baseSlotId as UUID,
      );
      const priorMeta = await loadMemberVersionMetadata(
        tx,
        mutationRow.baseLibraryId as UUID,
        mutationRow.baseMemberVersionId as UUID,
        mutationRow.baseSlotId as UUID,
      );
      return {
        kind: 'candidate',
        targetPath: path,
        targetSlotId: mutationRow.baseSlotId as UUID,
        targetBaseLibraryId: mutationRow.baseLibraryId as UUID,
        targetBaseSlotId: mutationRow.baseSlotId as UUID,
        targetBaseVersionId: mutationRow.baseMemberVersionId as UUID,
        metadata: {
          role: priorMeta.role,
          authority: priorMeta.authority,
          visibility: priorMeta.visibility,
          title: parseTitle(mutation.title),
          provenance: mutation.provenance,
        },
      };
    }
    case 'revise-candidate': {
      const prior = await loadActiveArtifactVersion(
        tx,
        stageId,
        mutation.artifact,
        'candidate',
      );
      const priorMeta = parseMemberMetadata(prior.metadata);
      return {
        kind: 'candidate',
        targetPath: prior.targetPath === null ? null : parseMemberPath(prior.targetPath),
        targetSlotId:
          prior.targetSlotId === null ? null : (String(prior.targetSlotId) as UUID),
        targetBaseLibraryId:
          prior.targetBaseLibraryId === null
            ? null
            : (String(prior.targetBaseLibraryId) as UUID),
        targetBaseSlotId:
          prior.targetBaseSlotId === null
            ? null
            : (String(prior.targetBaseSlotId) as UUID),
        targetBaseVersionId:
          prior.targetBaseVersionId === null
            ? null
            : (String(prior.targetBaseVersionId) as UUID),
        metadata: {
          role: priorMeta.role,
          authority: priorMeta.authority,
          visibility: priorMeta.visibility,
          title: parseTitle(mutation.title),
          provenance: mutation.provenance,
        },
      };
    }
    default:
      throw new LibraryError('invalid-input');
  }
}

function assertMutationEligibleForRecover(slot: EffectSlot): void {
  if (slot.disposition === 'quarantined') {
    throw new LibraryError('conflict');
  }
  const current = latestEffectAttempt(slot);
  if (current === undefined) {
    return;
  }
  if (current.state === 'issued') {
    return;
  }
  if (current.state === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (current.state === 'verified') {
    return;
  }
  if (current.state !== 'returned' && current.state !== 'retired-unknown') {
    throw new LibraryError('not-eligible');
  }
}

async function loadKnowledgeViewForStage(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
): Promise<KnowledgeView> {
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, stageRow.storyLibraryId),
        eq(libraryRoot.id, stageRow.storyRootId),
      ),
    );
  const [setRow] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, stageRow.attachmentSetId));
  if (root === undefined || setRow === undefined) {
    throw new LibraryError('corrupt');
  }
  if (setRow.storyLibraryId !== stageRow.storyLibraryId) {
    throw new LibraryError('corrupt');
  }
  return parseKnowledgeView({
    storyRoot: {
      libraryId: stageRow.storyLibraryId as UUID,
      rootId: stageRow.storyRootId as UUID,
      digest: root.digest as Sha256,
      format: 'library.root.v1',
    },
    attachments: {
      id: stageRow.attachmentSetId as UUID,
      digest: setRow.digest as Sha256,
    },
  });
}

type SettleMutationTransactionInput = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
  request: MutationRequest;
  dispatchResult: MutationDispatchResult;
  remainingMs: number;
}>;

const SETTLE_REFUSED_AFTER_QUARANTINE = Symbol('settle-refused-after-quarantine');

async function runMutationSettleTransaction(
  deps: WorkbenchDependencies,
  input: SettleMutationTransactionInput,
): Promise<MutationReceipt> {
  const capturedScope = captureLibraryValue(input.scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedView = captureLibraryValue(input.view, MUTATION_REQUEST_BYTE_CAP);
  const capturedRequest = captureLibraryValue(input.request, MUTATION_REQUEST_BYTE_CAP);
  const capturedDispatch = captureLibraryValue(input.dispatchResult, MUTATION_REQUEST_BYTE_CAP);
  const scope = parseMissionScope(capturedScope);
  const view = parseKnowledgeView(capturedView);
  const request = parseMutationRequest(capturedRequest);
  const dispatchResult = capturedDispatch as MutationDispatchResult;
  const remainingMs = input.remainingMs;

  if (request.invocationId !== dispatchResult.invocationId) {
    throw new LibraryError('invalid-input');
  }

  let settled: MutationReceipt | typeof SETTLE_REFUSED_AFTER_QUARANTINE;
  try {
    settled = await deps.database.transaction(
      libraryPolicy('mutation', remainingMs),
      async (tx) => {
        const binding = await deps.authority.lockEligible(tx, {
          scope,
          expectedView: view,
          action: 'settle',
          invocationId: request.invocationId,
        });
        assertEligibleRunning(binding, scope, view);
        if (binding.invocation === null) {
          throw new LibraryError('not-eligible');
        }

        // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
        await validateCurrentGrants(tx, {
          view: view,
          grants: binding.grants,
          mode: 'write',
        });
        // Evidence snapshot is recomputed and compared BEFORE any pointer or artifact write.
        await recheckEvidenceSnapshot(
          deps,
          tx,
          scope,
          view,
          binding.grants,
          [mutationProvenance(request.mutation)],
          dispatchResult.evidenceSnapshotDigest,
        );

        const [stageRow] = await libraryQuery(tx)
          .select()
          .from(libraryStage)
          .where(eq(libraryStage.missionId, scope.missionId))
          .for('update');
        if (stageRow === undefined) {
          throw new LibraryError('not-found');
        }
        if (stageRow.id !== binding.invocation.stageId) {
          throw new LibraryError('not-eligible');
        }

        const commitment = mutationRequestCommitment(
          scope,
          stageRow.id as UUID,
          request,
        );
        assertInvocationBinding(
          binding.invocation,
          scope,
          stageRow.id as UUID,
          commitment.canonical,
          commitment.digest,
          request,
        );
        if (commitment.digest !== dispatchResult.requestDigest) {
          throw new LibraryError('conflict');
        }

        const [mutationRow] = await libraryQuery(tx)
          .select()
          .from(libraryMutation)
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          )
          .for('update');

        if (mutationRow === undefined) {
          throw new LibraryError('not-found');
        }
        if (
          mutationRow.requestCanonical !== commitment.canonical ||
          mutationRow.requestDigest !== commitment.digest
        ) {
          throw new LibraryError('conflict');
        }
        if (mutationRow.namespaceDigest !== binding.reservation.namespace.namespaceDigest) {
          throw new LibraryError('conflict');
        }
        if (stageRow.storyScopeId !== mutationRow.scopeId) {
          throw new LibraryError('conflict');
        }

        if (mutationRow.status === 'discarded') {
          return { disposition: 'discarded', invocationId: request.invocationId };
        }
        if (mutationRow.status === 'applied') {
          return projectMutationReceipt(tx, stageRow.id as UUID, mutationRow);
        }
        if (mutationRow.status !== 'pending') {
          throw new LibraryError('not-eligible');
        }

        let slot = parseMutationPermitState(mutationRow.permitState, mutationRow);

        // Exact current-attempt fencing precedes any state-changing branch.
        const latest = latestEffectAttempt(slot);
        const fenced = assertCurrentAttempt(slot, {
          permitId: dispatchResult.permitId,
          attemptNumber: dispatchResult.attemptNumber,
          ...(latest?.state === 'issued' ? { executorId: deps.executor.executorId } : {}),
        });
        if (fenced.state !== 'issued' && fenced.state !== 'verified') {
          throw new LibraryError('not-eligible');
        }
        if (
          fenced.state === 'verified' &&
          (fenced.confirmedRef === undefined ||
            fenced.confirmedRef.documentId !== dispatchResult.confirmedRevision.documentId ||
            fenced.confirmedRef.revisionId !== dispatchResult.confirmedRevision.revisionId ||
            fenced.confirmedRef.generation !== dispatchResult.confirmedRevision.generation)
        ) {
          throw new LibraryError('conflict');
        }

        if (stageRow.state !== 'open') {
          const quarantinedSlot = quarantineEffectSlot(slot, {
            permitId: fenced.permitId,
            attemptNumber: fenced.attemptNumber,
          });
          assertMutationUpdate(mutationRow, {
              status: 'quarantined',
              permitState: [quarantinedSlot],
              attemptCount: maxMutationAttemptCount(quarantinedSlot),
            });
          await libraryQuery(tx)
            .update(libraryMutation)
            .set({
              status: 'quarantined',
              permitState: [quarantinedSlot],
              attemptCount: maxMutationAttemptCount(quarantinedSlot),
            })
            .where(
              and(
                eq(libraryMutation.stageId, stageRow.id),
                eq(libraryMutation.invocationId, request.invocationId),
              ),
            );
          // The quarantine above must commit; report the refusal only after
          // this transaction has succeeded (a throw here would roll it back).
          return SETTLE_REFUSED_AFTER_QUARANTINE;
        }

        const stageGrants = grantTuplesFromStageRow(stageRow);
        if (!grantsEqual(stageGrants, binding.grants)) {
          throw new LibraryError('not-eligible');
        }
        await assertNamespaceBinding(
          tx,
          parseUuid(String(stageRow.storyScopeId)),
          binding.reservation.namespace.namespaceDigest,
        );
        const current = latestEffectAttempt(slot);
        if (current === undefined) {
          throw new LibraryError('not-eligible');
        }

        if (current.state === 'verified') {
          if (
            current.permitId !== dispatchResult.permitId ||
            current.attemptNumber !== dispatchResult.attemptNumber ||
            current.confirmedRef === undefined ||
            current.confirmedRef.documentId !== dispatchResult.confirmedRevision.documentId ||
            current.confirmedRef.revisionId !== dispatchResult.confirmedRevision.revisionId ||
            current.confirmedRef.generation !== dispatchResult.confirmedRevision.generation
          ) {
            throw new LibraryError('conflict');
          }
        } else if (current.state === 'issued') {
          if (
            current.permitId !== dispatchResult.permitId ||
            current.attemptNumber !== dispatchResult.attemptNumber ||
            current.executorId !== deps.executor.executorId
          ) {
            throw new LibraryError('conflict');
          }
          slot = markEffectReturned(slot, {
            permitId: dispatchResult.permitId,
            executorId: deps.executor.executorId,
            outcomeCode: 'verified',
          });
          slot = settleEffectVerified(slot, {
            permitId: dispatchResult.permitId,
            executorId: deps.executor.executorId,
            attemptNumber: dispatchResult.attemptNumber,
            confirmedRef: dispatchResult.confirmedRevision,
          });
        } else {
          throw new LibraryError('not-eligible');
        }

        if (stageRow.fence !== mutationRow.expectedFence) {
          throw new LibraryError('conflict');
        }

        const reservedDocumentId = mutationRow.reservedDocumentId;
        if (
          reservedDocumentId === null ||
          dispatchResult.confirmedRevision.documentId !== reservedDocumentId
        ) {
          throw new LibraryError('corrupt');
        }

        const artifactId = mutationRow.reservedArtifactId as UUID;
        const versionId = mutationRow.reservedArtifactVersionId as UUID;
        const versionWrite = await resolveArtifactVersionWrite(
          tx,
          stageRow.id as UUID,
          mutationRow,
          request.mutation,
        );
        const newFence = stageRow.fence + 1;

        const versionValues = {
          stageId: stageRow.id,
          artifactId,
          versionId,
          kind: versionWrite.kind,
          scopeId: mutationRow.scopeId,
          documentId: dispatchResult.confirmedRevision.documentId,
          revisionId: dispatchResult.confirmedRevision.revisionId,
          generation: BigInt(dispatchResult.confirmedRevision.generation),
          targetPath: versionWrite.targetPath,
          targetSlotId: versionWrite.targetSlotId,
          targetBaseLibraryId: versionWrite.targetBaseLibraryId,
          targetBaseSlotId: versionWrite.targetBaseSlotId,
          targetBaseVersionId: versionWrite.targetBaseVersionId,
          baseRootLibraryId: null,
          baseRootOrdinal: null,
          baseRootId: null,
          metadata: versionWrite.metadata,
          creatingInvocationId: request.invocationId,
        };
        assertRowFits('library_artifact_version', versionValues);
        await libraryQuery(tx).insert(libraryArtifactVersion).values(versionValues);

        const [existingPointer] = await libraryQuery(tx)
          .select()
          .from(libraryActiveArtifact)
          .where(
            and(
              eq(libraryActiveArtifact.stageId, stageRow.id),
              eq(libraryActiveArtifact.artifactId, artifactId),
            ),
          );
        if (existingPointer === undefined) {
          const pointerValues = {
            stageId: stageRow.id,
            artifactId,
            versionId,
            targetPath: versionWrite.targetPath,
            targetSlotId: versionWrite.targetSlotId,
          };
          assertRowFits('library_active_artifact', pointerValues);
          await libraryQuery(tx).insert(libraryActiveArtifact).values(pointerValues);
        } else {
          assertProspectiveRowFits('library_active_artifact', existingPointer, {
            versionId,
            targetPath: versionWrite.targetPath,
            targetSlotId: versionWrite.targetSlotId,
          });
          await libraryQuery(tx)
            .update(libraryActiveArtifact)
            .set({
              versionId,
              targetPath: versionWrite.targetPath,
              targetSlotId: versionWrite.targetSlotId,
            })
            .where(
              and(
                eq(libraryActiveArtifact.stageId, stageRow.id),
                eq(libraryActiveArtifact.artifactId, artifactId),
              ),
            );
        }

        const pendingPointer =
          stageRow.pendingInvocationId === request.invocationId
            ? null
            : stageRow.pendingInvocationId;
        assertProspectiveRowFits('library_stage', stageRow, { fence: newFence, pendingInvocationId: pendingPointer });
        await libraryQuery(tx)
          .update(libraryStage)
          .set({
            fence: newFence,
            pendingInvocationId: pendingPointer,
          })
          .where(eq(libraryStage.id, stageRow.id));

        assertMutationUpdate(mutationRow, {
            status: 'applied',
            settledFence: newFence,
            settledDigest: commitment.digest,
            permitState: [slot],
            attemptCount: maxMutationAttemptCount(slot),
          });

        await libraryQuery(tx)
          .update(libraryMutation)
          .set({
            status: 'applied',
            settledFence: newFence,
            settledDigest: commitment.digest,
            permitState: [slot],
            attemptCount: maxMutationAttemptCount(slot),
          })
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          );

        const [pointerAfter] = await libraryQuery(tx)
          .select()
          .from(libraryActiveArtifact)
          .where(
            and(
              eq(libraryActiveArtifact.stageId, stageRow.id),
              eq(libraryActiveArtifact.artifactId, artifactId),
            ),
          );
        if (pointerAfter === undefined || String(pointerAfter.versionId) !== versionId) {
          return { disposition: 'superseded', invocationId: request.invocationId };
        }

        const [settledRow] = await libraryQuery(tx)
          .select()
          .from(libraryMutation)
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          );
        if (settledRow === undefined) {
          throw new LibraryError('corrupt');
        }
        return projectMutationReceipt(tx, stageRow.id as UUID, settledRow);
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
  if (settled === SETTLE_REFUSED_AFTER_QUARANTINE) {
    throw new LibraryError('not-eligible');
  }
  return settled;
}

export async function settleMutation(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  request: MutationRequest,
  dispatchResult: MutationDispatchResult,
  remainingMs: number,
): Promise<MutationReceipt> {
  return runMutationSettleTransaction(deps, {
    scope: bound.scope,
    view: bound.view,
    request,
    dispatchResult,
    remainingMs,
  });
}

type RecoverPermitIssue = Readonly<{
  view: KnowledgeView;
  stageId: UUID;
  mutationRow: typeof libraryMutation.$inferSelect;
  request: MutationRequest;
  permitId: UUID;
  attemptNumber: 1 | 2;
  slot: EffectSlot;
  confirmedRevision?: ConfirmedRevisionRef;
  evidenceSnapshotDigest: Sha256;
}>;

async function issueRecoveredMutationPermit(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  key: RecoveryKey,
  remainingMs: number,
): Promise<RecoverPermitIssue> {
  const preview = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [stageRow] = await libraryQuery(tx)
        .select()
        .from(libraryStage)
        .where(eq(libraryStage.missionId, scope.missionId));
      if (stageRow === undefined) {
        return undefined;
      }
      const [mutationRow] = await libraryQuery(tx)
        .select()
        .from(libraryMutation)
        .where(
          and(
            eq(libraryMutation.stageId, stageRow.id),
            eq(libraryMutation.invocationId, key.originalId),
          ),
        );
      if (mutationRow === undefined) {
        return undefined;
      }
      return { stageRow, mutationRow };
    },
  );
  if (preview === undefined) {
    throw new LibraryError('not-found');
  }
  if (preview.mutationRow.requestDigest !== key.expectedRequestDigest) {
    throw new LibraryError('conflict');
  }
  if (preview.mutationRow.status !== 'pending') {
    throw new LibraryError('not-eligible');
  }

  const request = mutationRequestFromStoredCanonical(
    preview.mutationRow.requestCanonical,
    key.expectedRequestDigest,
  );
  if (String(request.invocationId) !== String(key.originalId)) {
    throw new LibraryError('conflict');
  }

  // Off-lock revalidation BEFORE any recovery permit state: original canonical
  // request, consultation records, selected source bytes and trusted namespace.
  const recoveryView = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => loadKnowledgeViewForStage(tx, preview.stageRow),
  );
  const pending = await loadPendingMutationContext(
    deps,
    scope,
    recoveryView,
    request,
    remainingMs,
  );
  const recoveryCommitment = mutationRequestCommitment(scope, pending.stageId, request);
  if (
    pending.mutationRow.requestCanonical !== recoveryCommitment.canonical ||
    pending.mutationRow.requestDigest !== recoveryCommitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  await verifyMutationConsultationsOffLock(
    deps,
    scope,
    request.mutation,
    pending.consultations,
    pending.consultationSources,
    pending.target,
  );
  const recoveryNamespace = await loadMutationNamespace(
    deps,
    pending.mutationRow.scopeId as UUID,
    pending.mutationRow.namespaceDigest as Sha256,
    remainingMs,
  );
  deps.resolver.resolveNamespace(recoveryNamespace.namespaceRef, recoveryNamespace.descriptor);

  try {
    return await deps.database.transaction(
      libraryPolicy('mutation', remainingMs),
      async (tx) => {
        const expectedView = await loadKnowledgeViewForStage(tx, preview.stageRow);
        const binding = await deps.authority.lockEligible(tx, {
          scope,
          expectedView,
          action: 'dispatch',
          invocationId: request.invocationId,
        });
        assertEligibleRunning(binding, scope, binding.view);
        if (binding.invocation === null) {
          throw new LibraryError('not-eligible');
        }
        assertInvocationBinding(
          binding.invocation,
          scope,
          preview.stageRow.id as UUID,
          recoveryCommitment.canonical,
          recoveryCommitment.digest,
          request,
        );

        // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
        await validateCurrentGrants(tx, {
          view: binding.view,
          grants: binding.grants,
          mode: 'write',
        });
        await recheckEvidenceSnapshot(
          deps,
          tx,
          scope,
          binding.view,
          binding.grants,
          [mutationProvenance(request.mutation)],
          pending.evidenceSnapshotDigest,
        );

        const [stageRow] = await libraryQuery(tx)
          .select()
          .from(libraryStage)
          .where(eq(libraryStage.id, preview.stageRow.id))
          .for('update');
        if (stageRow === undefined) {
          throw new LibraryError('not-found');
        }
        if (stageRow.state !== 'open') {
          throw new LibraryError('not-eligible');
        }
        if (stageRow.pendingInvocationId !== request.invocationId) {
          throw new LibraryError('not-eligible');
        }

        const [mutationRow] = await libraryQuery(tx)
          .select()
          .from(libraryMutation)
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          )
          .for('update');
        if (mutationRow === undefined || mutationRow.status !== 'pending') {
          throw new LibraryError('not-eligible');
        }
        if (mutationRow.requestDigest !== key.expectedRequestDigest) {
          throw new LibraryError('conflict');
        }
        if (
          mutationRow.requestCanonical !== recoveryCommitment.canonical ||
          mutationRow.requestDigest !== recoveryCommitment.digest
        ) {
          throw new LibraryError('conflict');
        }
        if (stageRow.fence !== mutationRow.expectedFence) {
          throw new LibraryError('conflict');
        }
        if (stageRow.storyScopeId !== mutationRow.scopeId) {
          throw new LibraryError('conflict');
        }
        if (!grantsEqual(grantTuplesFromStageRow(stageRow), binding.grants)) {
          throw new LibraryError('not-eligible');
        }
        await assertNamespaceBinding(
          tx,
          parseUuid(String(stageRow.storyScopeId)),
          binding.reservation.namespace.namespaceDigest,
        );
        if (mutationRow.namespaceDigest !== binding.reservation.namespace.namespaceDigest) {
          throw new LibraryError('conflict');
        }
        for (const record of pending.consultations) {
          if (!grantsEqual(record.capturedGrantTuples, binding.grants)) {
            throw new LibraryError('not-eligible');
          }
        }

        let slot = parseMutationPermitState(mutationRow.permitState, mutationRow);
        assertMutationEligibleForRecover(slot);
        const current = latestEffectAttempt(slot);
        if (current === undefined) {
          throw new LibraryError('not-eligible');
        }

        if (current.state === 'verified' && current.confirmedRef !== undefined) {
          return {
            view: binding.view,
            stageId: stageRow.id as UUID,
            mutationRow,
            request,
            permitId: current.permitId,
            attemptNumber: current.attemptNumber,
            slot,
            confirmedRevision: current.confirmedRef,
            evidenceSnapshotDigest: pending.evidenceSnapshotDigest,
          };
        }

        if (current.state === 'issued') {
          if (current.executorId === deps.executor.executorId) {
            throw new LibraryError('not-eligible');
          }
          const stopped = deps.executor.stoppedExecutors.find(
            (entry) =>
              entry.executorId === current.executorId &&
              entry.exitReceiptId.length > 0,
          );
          if (stopped === undefined) {
            throw new LibraryError('not-eligible');
          }
          slot = retireHolderForRecovery(
            slot,
            {
              priorExecutorId: current.executorId,
              exitReceiptId: stopped.exitReceiptId,
            },
            deps.executor,
          );
        }

        assertBoundedExecutorId(deps.executor.executorId);
        const permitId = parseUuid(randomUUID());
        const attemptId = parseUuid(randomUUID());
        const issued = recoverIssuePermit(slot, slotRecoveryKey(slot), deps.executor, {
          executorId: deps.executor.executorId,
          attemptId,
          permitId,
        });
        const confirmed = acknowledgePermitIssue(issued, 'confirmed');
        const attempt = latestEffectAttempt(confirmed);
        if (attempt === undefined || attempt.state !== 'issued') {
          throw new LibraryError('corrupt');
        }

        assertMutationUpdate(mutationRow, {
            permitState: [confirmed],
            attemptCount: maxMutationAttemptCount(confirmed),
          });

        await libraryQuery(tx)
          .update(libraryMutation)
          .set({
            permitState: [confirmed],
            attemptCount: maxMutationAttemptCount(confirmed),
          })
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, request.invocationId),
            ),
          );

        return {
          view: binding.view,
          stageId: stageRow.id as UUID,
          mutationRow,
          request,
          permitId: attempt.permitId,
          attemptNumber: attempt.attemptNumber,
          slot: confirmed,
          evidenceSnapshotDigest: pending.evidenceSnapshotDigest,
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

export async function recoverMutation(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  key: RecoveryKey,
  remainingMs: number,
): Promise<MutationReceipt> {
  const capturedScope = captureLibraryValue(scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedKey = captureLibraryValue(key, MUTATION_REQUEST_BYTE_CAP);
  const parsedScope = parseMissionScope(capturedScope);
  const parsedKey = capturedKey as RecoveryKey;

  const recovered = await issueRecoveredMutationPermit(
    deps,
    parsedScope,
    parsedKey,
    remainingMs,
  );

  let confirmedRevision = recovered.confirmedRevision;
  let permitId = recovered.permitId;
  let attemptNumber = recovered.attemptNumber;

  if (confirmedRevision === undefined) {
    const namespace = await loadMutationNamespace(
      deps,
      recovered.mutationRow.scopeId as UUID,
      recovered.mutationRow.namespaceDigest as Sha256,
      remainingMs,
    );
    const resolver = deps.resolver;
    const versioning = resolver.resolveNamespace(
      namespace.namespaceRef,
      namespace.descriptor,
    );
    const confirmed: ConfirmedMutationPermit = {
      stageId: recovered.stageId,
      slot: recovered.slot,
      permitId: recovered.permitId,
      attemptNumber: recovered.attemptNumber,
      replayedPermit: false,
      requestDigest: parsedKey.expectedRequestDigest,
    };
    confirmedRevision = await invokeMutationDocumentOrigin(
      deps,
      confirmed,
      recovered.mutationRow,
      recovered.request,
      versioning,
      remainingMs,
    );
    permitId = recovered.permitId;
    attemptNumber = recovered.attemptNumber;
  }

  return settleMutation(
    deps,
    { scope: parsedScope, view: recovered.view },
    recovered.request,
    {
      invocationId: recovered.request.invocationId,
      requestDigest: parsedKey.expectedRequestDigest,
      permitId,
      attemptNumber,
      confirmedRevision,
      evidenceSnapshotDigest: recovered.evidenceSnapshotDigest,
    },
    remainingMs,
  );
}

export async function abandonMutation(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  key: RecoveryKey,
  remainingMs: number,
): Promise<HeldReceipt> {
  const capturedScope = captureLibraryValue(scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedKey = captureLibraryValue(key, MUTATION_REQUEST_BYTE_CAP);
  const parsedScope = parseMissionScope(capturedScope);
  const parsedKey = capturedKey as RecoveryKey;

  const preview = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [stageRow] = await libraryQuery(tx)
        .select()
        .from(libraryStage)
        .where(eq(libraryStage.missionId, parsedScope.missionId));
      if (stageRow === undefined) {
        return undefined;
      }
      const [mutationRow] = await libraryQuery(tx)
        .select()
        .from(libraryMutation)
        .where(
          and(
            eq(libraryMutation.stageId, stageRow.id),
            eq(libraryMutation.invocationId, parsedKey.originalId),
          ),
        );
      if (mutationRow === undefined) {
        return undefined;
      }
      return { stageRow, mutationRow };
    },
  );
  if (preview === undefined) {
    throw new LibraryError('not-found');
  }
  if (preview.mutationRow.requestDigest !== parsedKey.expectedRequestDigest) {
    throw new LibraryError('conflict');
  }
  if (
    preview.mutationRow.status !== 'pending' &&
    preview.mutationRow.status !== 'quarantined'
  ) {
    throw new LibraryError('not-eligible');
  }

  try {
    return await deps.database.transaction(
      libraryPolicy('mutation', remainingMs),
      async (tx) => {
        const custody = await deps.authority.lockCustody(tx, parsedScope);
        // Exact custody binding and current terminal authority. A live or
        // foreign mission is refused; abandonment never restores active state.
        if (!missionScopeEqual(custody.scope, parsedScope)) {
          throw new LibraryError('not-found');
        }
        if (custody.phase !== 'terminated') {
          throw new LibraryError('not-eligible');
        }
        // NOTE: abandonment does not prove the remote effect was cancelled or
        // that an earlier holder process stopped; any live or unknown holder
        // stays recorded in the retained attempt history (never retired here).

        const [stageRow] = await libraryQuery(tx)
          .select()
          .from(libraryStage)
          .where(eq(libraryStage.id, preview.stageRow.id))
          .for('update');
        if (stageRow === undefined) {
          throw new LibraryError('not-found');
        }
        if (stageRow.missionId !== parsedScope.missionId) {
          throw new LibraryError('not-found');
        }

        const [mutationRow] = await libraryQuery(tx)
          .select()
          .from(libraryMutation)
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, parsedKey.originalId),
            ),
          )
          .for('update');
        if (mutationRow === undefined) {
          throw new LibraryError('not-eligible');
        }
        const decision = decideAbandonEligibility({
          receiptStatus: mutationRow.status,
          operationPhase: custody.phase,
          stageState: stageRow.state,
          stagePendingInvocationId: stageRow.pendingInvocationId,
          originalId: parsedKey.originalId,
          keyDigest: parsedKey.expectedRequestDigest,
          storedDigest: mutationRow.requestDigest,
          canonicalDigest: createHash('sha256')
            .update(mutationRow.requestCanonical)
            .digest('hex'),
        });
        if (decision !== 'allow') {
          throw new LibraryError(decision);
        }

        const slot = parseMutationPermitState(mutationRow.permitState, mutationRow);
        const { slot: abandonedSlot, held } = abandonEffectSlot(slot, parsedKey);

        // Clear only the verified matching pointer; all receipts and attempt
        // history stay retained.
        assertProspectiveRowFits('library_stage', stageRow, { state: 'abandoned', pendingInvocationId: null });
        await libraryQuery(tx)
          .update(libraryStage)
          .set({
            state: 'abandoned',
            pendingInvocationId: null,
          })
          .where(
            and(
              eq(libraryStage.id, stageRow.id),
              eq(libraryStage.pendingInvocationId, parsedKey.originalId),
            ),
          );

        assertMutationUpdate(mutationRow, {
            permitState: [abandonedSlot],
            attemptCount: maxMutationAttemptCount(abandonedSlot),
          });

        await libraryQuery(tx)
          .update(libraryMutation)
          .set({
            permitState: [abandonedSlot],
            attemptCount: maxMutationAttemptCount(abandonedSlot),
          })
          .where(
            and(
              eq(libraryMutation.stageId, stageRow.id),
              eq(libraryMutation.invocationId, parsedKey.originalId),
            ),
          );

        return {
          originalId: held.originalItemId,
          disposition: held.disposition,
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}


export type SealBodyVerifiedSnapshot = Readonly<{
  body: BodyRef;
  scope: MissionScope;
  view: KnowledgeView;
  stageId: UUID;
  fence: number;
  selected: readonly ArtifactRef[];
  evidence: readonly EvidenceRef[];
  capturedGrantTuples: readonly GrantTuple[];
  sealCommitment: Commitment;
  reservedSealId: UUID;
  /** Verified evidence-snapshot digest over body and selected-artifact evidence. */
  evidenceSnapshotDigest: Sha256;
}>;

function sortArtifactRefsById(refs: readonly ArtifactRef[]): ArtifactRef[] {
  return [...refs].sort((left, right) => left.artifactId.localeCompare(right.artifactId));
}

function artifactRefEqual(left: ArtifactRef, right: ArtifactRef): boolean {
  return (
    left.stageId === right.stageId &&
    left.artifactId === right.artifactId &&
    left.versionId === right.versionId
  );
}

function sortedArtifactRefsEqual(
  left: readonly ArtifactRef[],
  right: readonly ArtifactRef[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    if (!artifactRefEqual(left[index]!, right[index]!)) {
      return false;
    }
  }
  return true;
}

function distinctConsultationIdsFromEvidence(
  evidenceLists: readonly (readonly EvidenceRef[])[],
): UUID[] {
  const seen = new Set<string>();
  const ids: UUID[] = [];
  for (const list of evidenceLists) {
    for (const entry of list) {
      if (!isConsultationEvidence(entry)) {
        continue;
      }
      const key = entry.consultationId;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      ids.push(key);
    }
  }
  return ids;
}

async function loadScopeNamespaceForStage(
  tx: Transaction,
  scopeId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<Readonly<{ namespaceRef: NamespaceRef; descriptor: NamespaceDescriptorTuple }>> {
  const matches = namespaces.filter((entry) => entry.scopeId === scopeId);
  if (matches.length !== 1) {
    throw new LibraryError('conflict');
  }
  const namespaceConfig = matches[0]!;
  const commitment = commitmentNamespace({
    deploymentId: namespaceConfig.deploymentId,
    endpoint: namespaceConfig.endpoint,
    region: namespaceConfig.region,
    bucket: namespaceConfig.bucket,
  });
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  if (
    scope === undefined ||
    scope.namespaceDescriptor !== commitment.canonical ||
    scope.deploymentId !== namespaceConfig.deploymentId ||
    scope.bucket !== namespaceConfig.bucket ||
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

type SealArtifactCapture = Readonly<{
  ref: ArtifactRef;
  versionRow: typeof libraryArtifactVersion.$inferSelect;
  summary: ArtifactSummary;
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: RevisionRef;
  commitmentInput: SelectedArtifactCommitmentInput;
}>;

type SealBodyTransactionCapture = Readonly<{
  validated: ValidatedBodyBinding;
  grants: readonly GrantTuple[];
  namespaceDigest: Sha256;
  artifacts: readonly SealArtifactCapture[];
  consultations: readonly ConsultationRecord[];
  consultationSources: ReadonlyMap<UUID, ConsultationSourceRef>;
  evidenceLists: readonly (readonly EvidenceRef[])[];
  evidenceTargets: readonly (EvidenceTargetFacts | null)[];
  evidenceSnapshotDigest: Sha256;
}>;

async function verifySealBodyTransaction(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  view: KnowledgeView,
  bodyRef: BodyRef,
  remainingMs: number,
): Promise<SealBodyTransactionCapture> {
  return deps.database.transaction(libraryPolicy('seal', remainingMs), async (tx) => {
    const binding = await deps.authority.lockEligible(tx, {
      scope,
      expectedView: view,
      action: 'seal',
    });
    assertEligibleRunning(binding, scope, view);

    const validated = await deps.authority.checkBody(tx, scope, bodyRef);
    if (validated.body.id !== bodyRef.id || validated.body.digest !== bodyRef.digest) {
      throw new LibraryError('conflict');
    }
    if (!missionScopeEqual(validated.scope, scope)) {
      throw new LibraryError('conflict');
    }
    if (!viewsMatch(validated.view, view)) {
      throw new LibraryError('conflict');
    }

    // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
    await validateCurrentGrants(tx, {
      view: view,
      grants: binding.grants,
      mode: 'write',
    });

    const [stageRow] = await libraryQuery(tx)
      .select()
      .from(libraryStage)
      .where(eq(libraryStage.missionId, scope.missionId))
      .for('update');
    if (stageRow === undefined) {
      throw new LibraryError('not-found');
    }
    if (stageRow.state !== 'open') {
      throw new LibraryError('not-eligible');
    }
    if ((stageRow.id as UUID) !== validated.stageId) {
      throw new LibraryError('not-eligible');
    }
    if (stageRow.fence !== validated.fence) {
      throw new LibraryError('conflict');
    }
    if (stageRow.pendingInvocationId !== null) {
      throw new LibraryError('busy');
    }

    const stageGrants = grantTuplesFromStageRow(stageRow);
    if (!grantsEqual(stageGrants, binding.grants)) {
      throw new LibraryError('not-eligible');
    }
    await assertNamespaceBinding(
      tx,
      parseUuid(String(stageRow.storyScopeId)),
      binding.reservation.namespace.namespaceDigest,
    );

    const activePointers = await libraryQuery(tx)
      .select()
      .from(libraryActiveArtifact)
      .where(eq(libraryActiveArtifact.stageId, stageRow.id));

    let activeCandidateCount = 0;
    for (const pointer of activePointers) {
      const [versionRow] = await libraryQuery(tx)
        .select({ kind: libraryArtifactVersion.kind })
        .from(libraryArtifactVersion)
        .where(
          and(
            eq(libraryArtifactVersion.stageId, stageRow.id),
            eq(libraryArtifactVersion.artifactId, pointer.artifactId),
            eq(libraryArtifactVersion.versionId, pointer.versionId),
          ),
        );
      if (versionRow === undefined) {
        throw new LibraryError('corrupt');
      }
      if (versionRow.kind === 'candidate') {
        activeCandidateCount += 1;
      }
    }

    const sortedBodySelected = sortArtifactRefsById(validated.selected);
    if (sortedBodySelected.length > MAX_SEAL_SELECTED_ARTIFACTS) {
      throw new LibraryError('limit-exceeded');
    }
    if (sortedBodySelected.length === 0) {
      if (activeCandidateCount > 0) {
        throw new LibraryError('not-eligible');
      }
    }

    const seenTargets = new Set<string>();
    const artifacts: SealArtifactCapture[] = [];

    for (const ref of sortedBodySelected) {
      const versionRow = await loadActiveArtifactVersion(
        tx,
        stageRow.id as UUID,
        ref,
        'candidate',
      );
      if (ref.stageId !== validated.stageId) {
        throw new LibraryError('not-eligible');
      }
      if (versionRow.targetPath === null) {
        throw new LibraryError('corrupt');
      }
      if (seenTargets.has(versionRow.targetPath)) {
        throw new LibraryError('conflict');
      }
      seenTargets.add(versionRow.targetPath);

      const namespace = await loadScopeNamespaceForStage(
        tx,
        versionRow.scopeId as UUID,
        deps.namespaces,
      );
      const revision = parseRevisionRef({
        documentId: String(versionRow.documentId),
        revisionId: String(versionRow.revisionId),
        generation: generationFromSql(versionRow.generation),
      });
      const summary = artifactSummaryFromVersionRow(ref, versionRow);
      if (summary.kind !== 'candidate') {
        throw new LibraryError('not-eligible');
      }
      const metadata = parseMemberMetadata(versionRow.metadata);

      artifacts.push({
        ref,
        versionRow,
        summary,
        namespaceRef: namespace.namespaceRef,
        descriptor: namespace.descriptor,
        d01Ref: revision,
        commitmentInput: {
          artifact: ref,
          targetPath: summary.targetPath,
          baseVersionId: summary.baseVersionId,
          scopeId: parseUuid(String(versionRow.scopeId)),
          revision,
          metadata,
        },
      });
    }

    const evidenceLists: (readonly EvidenceRef[])[] = [
      validated.evidence,
      ...artifacts.map((entry) => entry.commitmentInput.metadata.provenance),
    ];
    const evidenceTargets: (EvidenceTargetFacts | null)[] = [
      null,
      ...artifacts.map((entry) => ({
        role: entry.commitmentInput.metadata.role,
        authority: entry.commitmentInput.metadata.authority,
      })),
    ];
    for (const list of evidenceLists) {
      assertEvidenceListShape(list);
    }
    const consultationIds = distinctConsultationIdsFromEvidence(evidenceLists);
    if (consultationIds.length > MAX_SEAL_DISTINCT_CONSULTATIONS) {
      throw new LibraryError('limit-exceeded');
    }

    let consultations: readonly ConsultationRecord[] = [];
    const consultationSources = new Map<UUID, ConsultationSourceRef>();
    if (consultationIds.length > 0) {
      consultations = await deps.authority.checkConsultations(tx, scope, consultationIds);
      if (consultations.length !== consultationIds.length) {
        throw new LibraryError('not-eligible');
      }
      const seen = new Set(consultations.map((record) => record.consultationId));
      for (const id of consultationIds) {
        if (!seen.has(id)) {
          throw new LibraryError('not-eligible');
        }
      }
      for (const list of evidenceLists) {
        for (const entry of list) {
          if (!isConsultationEvidence(entry)) {
            continue;
          }
          if (consultationSources.has(entry.consultationId)) {
            continue;
          }
          consultationSources.set(
            entry.consultationId,
            await resolveConsultationSource(
              tx,
              view,
              binding.grants,
              entry.handle,
              deps.namespaces,
            ),
          );
        }
      }
      for (const record of consultations) {
        if (!grantsEqual(record.capturedGrantTuples, binding.grants)) {
          throw new LibraryError('not-eligible');
        }
      }
    }

    const evidenceSnapshotDigest = await computeEvidenceSnapshotDigest(
      deps,
      tx,
      scope,
      view,
      binding.grants,
      evidenceLists,
    );

    return {
      validated: {
        ...validated,
        selected: sortedBodySelected,
      },
      grants: binding.grants,
      namespaceDigest: binding.reservation.namespace.namespaceDigest,
      artifacts,
      consultations,
      consultationSources,
      evidenceLists,
      evidenceTargets,
      evidenceSnapshotDigest,
    };
  });
}

async function verifySealConsultationsOffLock(
  deps: WorkbenchDependencies,
  scope: MissionScope,
  evidenceLists: readonly (readonly EvidenceRef[])[],
  evidenceTargets: readonly (EvidenceTargetFacts | null)[],
  consultations: readonly ConsultationRecord[],
  consultationSources: ReadonlyMap<UUID, ConsultationSourceRef>,
): Promise<void> {
  const recordById = new Map(consultations.map((record) => [record.consultationId, record]));
  const resolver = deps.resolver;
  const verifiedReads = new Set<UUID>();
  for (const [listIndex, list] of evidenceLists.entries()) {
    const listTarget = evidenceTargets[listIndex] ?? null;
    for (const entry of list) {
      if (!isConsultationEvidence(entry)) {
        continue;
      }
      const record = recordById.get(entry.consultationId);
      if (record === undefined) {
        throw new LibraryError('not-eligible');
      }
      if (!missionScopeEqual(record.scope, scope)) {
        throw new LibraryError('not-eligible');
      }
      const source = consultationSources.get(entry.consultationId);
      if (source === undefined) {
        throw new LibraryError('not-eligible');
      }
      assertSealConsultationSourceRole(entry, source);
      if (listTarget !== null) {
        assertEvidenceTargetPolicy(entry.relation, listTarget);
      }
      if (verifiedReads.has(entry.consultationId)) {
        verifyConsultationEvidenceBytesAgainstRecord(entry, record);
        continue;
      }
      verifiedReads.add(entry.consultationId);
      const versioning = resolver.resolveNamespace(
        source.namespaceRef,
        source.descriptor,
      );
      try {
        const readResult = await versioning.read(source.d01Ref);
        const projected = projectDocumentContent(readResult.record.content);
        verifyConsultationEvidenceBytes(entry, record, projected);
      } catch (error) {
        if (error instanceof DocumentVersioningError) {
          throw new LibraryError('unavailable');
        }
        if (error instanceof LibraryError) {
          throw error;
        }
        throw new LibraryError('unavailable');
      }
    }
  }
}

async function verifySealArtifactsOffLock(
  deps: WorkbenchDependencies,
  artifacts: readonly SealArtifactCapture[],
  namespaceDigest: Sha256,
): Promise<void> {
  const resolver = deps.resolver;
  for (const artifact of artifacts) {
    if (artifact.namespaceRef.namespaceDigest !== namespaceDigest) {
      throw new LibraryError('conflict');
    }
    const versioning = resolver.resolveNamespace(
      artifact.namespaceRef,
      artifact.descriptor,
    );
    try {
      const readResult = await versioning.read(artifact.d01Ref);
      const record = readResult.record;
      const expected = artifact.d01Ref;
      if (
        record.documentId !== expected.documentId ||
        record.generation !== expected.generation
      ) {
        throw new LibraryError('not-eligible');
      }
      projectDocumentContent(record.content);
      void readResult.bytes;
    } catch (error) {
      if (error instanceof DocumentVersioningError) {
        throw new LibraryError('unavailable');
      }
      if (error instanceof LibraryError) {
        throw error;
      }
      throw new LibraryError('unavailable');
    }
  }
}

export async function verifySealBody(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  body: BodyRef,
  remainingMs: number,
): Promise<SealBodyVerifiedSnapshot> {
  const capturedScope = captureLibraryValue(bound.scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedView = captureLibraryValue(bound.view, MUTATION_REQUEST_BYTE_CAP);
  const capturedBody = captureLibraryValue(body, MUTATION_REQUEST_BYTE_CAP);
  const scope = parseMissionScope(capturedScope);
  const view = parseKnowledgeView(capturedView);
  const bodyRef = parseBodyRef(capturedBody);

  let capture: SealBodyTransactionCapture;
  try {
    capture = await verifySealBodyTransaction(deps, scope, view, bodyRef, remainingMs);
  } catch (error) {
    propagateTransactionError(error);
  }

  await verifySealArtifactsOffLock(deps, capture.artifacts, capture.namespaceDigest);
  await verifySealConsultationsOffLock(
    deps,
    scope,
    capture.evidenceLists,
    capture.evidenceTargets,
    capture.consultations,
    capture.consultationSources,
  );

  const reservedSealId = parseUuid(randomUUID());
  const selectedForCommitment = sortArtifactRefsById(
    capture.artifacts.map((entry) => entry.ref),
  );
  const sortedInputs = [...capture.artifacts]
    .sort((left, right) => left.ref.artifactId.localeCompare(right.ref.artifactId))
    .map((entry) => entry.commitmentInput);

  const sealCommitment = commitmentSeal({
    sealId: reservedSealId,
    scope,
    view,
    stageId: capture.validated.stageId,
    fence: capture.validated.fence,
    body: capture.validated.body,
    capturedGrantTuples: capture.grants,
    selected: sortedInputs,
    evidence: capture.validated.evidence,
  });

  // LIB-E1-R06 T02: full prospective seal row (exact aggregate selected evidence) before commit.
  assertRowFits('library_seal', {
    stageId: capture.validated.stageId,
    id: reservedSealId,
    digest: sealCommitment.digest,
    fence: capture.validated.fence,
    bodyRefId: capture.validated.body.id,
    bodyDigest: capture.validated.body.digest,
    selectedArtifactVersions: selectedForCommitment,
    capturedGrantTuples: capture.grants,
    evidence: capture.validated.evidence,
  });

  return {
    body: capture.validated.body,
    scope,
    view,
    stageId: capture.validated.stageId,
    fence: capture.validated.fence,
    selected: selectedForCommitment,
    evidence: capture.validated.evidence,
    capturedGrantTuples: capture.grants,
    sealCommitment,
    reservedSealId,
    evidenceSnapshotDigest: capture.evidenceSnapshotDigest,
  };
}

function evidenceRefsEqual(
  left: readonly EvidenceRef[],
  right: readonly EvidenceRef[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return JSON.stringify(left) === JSON.stringify(right);
}

type CapturedSealCommitInput = Readonly<{
  scope: MissionScope;
  view: KnowledgeView;
  body: BodyRef;
  stageId: UUID;
  fence: number;
  selected: readonly ArtifactRef[];
  evidence: readonly EvidenceRef[];
  capturedGrantTuples: readonly GrantTuple[];
  reservedSealId: UUID;
  sealCommitment: Commitment;
  evidenceSnapshotDigest: Sha256;
}>;

async function runCommitSealTransaction(
  deps: WorkbenchDependencies,
  captured: CapturedSealCommitInput,
  remainingMs: number,
): Promise<StageSealRef> {
  return deps.database.transaction(libraryPolicy('seal', remainingMs), async (tx) => {
    const binding = await deps.authority.lockEligible(tx, {
      scope: captured.scope,
      expectedView: captured.view,
      action: 'seal',
    });
    assertEligibleRunning(binding, captured.scope, captured.view);

    const validated = await deps.authority.checkBody(tx, captured.scope, captured.body);
    if (validated.body.id !== captured.body.id || validated.body.digest !== captured.body.digest) {
      throw new LibraryError('conflict');
    }
    if (!missionScopeEqual(validated.scope, captured.scope)) {
      throw new LibraryError('conflict');
    }
    if (!viewsMatch(validated.view, captured.view)) {
      throw new LibraryError('conflict');
    }
    if (validated.stageId !== captured.stageId) {
      throw new LibraryError('conflict');
    }
    if (validated.fence !== captured.fence) {
      throw new LibraryError('conflict');
    }
    const validatedSelected = sortArtifactRefsById(validated.selected);
    if (!sortedArtifactRefsEqual(validatedSelected, captured.selected)) {
      throw new LibraryError('conflict');
    }
    if (!evidenceRefsEqual(validated.evidence, captured.evidence)) {
      throw new LibraryError('conflict');
    }

    // Lock rank (SCHEMA 5.1): release/grant rows before stage, receipt and budget rows.
    await validateCurrentGrants(tx, {
      view: captured.view,
      grants: binding.grants,
      mode: 'write',
    });

    // Reconstruct exact selected artifact evidence from the selected candidate versions in this
    // transaction, reload consultation records, reselect sources and compare the snapshot digest
    // BEFORE any seal write.
    const sealEvidenceLists: (readonly EvidenceRef[])[] = [validated.evidence];
    for (const ref of sortArtifactRefsById(validated.selected)) {
      const versionRow = await loadActiveArtifactVersion(
        tx,
        ref.stageId,
        ref,
        'candidate',
      );
      const meta = parseMemberMetadata(versionRow.metadata);
      assertEvidenceListShape(meta.provenance);
      for (const entry of meta.provenance) {
        if (isConsultationEvidence(entry)) {
          assertEvidenceTargetPolicy(entry.relation, {
            role: meta.role,
            authority: meta.authority,
          });
        }
      }
      sealEvidenceLists.push(meta.provenance);
    }
    await recheckEvidenceSnapshot(
      deps,
      tx,
      captured.scope,
      captured.view,
      binding.grants,
      sealEvidenceLists,
      captured.evidenceSnapshotDigest,
    );

    const [stageRow] = await libraryQuery(tx)
      .select()
      .from(libraryStage)
      .where(eq(libraryStage.missionId, captured.scope.missionId))
      .for('update');
    if (stageRow === undefined) {
      throw new LibraryError('not-found');
    }
    if ((stageRow.id as UUID) !== captured.stageId) {
      throw new LibraryError('not-eligible');
    }

    const [existingSeal] = await libraryQuery(tx)
      .select()
      .from(librarySeal)
      .where(eq(librarySeal.stageId, stageRow.id));

    if (stageRow.state === 'sealed') {
      if (existingSeal === undefined) {
        throw new LibraryError('corrupt');
      }
      if (
        String(existingSeal.id) === captured.reservedSealId &&
        existingSeal.digest === captured.sealCommitment.digest
      ) {
        return parseStageSealRef({
          id: String(existingSeal.id),
          digest: existingSeal.digest as Sha256,
        });
      }
      throw new LibraryError('conflict');
    }

    if (stageRow.state !== 'open') {
      throw new LibraryError('not-eligible');
    }
    if (stageRow.fence !== captured.fence) {
      throw new LibraryError('conflict');
    }
    if (stageRow.pendingInvocationId !== null) {
      throw new LibraryError('busy');
    }

    const stageGrants = grantTuplesFromStageRow(stageRow);
    if (!grantsEqual(stageGrants, captured.capturedGrantTuples)) {
      throw new LibraryError('conflict');
    }
    if (!grantsEqual(stageGrants, binding.grants)) {
      throw new LibraryError('not-eligible');
    }
    await assertNamespaceBinding(
      tx,
      parseUuid(String(stageRow.storyScopeId)),
      binding.reservation.namespace.namespaceDigest,
    );

    const activePointers = await libraryQuery(tx)
      .select()
      .from(libraryActiveArtifact)
      .where(eq(libraryActiveArtifact.stageId, stageRow.id));

    let activeCandidateCount = 0;
    for (const pointer of activePointers) {
      const [versionRow] = await libraryQuery(tx)
        .select({ kind: libraryArtifactVersion.kind })
        .from(libraryArtifactVersion)
        .where(
          and(
            eq(libraryArtifactVersion.stageId, stageRow.id),
            eq(libraryArtifactVersion.artifactId, pointer.artifactId),
            eq(libraryArtifactVersion.versionId, pointer.versionId),
          ),
        );
      if (versionRow === undefined) {
        throw new LibraryError('corrupt');
      }
      if (versionRow.kind === 'candidate') {
        activeCandidateCount += 1;
      }
    }

    if (captured.selected.length === 0) {
      if (activeCandidateCount > 0) {
        throw new LibraryError('not-eligible');
      }
    }

    const seenTargets = new Set<string>();
    const commitmentInputs: SelectedArtifactCommitmentInput[] = [];
    for (const ref of captured.selected) {
      const versionRow = await loadActiveArtifactVersion(
        tx,
        stageRow.id as UUID,
        ref,
        'candidate',
      );
      if (versionRow.targetPath === null) {
        throw new LibraryError('corrupt');
      }
      if (seenTargets.has(versionRow.targetPath)) {
        throw new LibraryError('conflict');
      }
      seenTargets.add(versionRow.targetPath);

      await loadScopeNamespaceForStage(tx, versionRow.scopeId as UUID, deps.namespaces);
      const revision = parseRevisionRef({
        documentId: String(versionRow.documentId),
        revisionId: String(versionRow.revisionId),
        generation: generationFromSql(versionRow.generation),
      });
      const summary = artifactSummaryFromVersionRow(ref, versionRow);
      if (summary.kind !== 'candidate') {
        throw new LibraryError('not-eligible');
      }
      const metadata = parseMemberMetadata(versionRow.metadata);
      commitmentInputs.push({
        artifact: ref,
        targetPath: summary.targetPath,
        baseVersionId: summary.baseVersionId,
        scopeId: parseUuid(String(versionRow.scopeId)),
        revision,
        metadata,
      });
    }

    if (activeCandidateCount !== captured.selected.length) {
      throw new LibraryError('not-eligible');
    }

    const sortedInputs = [...commitmentInputs].sort((left, right) =>
      left.artifact.artifactId.localeCompare(right.artifact.artifactId),
    );

    const sealCommitment = commitmentSeal({
      sealId: captured.reservedSealId,
      scope: captured.scope,
      view: captured.view,
      stageId: captured.stageId,
      fence: captured.fence,
      body: captured.body,
      capturedGrantTuples: captured.capturedGrantTuples,
      selected: sortedInputs,
      evidence: captured.evidence,
    });
    if (sealCommitment.digest !== captured.sealCommitment.digest) {
      throw new LibraryError('conflict');
    }

    if (existingSeal !== undefined) {
      throw new LibraryError('corrupt');
    }

    const sealValues = {
      stageId: stageRow.id,
      id: captured.reservedSealId,
      digest: sealCommitment.digest,
      fence: captured.fence,
      bodyRefId: captured.body.id,
      bodyDigest: captured.body.digest,
      selectedArtifactVersions: captured.selected,
      capturedGrantTuples: captured.capturedGrantTuples,
      evidence: captured.evidence,
    };
    assertRowFits('library_seal', sealValues);
    await libraryQuery(tx).insert(librarySeal).values(sealValues);

    assertProspectiveRowFits('library_stage', stageRow, { state: 'sealed' });
    await libraryQuery(tx)
      .update(libraryStage)
      .set({ state: 'sealed' })
      .where(eq(libraryStage.id, stageRow.id));

    return parseStageSealRef({
      id: captured.reservedSealId,
      digest: sealCommitment.digest,
    });
  });
}

export async function commitSeal(
  deps: WorkbenchDependencies,
  bound: WorkbenchBoundMission,
  snapshot: SealBodyVerifiedSnapshot,
  remainingMs: number,
): Promise<StageSealRef> {
  const capturedScope = captureLibraryValue(bound.scope, MUTATION_REQUEST_BYTE_CAP);
  const capturedView = captureLibraryValue(bound.view, MUTATION_REQUEST_BYTE_CAP);
  const capturedSnapshot = captureLibraryValue(snapshot, MUTATION_REQUEST_BYTE_CAP);
  const boundScope = parseMissionScope(capturedScope);
  const boundView = parseKnowledgeView(capturedView);
  const parsed = capturedSnapshot as SealBodyVerifiedSnapshot;

  const captured: CapturedSealCommitInput = {
    scope: parseMissionScope(captureLibraryValue(parsed.scope, MUTATION_REQUEST_BYTE_CAP)),
    view: parseKnowledgeView(captureLibraryValue(parsed.view, MUTATION_REQUEST_BYTE_CAP)),
    body: parseBodyRef(captureLibraryValue(parsed.body, MUTATION_REQUEST_BYTE_CAP)),
    stageId: parseUuid(parsed.stageId),
    fence: parsed.fence,
    selected: sortArtifactRefsById(
      parsed.selected.map((entry) =>
        parseArtifactRef(captureLibraryValue(entry, MUTATION_REQUEST_BYTE_CAP)),
      ),
    ),
    evidence: parsed.evidence.map((entry) =>
      parseEvidenceRef(captureLibraryValue(entry, MUTATION_REQUEST_BYTE_CAP)),
    ),
    capturedGrantTuples: parsed.capturedGrantTuples,
    reservedSealId: parseUuid(parsed.reservedSealId),
    sealCommitment: parsed.sealCommitment,
    evidenceSnapshotDigest: parseSha256(parsed.evidenceSnapshotDigest),
  };

  if (!missionScopeEqual(captured.scope, boundScope)) {
    throw new LibraryError('conflict');
  }
  if (!viewsMatch(captured.view, boundView)) {
    throw new LibraryError('conflict');
  }

  try {
    return await runCommitSealTransaction(deps, captured, remainingMs);
  } catch (error) {
    propagateTransactionError(error);
  }
}

export function makeWorkbench(deps: WorkbenchDependencies) {
  const bind = <Args extends unknown[], R>(
    fn: (workbenchDeps: WorkbenchDependencies, ...args: Args) => R,
  ) => {
    return (...args: Args) => fn(deps, ...args);
  };
  return {
    mutation: {
      reserveMutation: bind(reserveMutation),
      dispatchMutation: bind(dispatchMutation),
      settleMutation: bind(settleMutation),
      discardArtifact: bind(discardArtifact),
    },
    recovery: bind(recoverMutation),
    abandon: bind(abandonMutation),
    verifySealBody: bind(verifySealBody),
    commitSeal: bind(commitSeal),
  };
}
