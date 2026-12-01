import { createHash, randomUUID } from 'node:crypto';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import { DatabaseTransactionError, type Database, type Transaction } from '@offscreen/db';
import {
  DocumentVersioningError,
  type DocumentVersioning,
} from '@offscreen/document-versioning';
import type {
  AdoptionRef,
  ArtifactRef,
  BodyRef,
  ConsultationRecord,
  EvidenceRef,
  GrantTuple,
  KnowledgeView,
  MemberMetadata,
  MissionScope,
  OpeningPreparationRef,
  PreparedRef,
  ResultRef,
  RevisionRef,
  Purpose,
  Role,
  RootRef,
  ScopedRevision,
  Sha256,
  SourceHandle,
  StageSealRef,
  UUID,
} from '../contracts/index.js';
import {
  parseAdoptionRef,
  parseAttachmentSetRef,
  parseBodyRef,
  parseMemberMetadata,
  parseMemberPath,
  parseOpeningPreparationRef,
  parsePreparedRef,
  parseRevisionRef,
  parseTitle,
  parseSha256,
  parseUuid,
} from '../contracts/identity.js';
import { parseArtifactRef } from '../contracts/knowledge.js';
import {
  CHARGE_BYTES,
  CHARGE_UNITS,
  assertOpeningReferenceOriginalAggregateUtf8Bound,
  assertPassagePreparationCanonicalUtf8Bound,
  buildOpeningOperationCharge,
  createBudgetPartition,
  reserveContinuationOperationCharge,
  reserveOpeningChargeGroup,
  storedChargeFromInput,
  verifyOpeningAdmissionOperationCharge,
  type BudgetPartition,
  type StoredCharge,
} from '../internal/capacity.js';
import {
  assertSealConsultationSourceRole,
  isConsultationEvidence,
  projectDocumentContent,
  assertEvidenceListShape,
  assertEvidenceSourcePolicy,
  buildEvidenceSnapshot,
  type EvidenceSnapshotEntry,
  verifyConsultationEvidenceBytes,
  verifyConsultationEvidenceBytesAgainstRecord,
} from '../internal/evidence.js';
import {
  assertRetainedPassageEvidenceDigest,
  decidePassageEvidenceDigestBeforePermit,
  parsePassageSparseDelta,
  type PassageReservedSparseDelta,
} from '../internal/passage-evidence.js';
import {
  acknowledgePermitIssue,
  authorizeOriginPermit,
  issuePermit,
  markEffectReturned,
  assertCurrentAttempt,
  type ExpectedAttempt,
  quarantineEffectSlot,
  recoverIssuePermit,
  retireHolderForRecovery,
  settleEffectVerified,
  type EffectAttempt,
  type EffectSlot,
  type RecoveryKey,
  createReservedEffectSlot,
} from '../internal/effects.js';
import {
  type NamespaceDescriptorTuple,
  type NamespaceResolver,
} from '../internal/namespace.js';
import { lockSelectedReleasesForOpening, validateCurrentGrants } from '../internal/grants.js';
import { assertProspectiveRowFits, assertRowFits } from '../internal/row-accounting.js';
import {
  MAX_INT,
  PLACEHOLDER_SHA,
  PLACEHOLDER_UUID,
  assertBoundedExecutorId,
  assertBudgetChargeRow,
  assertBudgetSingletonUpdate,
  assertOpeningPreparationUpdate,
  assertPreparationUpdate,
  maxPreparationRow,
  precheckMaxShape,
  precheckOpeningPreparationRow,
} from '../internal/row-shapes.js';
import { selectEvidenceMember } from '../internal/selection.js';
import { libraryPolicy, useCallerTransaction } from '../internal/transaction.js';
import {
  libraryAttachment,
  libraryAttachmentGrant,
  libraryBudgetCharge,
  libraryCollection,
  libraryFixtureBudget,
  libraryMemberSlot,
  libraryMemberVersion,
  libraryOpeningPreparation,
  libraryAttachmentSet,
  libraryActiveArtifact,
  libraryAdoption,
  libraryArtifactVersion,
  libraryPreparation,
  libraryRelease,
  libraryRoot,
  libraryScope,
  librarySeal,
  libraryStage,
} from '../persistence/schema.js';
import type {
  AuthorityPort,
  EligibleBinding,
  ExecutorContext,
  GenesisEntry,
  HistoricalAdoptionBinding,
  NamespaceConfig,
  NamespaceRef,
  OpeningAttachment,
  OpeningBinding,
  OperationReservation,
  ValidatedBodyBinding,
  ValidatedResultBinding,
} from './access.js';
import { LibraryError } from './capture.js';
import {
  commitmentAdoption,
  commitmentAttachments,
  commitmentNamespace,
  commitmentOpening,
  commitmentPreparation,
  commitmentRoot,
  originalContinuation,
  originalOpening,
  passageRequest,
  type Commitment,
  type GenesisEntryInput,
  type OpeningAttachmentInput,
  type RootMemberDeltaInput,
  type SelectedArtifactCommitmentInput,
} from './identity-codec.js';
import { makeWorkbench } from './workbench.js';

type LibraryPersistenceSchema = {
  libraryActiveArtifact: typeof libraryActiveArtifact;
  libraryArtifactVersion: typeof libraryArtifactVersion;
  libraryAttachment: typeof libraryAttachment;
  libraryAttachmentGrant: typeof libraryAttachmentGrant;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryBudgetCharge: typeof libraryBudgetCharge;
  libraryCollection: typeof libraryCollection;
  libraryFixtureBudget: typeof libraryFixtureBudget;
  libraryMemberSlot: typeof libraryMemberSlot;
  libraryMemberVersion: typeof libraryMemberVersion;
  libraryOpeningPreparation: typeof libraryOpeningPreparation;
  libraryAdoption: typeof libraryAdoption;
  libraryPreparation: typeof libraryPreparation;
  libraryRelease: typeof libraryRelease;
  libraryRoot: typeof libraryRoot;
  libraryScope: typeof libraryScope;
  librarySeal: typeof librarySeal;
  libraryStage: typeof libraryStage;
};

type LibraryQueryTx = NodePgTransaction<
  LibraryPersistenceSchema,
  ExtractTablesWithRelations<LibraryPersistenceSchema>
>;

function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type OpeningPublicationDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  resolver: NamespaceResolver;
  executor: ExecutorContext;
}>;

type ReserveOpeningResult = Readonly<{
  preparationId: UUID;
  requestDigest: Sha256;
  requestCanonical: string;
  status: 'reserved';
}>;

function digestUtf8Canonical(canonical: string): Sha256 {
  return createHash('sha256').update(canonical).digest('hex') as Sha256;
}

function sortAttachmentsById(
  attachments: readonly OpeningAttachment[],
): OpeningAttachment[] {
  return [...attachments].sort((left, right) => {
    const a = left.attachmentId;
    const b = right.attachmentId;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function grantsFromAttachments(
  attachments: readonly OpeningAttachment[],
): GrantTuple[] {
  return sortAttachmentsById(attachments).map((attachment) => [
    attachment.attachmentId,
    attachment.releaseId,
    attachment.releaseEpoch,
    attachment.grantId,
    attachment.grantEpoch,
  ]);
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

function verifyOpeningCommitment(binding: OpeningBinding): Commitment {
  if (binding.reservation.base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  const commitment = originalOpening({
    intentId: binding.intentId,
    ownerId: binding.ownerId,
    clientKey: binding.clientKey,
    budgetId: binding.reservation.budgetId,
    scope: binding.reservation.scope,
    sceneId: binding.reservation.sceneId,
    libraryId: binding.reservation.libraryId,
    namespace: {
      scopeId: binding.reservation.namespace.storageScopeId,
      namespaceDigest: binding.reservation.namespace.namespaceDigest,
    },
    genesisRootId: binding.reservation.base.genesisRootId,
    attachmentSetId: binding.reservation.base.attachmentSetId,
    storyAttachmentId: binding.reservation.base.storyAttachmentId,
    entries: binding.entries as readonly GenesisEntryInput[],
    attachments: binding.attachments as readonly OpeningAttachmentInput[],
  });
  if (
    binding.requestCanonical !== commitment.canonical ||
    binding.requestDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  assertOpeningReferenceOriginalAggregateUtf8Bound(commitment.canonical);
  return commitment;
}

function assertPositiveIssuers(
  binding: OpeningBinding,
  grantSelection: readonly GrantTuple[],
): void {
  if (binding.reservation.base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  if (!grantsEqual(binding.reservation.base.grants, grantSelection)) {
    throw new LibraryError('not-eligible');
  }
  for (const attachment of binding.attachments) {
    const issuer = attachment.issuer;
    if (
      issuer.epoch < 1 ||
      issuer.ownerId !== binding.ownerId ||
      issuer.libraryId !== attachment.root.libraryId ||
      issuer.releaseId !== attachment.releaseId ||
      attachment.releaseEpoch < 1 ||
      attachment.grantEpoch !== 1
    ) {
      throw new LibraryError('not-eligible');
    }
  }
}

function assertGenesisEntryShape(entries: readonly GenesisEntry[]): void {
  const slotIds = new Set<string>();
  const versionIds = new Set<string>();
  const documentIds = new Set<string>();
  const paths = new Set<string>();
  for (const entry of entries) {
    if (
      slotIds.has(entry.slotId) ||
      versionIds.has(entry.versionId) ||
      documentIds.has(entry.documentId) ||
      paths.has(entry.path)
    ) {
      throw new LibraryError('invalid-input');
    }
    slotIds.add(entry.slotId);
    versionIds.add(entry.versionId);
    documentIds.add(entry.documentId);
    paths.add(entry.path);
  }
  const count = entries.length;
  if (count < 1 || count > 32) {
    throw new LibraryError('invalid-input');
  }
}

function resolveTrustedNamespace(
  binding: OpeningBinding,
  namespaces: readonly NamespaceConfig[],
): NamespaceConfig {
  const scopeId = binding.reservation.namespace.storageScopeId;
  const matches = namespaces.filter((config) => config.scopeId === scopeId);
  if (matches.length !== 1) {
    throw new LibraryError('conflict');
  }
  const config = matches[0]!;
  const descriptor = commitmentNamespace({
    deploymentId: config.deploymentId,
    endpoint: config.endpoint,
    region: config.region,
    bucket: config.bucket,
  });
  if (descriptor.digest !== binding.reservation.namespace.namespaceDigest) {
    throw new LibraryError('conflict');
  }
  return config;
}

function storedChargeFromRow(
  row: typeof libraryBudgetCharge.$inferSelect,
): StoredCharge {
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
  const parsed = JSON.parse(row.bindingCanonical) as unknown[];
  if (
    parsed.length !== 7 ||
    parsed[0] !== 'library.charge.v1' ||
    parsed[1] !== row.budgetId ||
    parsed[2] !== row.chargeKind ||
    parsed[3] !== row.logicalKey ||
    parsed[5] !== row.units ||
    parsed[6] !== row.chargedBytes.toString()
  ) {
    throw new LibraryError('corrupt');
  }
  return stored;
}

function applyStoredCharge(
  partition: BudgetPartition,
  charge: StoredCharge,
): BudgetPartition {
  const key = `${charge.kind}:${charge.logicalKey}`;
  if (partition.charges.has(key)) {
    throw new LibraryError('corrupt');
  }
  const charges = new Map(partition.charges);
  charges.set(key, charge);
  let openingKeyCount = partition.openingKeyCount;
  let referenceKeyCount = partition.referenceKeyCount;
  let operationKeyCount = partition.operationKeyCount;
  if (charge.kind === 'opening') openingKeyCount += 1;
  if (charge.kind === 'reference') referenceKeyCount += 1;
  if (charge.kind === 'operation') operationKeyCount += 1;
  const bytes = BigInt(charge.chargedBytes);
  return {
    budgetId: partition.budgetId,
    charges,
    openingKeyCount,
    referenceKeyCount,
    operationKeyCount,
    totalUnits: partition.totalUnits + charge.units,
    totalChargedBytes: partition.totalChargedBytes + bytes,
  };
}

async function loadBudgetPartition(
  tx: Transaction,
  budgetId: UUID,
  validateRetainedRows = false,
): Promise<BudgetPartition> {
  const rows = await libraryQuery(tx)
    .select()
    .from(libraryBudgetCharge)
    .where(eq(libraryBudgetCharge.budgetId, budgetId));
  let partition = createBudgetPartition(budgetId);
  for (const row of rows) {
    // Complete retained row (every persisted column; a missing column is corrupt).
    if (validateRetainedRows) assertRowFits('library_budget_charge', row);
    partition = applyStoredCharge(partition, storedChargeFromRow(row));
  }
  return partition;
}

function assertOpeningBudgetCountersMatchRow(
  budgetRow: typeof libraryFixtureBudget.$inferSelect,
  partition: BudgetPartition,
): void {
  if (
    budgetRow.openingCount !== partition.openingKeyCount ||
    budgetRow.operationCount !== partition.operationKeyCount ||
    budgetRow.writeUnitsCharged !== partition.totalUnits ||
    budgetRow.logicalBytesCharged !== partition.totalChargedBytes
  ) {
    throw new LibraryError('corrupt');
  }
}

function assertProspectiveOpeningWithinBudgetMax(
  budgetRow: typeof libraryFixtureBudget.$inferSelect,
  partition: BudgetPartition,
  openingCharge: StoredCharge,
  operationCharge: StoredCharge,
): void {
  const openingKey = `${openingCharge.kind}:${openingCharge.logicalKey}`;
  const operationKey = `${operationCharge.kind}:${operationCharge.logicalKey}`;
  let openingDelta = 0;
  let operationDelta = 0;
  let unitsDelta = 0;
  let bytesDelta = 0n;
  if (!partition.charges.has(openingKey)) {
    openingDelta = 1;
    unitsDelta += openingCharge.units;
    bytesDelta += BigInt(openingCharge.chargedBytes);
  }
  if (!partition.charges.has(operationKey)) {
    operationDelta = 1;
    unitsDelta += operationCharge.units;
    bytesDelta += BigInt(operationCharge.chargedBytes);
  }
  if (openingDelta === 0 && operationDelta === 0) {
    return;
  }
  if (partition.openingKeyCount + openingDelta > budgetRow.maxOpeningIntents) {
    throw new LibraryError('limit-exceeded');
  }
  if (partition.operationKeyCount + operationDelta > budgetRow.maxOperationKeys) {
    throw new LibraryError('limit-exceeded');
  }
  if (partition.totalUnits + unitsDelta > budgetRow.maxWriteUnits) {
    throw new LibraryError('limit-exceeded');
  }
  if (partition.totalChargedBytes + bytesDelta > budgetRow.maxLogicalBytes) {
    throw new LibraryError('limit-exceeded');
  }
}

function buildOpeningCharge(
  binding: OpeningBinding,
  intentId: UUID,
  requestDigest: Sha256,
): StoredCharge {
  const namespace = binding.reservation.namespace;
  return storedChargeFromInput({
    budgetId: binding.reservation.budgetId,
    kind: 'opening',
    logicalKey: intentId,
    authorityTuple: [
      intentId,
      binding.ownerId,
      binding.clientKey,
      requestDigest,
      [namespace.storageScopeId, namespace.namespaceDigest],
    ],
    units: CHARGE_UNITS.opening,
    chargedBytes: CHARGE_BYTES.opening.toString(),
  });
}

function buildOpeningPermitState(
  binding: OpeningBinding,
  requestCanonical: string,
): readonly EffectSlot[] {
  const parsed = JSON.parse(requestCanonical) as unknown[];
  const entryTuples = parsed[12];
  if (!Array.isArray(entryTuples)) {
    throw new LibraryError('corrupt');
  }
  const slots: EffectSlot[] = [];
  for (const entry of binding.entries) {
    const tuple = entryTuples.find((candidate) => {
      if (!Array.isArray(candidate) || candidate.length < 3) {
        return false;
      }
      return candidate[2] === entry.documentId;
    });
    if (tuple === undefined) {
      throw new LibraryError('corrupt');
    }
    const originalCanonical = JSON.stringify(tuple);
    slots.push(
      createReservedEffectSlot({
        originalItemId: entry.documentId,
        originalCanonical,
        originalDigest: digestUtf8Canonical(originalCanonical),
      }),
    );
  }
  return slots;
}

function preparationMatchesBinding(
  row: typeof libraryOpeningPreparation.$inferSelect,
  binding: OpeningBinding,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
): boolean {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    return false;
  }
  const storedGrants = row.sourceGrantSelection;
  if (
    !Array.isArray(storedGrants) ||
    !grantsEqual(storedGrants as GrantTuple[], grantSelection)
  ) {
    return false;
  }
  return (
    row.requestCanonical === requestCanonical &&
    row.requestDigest === requestDigest &&
    row.ownerId === binding.ownerId &&
    row.clientKey === binding.clientKey &&
    row.scopeId === binding.reservation.namespace.storageScopeId &&
    row.namespaceDigest === binding.reservation.namespace.namespaceDigest &&
    row.budgetId === binding.reservation.budgetId &&
    row.reservedCampaignId === binding.reservation.scope.campaignId &&
    row.reservedOperationId === binding.reservation.scope.operationId &&
    row.reservedMissionId === binding.reservation.scope.missionId &&
    row.reservedSceneId === binding.reservation.sceneId &&
    row.reservedLibraryId === binding.reservation.libraryId &&
    row.reservedGenesisRootId === base.genesisRootId &&
    row.reservedAttachmentSetId === base.attachmentSetId &&
    row.reservedStoryAttachmentId === base.storyAttachmentId
  );
}

async function checkOpeningReplay(
  tx: Transaction,
  intentId: UUID,
  binding: OpeningBinding,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
): Promise<ReserveOpeningResult | null> {
  const [existing] = await libraryQuery(tx)
    .select()
    .from(libraryOpeningPreparation)
    .where(eq(libraryOpeningPreparation.id, intentId));
  if (existing === undefined) {
    return null;
  }
  if (existing.status !== 'reserved') {
    throw new LibraryError('conflict');
  }
  if (!preparationMatchesBinding(existing, binding, requestCanonical, requestDigest, grantSelection)) {
    throw new LibraryError('conflict');
  }
  return {
    preparationId: existing.id as UUID,
    requestDigest: existing.requestDigest as Sha256,
    requestCanonical: existing.requestCanonical,
    status: 'reserved',
  };
}

async function assertNoOpeningIdentityCollision(
  tx: Transaction,
  binding: OpeningBinding,
  intentId: UUID,
): Promise<void> {
  const campaignId = binding.reservation.scope.campaignId;
  const [campaignConflict] = await libraryQuery(tx)
    .select({ id: libraryOpeningPreparation.id })
    .from(libraryOpeningPreparation)
    .where(
      and(
        eq(libraryOpeningPreparation.reservedCampaignId, campaignId),
        ne(libraryOpeningPreparation.id, intentId),
      ),
    );
  if (campaignConflict !== undefined) {
    throw new LibraryError('conflict');
  }
  const [clientConflict] = await libraryQuery(tx)
    .select({ id: libraryOpeningPreparation.id })
    .from(libraryOpeningPreparation)
    .where(
      and(
        eq(libraryOpeningPreparation.ownerId, binding.ownerId),
        eq(libraryOpeningPreparation.clientKey, binding.clientKey),
        ne(libraryOpeningPreparation.id, intentId),
      ),
    );
  if (clientConflict !== undefined) {
    throw new LibraryError('conflict');
  }
}

async function reserveOpeningBudget(
  tx: Transaction,
  binding: OpeningBinding,
  intentId: UUID,
  requestDigest: Sha256,
): Promise<void> {
  const budgetId = binding.reservation.budgetId;
  const [budgetRow] = await libraryQuery(tx)
    .select()
    .from(libraryFixtureBudget)
    .where(eq(libraryFixtureBudget.id, budgetId))
    .for('update');
  if (budgetRow === undefined) {
    throw new LibraryError('not-found');
  }

  let partition = await loadBudgetPartition(tx, budgetId);
  assertOpeningBudgetCountersMatchRow(budgetRow, partition);

  const openingCharge = buildOpeningCharge(binding, intentId, requestDigest);
  const operationCharge = buildOpeningOperationCharge(
    {
      ...binding.reservation,
      namespace: {
        scopeId: binding.reservation.namespace.storageScopeId,
        namespaceDigest: binding.reservation.namespace.namespaceDigest,
      },
    },
    binding.reservation.scope.operationId,
  );
  assertProspectiveOpeningWithinBudgetMax(
    budgetRow,
    partition,
    openingCharge,
    operationCharge,
  );
  const decision = reserveOpeningChargeGroup(partition, openingCharge, operationCharge);
  if (!decision.incremented) {
    return;
  }

  partition = decision.partition;
  const openingChargeRow = {
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: openingCharge.kind,
    logicalKey: openingCharge.logicalKey,
    bindingCanonical: openingCharge.canonical,
    bindingDigest: openingCharge.digest,
    units: openingCharge.units,
    chargedBytes: BigInt(openingCharge.chargedBytes),
  };
  const operationChargeRow = {
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: operationCharge.kind,
    logicalKey: operationCharge.logicalKey,
    bindingCanonical: operationCharge.canonical,
    bindingDigest: operationCharge.digest,
    units: operationCharge.units,
    chargedBytes: BigInt(operationCharge.chargedBytes),
  };
  const singletonChanges = {
    openingCount: partition.openingKeyCount,
    operationCount: partition.operationKeyCount,
    writeUnitsCharged: partition.totalUnits,
    logicalBytesCharged: partition.totalChargedBytes,
  };
  // LIB-E1-R06 T03: full charge rows and the full prospective singleton fit BEFORE any write.
  assertBudgetChargeRow(openingChargeRow);
  assertBudgetChargeRow(operationChargeRow);
  assertBudgetSingletonUpdate(budgetRow, singletonChanges);
  await libraryQuery(tx).insert(libraryBudgetCharge).values(openingChargeRow);
  await libraryQuery(tx).insert(libraryBudgetCharge).values(operationChargeRow);
  await libraryQuery(tx)
    .update(libraryFixtureBudget)
    .set(singletonChanges)
    .where(eq(libraryFixtureBudget.id, budgetId));
}

async function insertOpeningScopeIfAbsent(
  tx: Transaction,
  intentId: UUID,
  binding: OpeningBinding,
  namespaceDescriptor: string,
  namespaceDigest: Sha256,
  config: NamespaceConfig,
): Promise<void> {
  const scopeId = binding.reservation.namespace.storageScopeId;
  const [existing] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  if (existing === undefined) {
    const scopeRow = {
      id: scopeId,
      kind: 'story',
      reservationIntentId: intentId,
      namespaceDescriptor,
      namespaceDigest,
      deploymentId: config.deploymentId,
      bucket: config.bucket,
    };
    assertRowFits('library_scope', scopeRow);
    await libraryQuery(tx).insert(libraryScope).values(scopeRow);
    return;
  }
  if (
    existing.reservationIntentId !== intentId ||
    existing.namespaceDescriptor !== namespaceDescriptor ||
    existing.namespaceDigest !== namespaceDigest ||
    existing.kind !== 'story' ||
    existing.deploymentId !== config.deploymentId ||
    existing.bucket !== config.bucket
  ) {
    throw new LibraryError('conflict');
  }
}

function buildOpeningPreparationRow(
  binding: OpeningBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
) {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  return {
    id: intentId,
    reservedCampaignId: binding.reservation.scope.campaignId,
    ownerId: binding.ownerId,
    clientKey: binding.clientKey,
    requestDigest,
    requestCanonical,
    reservedOperationId: binding.reservation.scope.operationId,
    reservedMissionId: binding.reservation.scope.missionId,
    reservedSceneId: binding.reservation.sceneId,
    reservedLibraryId: binding.reservation.libraryId,
    reservedGenesisRootId: base.genesisRootId,
    reservedAttachmentSetId: base.attachmentSetId,
    reservedStoryAttachmentId: base.storyAttachmentId,
    scopeId: binding.reservation.namespace.storageScopeId,
    namespaceDigest: binding.reservation.namespace.namespaceDigest,
    budgetId: binding.reservation.budgetId,
    sourceGrantSelection: grantSelection,
    status: 'reserved',
    verifiedPreparationDigest: null,
    attemptCount: 0,
    permitState: buildOpeningPermitState(binding, requestCanonical),
  };
}

/**
 * LIB-E1-R06 T03: before ANY budget charge or origin, the complete maximum retained preparation row
 * (all original per-item input, duplicated encoded values counted, both attempt records per item) and
 * every eventual scope/collection/root/slot/version/attachment-set/attachment/grant row must fit.
 * A separately legal input whose retained duplication exceeds the row cap is refused here.
 */
export function precheckOpeningRetainedRows(
  binding: OpeningBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
  namespaceDescriptor: string,
  config: NamespaceConfig,
): void {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  precheckOpeningPreparationRow(
    buildOpeningPreparationRow(binding, intentId, requestCanonical, requestDigest, grantSelection),
  );
  const libraryId = binding.reservation.libraryId;
  const scopeId = binding.reservation.namespace.storageScopeId;
  precheckMaxShape('library_scope', {
    id: scopeId,
    kind: 'story',
    reservationIntentId: intentId,
    namespaceDescriptor,
    namespaceDigest: binding.reservation.namespace.namespaceDigest,
    deploymentId: config.deploymentId,
    bucket: config.bucket,
  });
  precheckMaxShape('library_collection', {
    id: libraryId,
    scopeId,
    kind: 'story',
    campaignId: binding.reservation.scope.campaignId,
    ownerId: null,
    referencePurpose: null,
  });
  const members: RootMemberDeltaInput[] = binding.entries.map((entry) => ({
    memberId: entry.slotId,
    versionId: entry.versionId,
    path: entry.path,
    scopeId,
    revision: {
      documentId: entry.documentId,
      revisionId: parseSha256(PLACEHOLDER_SHA),
      generation: Number.MAX_SAFE_INTEGER,
    },
    metadata: entry.metadata,
    baseVersionId: null,
  }));
  const rootCommitment = commitmentRoot({
    libraryId,
    rootId: base.genesisRootId,
    ordinal: 0,
    parent: null,
    kind: 'story',
    scopeId,
    resultingMemberCount: binding.entries.length,
    members,
  });
  // Independent 500 KiB canonical root tuple bound (the 512 KiB complete-row bound is separate).
  if (Buffer.byteLength(rootCommitment.canonical, 'utf8') > MAX_ROOT_COMMITMENT_CANONICAL_BYTES) {
    throw new LibraryError('limit-exceeded');
  }
  precheckMaxShape('library_root', {
    libraryId,
    ordinal: 0,
    id: base.genesisRootId,
    digest: PLACEHOLDER_SHA,
    format: 'library.root.v1',
    parentOrdinal: null,
    parentId: null,
    memberCount: binding.entries.length,
    deltaMetadata: JSON.parse(rootCommitment.canonical) as unknown,
  });
  for (const entry of binding.entries) {
    precheckMaxShape('library_member_slot', {
      libraryId,
      id: entry.slotId,
      scopeId,
      documentId: entry.documentId,
      path: entry.path,
      bornOrdinal: 0,
    });
    precheckMaxShape('library_member_version', {
      libraryId,
      slotId: entry.slotId,
      ordinal: 0,
      id: entry.versionId,
      scopeId,
      documentId: entry.documentId,
      revisionId: PLACEHOLDER_SHA,
      generation: BigInt(Number.MAX_SAFE_INTEGER),
      title: entry.metadata.title,
      role: entry.metadata.role,
      authority: entry.metadata.authority,
      visibility: entry.metadata.visibility,
      provenance: entry.metadata.provenance,
    });
  }
  precheckMaxShape('library_attachment_set', {
    id: base.attachmentSetId,
    storyLibraryId: libraryId,
    digest: PLACEHOLDER_SHA,
    format: 'library.attachments.v1',
    storyAttachmentId: base.storyAttachmentId,
  });
  for (const attachment of binding.attachments) {
    precheckMaxShape('library_attachment', {
      setId: base.attachmentSetId,
      id: attachment.attachmentId,
      alias: attachment.alias,
      purpose: attachment.purpose,
      releaseId: attachment.releaseId,
    });
    precheckMaxShape('library_attachment_grant', {
      setId: base.attachmentSetId,
      attachmentId: attachment.attachmentId,
      grantId: attachment.grantId,
      state: 'active',
      epoch: MAX_INT,
    });
  }
}

async function insertOpeningPreparation(
  tx: Transaction,
  binding: OpeningBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
): Promise<void> {
  const row = buildOpeningPreparationRow(binding, intentId, requestCanonical, requestDigest, grantSelection);
  assertRowFits('library_opening_preparation', row);
  await libraryQuery(tx).insert(libraryOpeningPreparation).values(row);
}

export async function reserveOpeningPreparation(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<ReserveOpeningResult> {
  return deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
    const binding = await deps.authority.lockOpening(tx, intentId);
    if (binding.intentId !== intentId) {
      throw new LibraryError('conflict');
    }
    if (binding.reservation.scope.ownerId !== binding.ownerId) {
      throw new LibraryError('not-eligible');
    }

    const commitment = verifyOpeningCommitment(binding);
    const requestCanonical = commitment.canonical;
    const requestDigest = commitment.digest;

    const grantSelection = grantsFromAttachments(binding.attachments);
    assertPositiveIssuers(binding, grantSelection);
    // Lock rank (SCHEMA 5.1): current selected releases FOR SHARE (sorted) after issuer authorization, before preparation/receipt rows.
    await lockSelectedReleasesForOpening(
      tx,
      binding.attachments.map((attachment) => attachment.releaseId),
    );
    assertGenesisEntryShape(binding.entries);

    const namespaceConfig = resolveTrustedNamespace(binding, deps.namespaces);
    const namespaceDescriptor = commitmentNamespace({
      deploymentId: namespaceConfig.deploymentId,
      endpoint: namespaceConfig.endpoint,
      region: namespaceConfig.region,
      bucket: namespaceConfig.bucket,
    }).canonical;
    const namespaceDigest = binding.reservation.namespace.namespaceDigest;

    const replay = await checkOpeningReplay(
      tx,
      intentId,
      binding,
      requestCanonical,
      requestDigest,
      grantSelection,
    );

    if (replay === null) {
      await assertNoOpeningIdentityCollision(tx, binding, intentId);
      // LIB-E1-R06 T03: exact full-row/aggregate bounds BEFORE any charge or origin.
      precheckOpeningRetainedRows(
        binding,
        intentId,
        requestCanonical,
        requestDigest,
        grantSelection,
        namespaceDescriptor,
        namespaceConfig,
      );
    }

    await reserveOpeningBudget(tx, binding, intentId, requestDigest);

    if (replay !== null) {
      return replay;
    }
    await insertOpeningScopeIfAbsent(
      tx,
      intentId,
      binding,
      namespaceDescriptor,
      namespaceDigest,
      namespaceConfig,
    );
    await insertOpeningPreparation(
      tx,
      binding,
      intentId,
      requestCanonical,
      requestDigest,
      grantSelection,
    );

    return {
      preparationId: intentId,
      requestDigest,
      requestCanonical,
      status: 'reserved',
    };
  });
}

const QUARANTINE_DOCUMENT_VERSIONING_CODES = new Set([
  'invalid-input',
  'conflict',
  'parent-mismatch',
  'incompatible-content',
  'identity-conflict',
  'corrupt',
  'too-large',
]);

type LockedOpeningContext = Readonly<{
  row: typeof libraryOpeningPreparation.$inferSelect;
  binding: OpeningBinding;
  requestCanonical: string;
  requestDigest: Sha256;
  grantSelection: readonly GrantTuple[];
}>;

function propagateTransactionError(error: unknown): never {
  if (error instanceof LibraryError) {
    throw error;
  }
  if (error instanceof DatabaseTransactionError && error.category === 'commit-unknown') {
    throw new LibraryError('uncertain');
  }
  throw error;
}

function assertExecutorDeadline(deps: OpeningPublicationDependencies): void {
  if (Date.now() > deps.executor.deadlineEpochMs) {
    throw new LibraryError('not-eligible');
  }
}

function latestAttempt(slot: EffectSlot): EffectAttempt | undefined {
  return slot.attempts.length === 0 ? undefined : slot.attempts[slot.attempts.length - 1];
}

function parseOpeningPermitState(
  raw: unknown,
  binding: OpeningBinding,
): EffectSlot[] {
  if (!Array.isArray(raw)) {
    throw new LibraryError('corrupt');
  }
  if (raw.length !== binding.entries.length) {
    throw new LibraryError('corrupt');
  }
  const slots = raw as EffectSlot[];
  for (let index = 0; index < binding.entries.length; index += 1) {
    if (slots[index]!.originalItemId !== binding.entries[index]!.documentId) {
      throw new LibraryError('corrupt');
    }
  }
  return slots;
}

function extractBodyFromCanonical(originalCanonical: string): string {
  const tuple = JSON.parse(originalCanonical) as unknown;
  if (!Array.isArray(tuple) || tuple.length < 6) {
    throw new LibraryError('corrupt');
  }
  const body = tuple[5];
  if (typeof body !== 'string') {
    throw new LibraryError('corrupt');
  }
  return body;
}

function slotRecoveryKey(slot: EffectSlot): RecoveryKey {
  return {
    originalId: slot.originalItemId,
    expectedRequestDigest: slot.originalDigest,
  };
}

function isEntryVerified(slot: EffectSlot, documentId: UUID): boolean {
  const current = latestAttempt(slot);
  return (
    current !== undefined &&
    current.state === 'verified' &&
    current.confirmedRef !== undefined &&
    current.confirmedRef.documentId === documentId
  );
}

function assertSlotEligibleForExecute(slot: EffectSlot): void {
  if (slot.disposition === 'quarantined') {
    throw new LibraryError('conflict');
  }
  const current = latestAttempt(slot);
  if (current === undefined) {
    return;
  }
  if (current.state === 'issued') {
    throw new LibraryError('uncertain');
  }
  if (current.state === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (current.state === 'returned' || current.state === 'retired-unknown') {
    throw new LibraryError('not-eligible');
  }
}

function assertSlotEligibleForRecover(slot: EffectSlot): void {
  if (slot.disposition === 'quarantined') {
    throw new LibraryError('conflict');
  }
  const current = latestAttempt(slot);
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

function grantSelectionFromRow(
  row: typeof libraryOpeningPreparation.$inferSelect,
): GrantTuple[] {
  const stored = row.sourceGrantSelection;
  if (!Array.isArray(stored)) {
    throw new LibraryError('corrupt');
  }
  return stored as GrantTuple[];
}

async function loadOpeningNamespaceDescriptor(
  tx: Transaction,
  binding: OpeningBinding,
  namespaces: readonly NamespaceConfig[],
): Promise<NamespaceDescriptorTuple> {
  const namespaceConfig = resolveTrustedNamespace(binding, namespaces);
  const commitment = commitmentNamespace({
    deploymentId: namespaceConfig.deploymentId,
    endpoint: namespaceConfig.endpoint,
    region: namespaceConfig.region,
    bucket: namespaceConfig.bucket,
  });
  const scopeId = binding.reservation.namespace.storageScopeId;
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  if (scope === undefined) {
    throw new LibraryError('conflict');
  }
  if (
    scope.namespaceDescriptor !== commitment.canonical ||
    scope.deploymentId !== namespaceConfig.deploymentId ||
    scope.bucket !== namespaceConfig.bucket ||
    scope.namespaceDigest !== binding.reservation.namespace.namespaceDigest ||
    scope.namespaceDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  return JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple;
}

async function lockAndRecheckOpeningPreparation(
  tx: Transaction,
  deps: OpeningPublicationDependencies,
  intentId: UUID,
): Promise<LockedOpeningContext> {
  const binding = await deps.authority.lockOpening(tx, intentId);
  if (binding.intentId !== intentId) {
    throw new LibraryError('conflict');
  }
  const commitment = verifyOpeningCommitment(binding);
  const requestCanonical = commitment.canonical;
  const requestDigest = commitment.digest;
  assertPositiveIssuers(binding, grantsFromAttachments(binding.attachments));
  await lockSelectedReleasesForOpening(
    tx,
    binding.attachments.map((attachment) => attachment.releaseId),
  );

  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryOpeningPreparation)
    .where(eq(libraryOpeningPreparation.id, intentId))
    .for('update');
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }

  const grantSelection = grantSelectionFromRow(row);
  assertPositiveIssuers(binding, grantSelection);
  if (!preparationMatchesBinding(row, binding, requestCanonical, requestDigest, grantSelection)) {
    throw new LibraryError('conflict');
  }

  await loadOpeningNamespaceDescriptor(tx, binding, deps.namespaces);

  return { row, binding, requestCanonical, requestDigest, grantSelection };
}

function maxSlotAttemptCount(slots: readonly EffectSlot[]): number {
  return slots.reduce((max, slot) => Math.max(max, slot.attemptCount), 0);
}

async function persistOpeningPermitState(
  tx: Transaction,
  preparationId: UUID,
  slots: readonly EffectSlot[],
  current: Readonly<Record<string, unknown>>,
): Promise<void> {
  assertOpeningPreparationUpdate(current, {
    permitState: slots,
    attemptCount: maxSlotAttemptCount(slots),
  });
  await libraryQuery(tx)
    .update(libraryOpeningPreparation)
    .set({
      permitState: slots,
      attemptCount: maxSlotAttemptCount(slots),
    })
    .where(eq(libraryOpeningPreparation.id, preparationId));
}

type ConfirmedOpeningPermit = Readonly<{
  binding: OpeningBinding;
  slots: EffectSlot[];
  slotIndex: number;
  permitId: UUID;
  attemptNumber: 1 | 2;
}>;

async function issueConfirmedOpeningPermit(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  remainingMs: number,
  recover: boolean,
): Promise<ConfirmedOpeningPermit> {
  try {
    return await deps.database.transaction(
      libraryPolicy('opening', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
        if (locked.row.status === 'refused') {
          throw new LibraryError('conflict');
        }
        const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
        let slot = slots[slotIndex]!;
        if (recover) {
          assertSlotEligibleForRecover(slot);
        } else {
          assertSlotEligibleForExecute(slot);
        }

        const current = latestAttempt(slot);
        if (current !== undefined && current.state === 'issued') {
          if (recover) {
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
          } else {
            throw new LibraryError('uncertain');
          }
        }

        const attemptId = parseUuid(randomUUID());
        const permitId = parseUuid(randomUUID());
        const issued = recover
          ? recoverIssuePermit(slot, slotRecoveryKey(slot), deps.executor, {
              executorId: deps.executor.executorId,
              attemptId,
              permitId,
            })
          : issuePermit(slot, {
              executorId: deps.executor.executorId,
              attemptId,
              permitId,
            });
        const confirmed = acknowledgePermitIssue(issued, 'confirmed');
        const nextSlots = [...slots];
        nextSlots[slotIndex] = confirmed;
        await persistOpeningPermitState(tx, intentId, nextSlots, locked.row);

        const attempt = latestAttempt(confirmed);
        if (attempt === undefined || attempt.state !== 'issued') {
          throw new LibraryError('corrupt');
        }

        return {
          binding: locked.binding,
          slots: nextSlots,
          slotIndex,
          permitId: attempt.permitId,
          attemptNumber: attempt.attemptNumber,
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function persistReturnedOpeningPermit(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  permitId: UUID,
  attemptNumber: 1 | 2,
  outcomeCode: string,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
      const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
      const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
      const current = assertCurrentAttempt(slots[slotIndex]!, {
        permitId,
        attemptNumber,
        executorId: deps.executor.executorId,
      });
      if (current.state !== 'issued') {
        throw new LibraryError('conflict');
      }
      const nextSlots = [...slots];
      nextSlots[slotIndex] = markEffectReturned(slots[slotIndex]!, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode,
      });
      await persistOpeningPermitState(tx, intentId, nextSlots, locked.row);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function quarantineOpeningSlot(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  expected: ExpectedAttempt,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
      const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
      const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
      const nextSlots = [...slots];
      nextSlots[slotIndex] = quarantineEffectSlot(slots[slotIndex]!, expected);
      assertOpeningPreparationUpdate(locked.row, {
        status: 'quarantined',
        permitState: nextSlots,
        attemptCount: maxSlotAttemptCount(nextSlots),
      });
      await libraryQuery(tx)
        .update(libraryOpeningPreparation)
        .set({
          status: 'quarantined',
          permitState: nextSlots,
          attemptCount: maxSlotAttemptCount(nextSlots),
        })
        .where(eq(libraryOpeningPreparation.id, intentId));
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function settleVerifiedOpeningPermit(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  permitId: UUID,
  attemptNumber: 1 | 2,
  confirmedRef: Readonly<{
    documentId: UUID;
    revisionId: Sha256;
    generation: number;
  }>,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
      const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
      const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
      const entry = locked.binding.entries[slotIndex]!;
      if (confirmedRef.documentId !== entry.documentId) {
        throw new LibraryError('corrupt');
      }
      if (!Number.isSafeInteger(confirmedRef.generation) || confirmedRef.generation < 1) {
        throw new LibraryError('corrupt');
      }
      assertCurrentAttempt(slots[slotIndex]!, {
        permitId,
        attemptNumber,
        executorId: deps.executor.executorId,
      });
      const nextSlots = [...slots];
      let slot = markEffectReturned(slots[slotIndex]!, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode: 'verified',
      });
      slot = settleEffectVerified(slot, {
        permitId,
        executorId: deps.executor.executorId,
        attemptNumber,
        confirmedRef,
      });
      nextSlots[slotIndex] = slot;
      await persistOpeningPermitState(tx, intentId, nextSlots, locked.row);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

function buildOpeningMembers(
  binding: OpeningBinding,
  slots: readonly EffectSlot[],
): readonly RootMemberDeltaInput[] {
  const scopeId = binding.reservation.namespace.storageScopeId;
  return binding.entries.map((entry, index) => {
    const slot = slots[index]!;
    const verified = slot.attempts.find((attempt) => attempt.state === 'verified');
    if (verified?.confirmedRef === undefined) {
      throw new LibraryError('corrupt');
    }
    return {
      memberId: entry.slotId,
      versionId: entry.versionId,
      path: entry.path,
      scopeId,
      revision: verified.confirmedRef,
      metadata: entry.metadata,
      baseVersionId: null,
    };
  });
}

function buildAttachmentSetCommitment(binding: OpeningBinding): Commitment {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  return commitmentAttachments({
    setId: base.attachmentSetId,
    storyLibraryId: binding.reservation.libraryId,
    storyAttachmentId: base.storyAttachmentId,
    attachments: sortAttachmentsById(binding.attachments).map((attachment) => ({
      attachmentId: attachment.attachmentId,
      alias: attachment.alias,
      purpose: attachment.purpose,
      releaseId: attachment.releaseId,
      root: attachment.root,
    })),
  });
}

type OpeningVerifiedCommitments = Readonly<{
  members: readonly RootMemberDeltaInput[];
  genesisRoot: RootRef;
  rootCommitment: Commitment;
  attachmentSetCommitment: Commitment;
  openingCommitment: Commitment;
  knowledgeView: KnowledgeView;
}>;

function buildOpeningVerifiedCommitments(
  binding: OpeningBinding,
  slots: readonly EffectSlot[],
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
): OpeningVerifiedCommitments {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  const scopeId = binding.reservation.namespace.storageScopeId;
  const members = buildOpeningMembers(binding, slots);
  const rootCommitment = commitmentRoot({
    libraryId: binding.reservation.libraryId,
    rootId: base.genesisRootId,
    ordinal: 0,
    parent: null,
    kind: 'story',
    scopeId,
    resultingMemberCount: binding.entries.length,
    members,
  });
  const genesisRoot: RootRef = {
    libraryId: binding.reservation.libraryId,
    rootId: base.genesisRootId,
    digest: rootCommitment.digest,
    format: 'library.root.v1',
  };
  const attachmentSetCommitment = buildAttachmentSetCommitment(binding);
  const openingCommitment = commitmentOpening({
    ownerId: binding.ownerId,
    clientKey: binding.clientKey,
    campaignId: binding.reservation.scope.campaignId,
    operationId: binding.reservation.scope.operationId,
    missionId: binding.reservation.scope.missionId,
    sceneId: binding.reservation.sceneId,
    requestDigest,
    namespaceDigest: binding.reservation.namespace.namespaceDigest,
    genesisRoot,
    attachmentSet: parseAttachmentSetRef({
      id: base.attachmentSetId,
      digest: attachmentSetCommitment.digest,
    }),
    capturedGrantTuples: grantSelection,
  });
  const knowledgeView: KnowledgeView = {
    storyRoot: genesisRoot,
    attachments: parseAttachmentSetRef({
      id: base.attachmentSetId,
      digest: attachmentSetCommitment.digest,
    }),
  };
  return {
    members,
    genesisRoot,
    rootCommitment,
    attachmentSetCommitment,
    openingCommitment,
    knowledgeView,
  };
}

async function commitVerifiedOpeningPreparation(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<OpeningPreparationRef> {
  try {
    return await deps.database.transaction(
      libraryPolicy('opening', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
        const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
        for (const slot of slots) {
          if (!isEntryVerified(slot, slot.originalItemId)) {
            throw new LibraryError('not-eligible');
          }
        }

        const { openingCommitment } = buildOpeningVerifiedCommitments(
          locked.binding,
          slots,
          locked.requestDigest,
          locked.grantSelection,
        );

        if (locked.row.status === 'verified' || locked.row.status === 'admitted') {
          if (locked.row.verifiedPreparationDigest !== openingCommitment.digest) {
            throw new LibraryError('corrupt');
          }
          return parseOpeningPreparationRef({
            id: intentId,
            digest: openingCommitment.digest,
          });
        }

        if (locked.row.status !== 'reserved') {
          throw new LibraryError('conflict');
        }

        assertOpeningPreparationUpdate(locked.row, {
          status: 'verified',
          verifiedPreparationDigest: openingCommitment.digest,
        });
        await libraryQuery(tx)
          .update(libraryOpeningPreparation)
          .set({
            status: 'verified',
            verifiedPreparationDigest: openingCommitment.digest,
          })
          .where(eq(libraryOpeningPreparation.id, intentId));

        return parseOpeningPreparationRef({
          id: intentId,
          digest: openingCommitment.digest,
        });
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function tryReturnVerifiedOpeningWithoutOrigin(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<OpeningPreparationRef | null> {
  try {
    return await deps.database.transaction(
      libraryPolicy('opening', remainingMs),
      async (tx) => {
        const [row] = await libraryQuery(tx)
          .select()
          .from(libraryOpeningPreparation)
          .where(eq(libraryOpeningPreparation.id, intentId));
        if (
          row === undefined ||
          (row.status !== 'verified' && row.status !== 'admitted')
        ) {
          return null;
        }
        const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
        const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
        for (const slot of slots) {
          if (!isEntryVerified(slot, slot.originalItemId)) {
            throw new LibraryError('corrupt');
          }
        }
        const { openingCommitment } = buildOpeningVerifiedCommitments(
          locked.binding,
          slots,
          locked.requestDigest,
          locked.grantSelection,
        );
        if (row.verifiedPreparationDigest !== openingCommitment.digest) {
          throw new LibraryError('corrupt');
        }
        return parseOpeningPreparationRef({
          id: intentId,
          digest: openingCommitment.digest,
        });
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function loadPreparationOpeningNamespaceDescriptor(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<
  Readonly<{
    descriptor: NamespaceDescriptorTuple;
    namespaceRef: OpeningBinding['reservation']['namespace'];
  }>
> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const [row] = await libraryQuery(tx)
      .select()
      .from(libraryOpeningPreparation)
      .where(eq(libraryOpeningPreparation.id, intentId));
    if (row === undefined) {
      throw new LibraryError('not-found');
    }
    const namespaceRef = {
      storageScopeId: parseUuid(row.scopeId),
      namespaceDigest: row.namespaceDigest as Sha256,
    };
    const matches = deps.namespaces.filter(
      (config) => config.scopeId === namespaceRef.storageScopeId,
    );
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
    if (commitment.digest !== namespaceRef.namespaceDigest) {
      throw new LibraryError('conflict');
    }
    const [scope] = await libraryQuery(tx)
      .select()
      .from(libraryScope)
      .where(eq(libraryScope.id, row.scopeId));
    if (
      scope === undefined ||
      scope.namespaceDescriptor !== commitment.canonical ||
      scope.deploymentId !== namespaceConfig.deploymentId ||
      scope.bucket !== namespaceConfig.bucket ||
      scope.namespaceDigest !== namespaceRef.namespaceDigest
    ) {
      throw new LibraryError('conflict');
    }
    return {
      descriptor: JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple,
      namespaceRef,
    };
  });
}

async function loadOpeningBindingEntryCount(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<Readonly<{ binding: OpeningBinding; slots: EffectSlot[] }>> {
  try {
    return await deps.database.transaction(
      libraryPolicy('opening', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
        if (locked.row.status === 'refused') {
          throw new LibraryError('conflict');
        }
        return {
          binding: locked.binding,
          slots: parseOpeningPermitState(locked.row.permitState, locked.binding),
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function invokeOpeningDocumentOrigin(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  versioning: DocumentVersioning,
  confirmed: ConfirmedOpeningPermit,
  remainingMs: number,
): Promise<void> {
  const entry = confirmed.binding.entries[slotIndex]!;
  const slot = confirmed.slots[slotIndex]!;
  authorizeOriginPermit(slot, confirmed.permitId, deps.executor.executorId);
  const body = extractBodyFromCanonical(slot.originalCanonical);

  let revisionRef;
  try {
    revisionRef = await versioning.create({
      documentId: entry.documentId,
      content: { kind: 'markdown', body },
    });
  } catch (error) {
    if (error instanceof DocumentVersioningError) {
      const code = error.code;
      if (code === 'unavailable') {
        await persistReturnedOpeningPermit(
          deps,
          intentId,
          slotIndex,
          confirmed.permitId,
          confirmed.attemptNumber,
          code,
          remainingMs,
        );
        throw new LibraryError('uncertain');
      }
      if (QUARANTINE_DOCUMENT_VERSIONING_CODES.has(code)) {
        await quarantineOpeningSlot(deps, intentId, slotIndex, {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        }, remainingMs);
        throw new LibraryError('conflict');
      }
      await quarantineOpeningSlot(deps, intentId, slotIndex, {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        }, remainingMs);
      throw new LibraryError('conflict');
    }
    throw error;
  }

  await settleVerifiedOpeningPermit(
    deps,
    intentId,
    slotIndex,
    confirmed.permitId,
    confirmed.attemptNumber,
    {
      documentId: parseUuid(revisionRef.documentId),
      revisionId: parseSha256(revisionRef.revisionId),
      generation: revisionRef.generation,
    },
    remainingMs,
  );
}

async function runOpeningPreparation(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
  recover: boolean,
): Promise<OpeningPreparationRef> {
  assertExecutorDeadline(deps);

  const verified = await tryReturnVerifiedOpeningWithoutOrigin(deps, intentId, remainingMs);
  if (verified !== null) {
    return verified;
  }

  let versioning: DocumentVersioning | null = null;

  const initial = await loadOpeningBindingEntryCount(deps, intentId, remainingMs);

  for (let index = 0; index < initial.binding.entries.length; index += 1) {
    const current = await loadOpeningBindingEntryCount(deps, intentId, remainingMs);
    const entry = current.binding.entries[index]!;
    const slot = current.slots[index]!;
    if (isEntryVerified(slot, entry.documentId)) {
      continue;
    }

    if (recover) {
      assertSlotEligibleForRecover(slot);
    } else {
      assertSlotEligibleForExecute(slot);
    }

    const confirmed = await issueConfirmedOpeningPermit(
      deps,
      intentId,
      index,
      remainingMs,
      recover,
    );

    if (versioning === null) {
      const { descriptor, namespaceRef } = await loadPreparationOpeningNamespaceDescriptor(
        deps,
        intentId,
        remainingMs,
      );
      const resolver = deps.resolver;
      versioning = resolver.resolveNamespace(namespaceRef, descriptor);
    }

    await invokeOpeningDocumentOrigin(
      deps,
      intentId,
      index,
      versioning,
      confirmed,
      remainingMs,
    );
  }

  return await commitVerifiedOpeningPreparation(deps, intentId, remainingMs);
}

export async function executeOpeningPreparation(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<OpeningPreparationRef> {
  return runOpeningPreparation(deps, intentId, remainingMs, false);
}

export async function recoverOpeningPreparation(
  deps: OpeningPublicationDependencies,
  key: RecoveryKey,
  remainingMs: number,
): Promise<OpeningPreparationRef> {
  const row = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [matched] = await libraryQuery(tx)
        .select({
          id: libraryOpeningPreparation.id,
          requestDigest: libraryOpeningPreparation.requestDigest,
        })
        .from(libraryOpeningPreparation)
        .where(eq(libraryOpeningPreparation.id, key.originalId));
      return matched;
    },
  );
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (key.originalId !== row.id || key.expectedRequestDigest !== row.requestDigest) {
    throw new LibraryError('conflict');
  }
  return runOpeningPreparation(deps, key.originalId, remainingMs, true);
}

function assertVerifyOpeningStatus(
  row: typeof libraryOpeningPreparation.$inferSelect,
): void {
  if (row.status === 'reserved' || row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (row.status !== 'verified' && row.status !== 'admitted') {
    throw new LibraryError('corrupt');
  }
}

async function assertOpeningAttachmentIssuersCurrent(
  _deps: OpeningPublicationDependencies,
  tx: Transaction,
  binding: OpeningBinding,
): Promise<void> {
  // The ATTACH permissions were verified current (exact row, epoch, release, reserved
  // collection) by authority.lockOpening before the sorted release locks. Release control
  // (author permission) is not an opening authority. Here check the exact selected
  // Library release/root/purpose and the captured epoch under those release locks.
  for (const attachment of binding.attachments) {
    const issuer = attachment.issuer;
    if (
      issuer.releaseId !== attachment.releaseId ||
      issuer.libraryId !== attachment.root.libraryId ||
      issuer.ownerId !== binding.ownerId ||
      issuer.purpose !== attachment.purpose
    ) {
      throw new LibraryError('not-eligible');
    }
    const [release] = await libraryQuery(tx)
      .select()
      .from(libraryRelease)
      .where(eq(libraryRelease.id, attachment.releaseId)); // validation only; row already locked FOR SHARE (sorted) by lockSelectedReleasesForOpening
    if (release === undefined) {
      throw new LibraryError('not-eligible');
    }
    if (
      release.libraryId !== attachment.root.libraryId ||
      release.rootId !== attachment.root.rootId ||
      release.eligibility !== 'active'
    ) {
      throw new LibraryError('not-eligible');
    }
    if (release.epoch !== attachment.releaseEpoch) {
      throw new LibraryError('conflict');
    }
    const [collection] = await libraryQuery(tx)
      .select()
      .from(libraryCollection)
      .where(eq(libraryCollection.id, release.libraryId));
    if (collection === undefined || collection.referencePurpose !== attachment.purpose) {
      throw new LibraryError('not-eligible');
    }
  }
}

async function openingKnowledgeViewAlreadyAdmitted(
  tx: Transaction,
  commitments: OpeningVerifiedCommitments,
  binding: OpeningBinding,
): Promise<KnowledgeView | null> {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  const libraryId = binding.reservation.libraryId;
  const scopeId = binding.reservation.namespace.storageScopeId;
  const campaignId = binding.reservation.scope.campaignId;

  const [collection] = await libraryQuery(tx)
    .select()
    .from(libraryCollection)
    .where(eq(libraryCollection.id, libraryId));
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(eq(libraryRoot.id, base.genesisRootId));
  const [attachmentSet] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, base.attachmentSetId));

  if (collection === undefined && root === undefined && attachmentSet === undefined) {
    return null;
  }

  if (
    collection === undefined ||
    root === undefined ||
    attachmentSet === undefined
  ) {
    throw new LibraryError('conflict');
  }

  if (
    collection.scopeId !== scopeId ||
    collection.kind !== 'story' ||
    collection.campaignId !== campaignId ||
    collection.ownerId !== null ||
    collection.referencePurpose !== null ||
    root.libraryId !== libraryId ||
    root.ordinal !== 0 ||
    root.id !== base.genesisRootId ||
    root.digest !== commitments.rootCommitment.digest ||
    root.format !== 'library.root.v1' ||
    root.parentOrdinal !== null ||
    root.parentId !== null ||
    root.memberCount !== binding.entries.length ||
    attachmentSet.id !== base.attachmentSetId ||
    attachmentSet.storyLibraryId !== libraryId ||
    attachmentSet.digest !== commitments.attachmentSetCommitment.digest ||
    attachmentSet.format !== 'library.attachments.v1' ||
    attachmentSet.storyAttachmentId !== base.storyAttachmentId
  ) {
    throw new LibraryError('conflict');
  }

  return commitments.knowledgeView;
}

export async function verifyOpening(
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  intentId: UUID,
  prepared: OpeningPreparationRef,
): Promise<KnowledgeView> {
  const workTx = useCallerTransaction(tx);
  const binding = await deps.authority.lockOpening(workTx, intentId);
  if (binding.intentId !== intentId) {
    throw new LibraryError('conflict');
  }

  const commitment = verifyOpeningCommitment(binding);
  const requestCanonical = commitment.canonical;
  const requestDigest = commitment.digest;
  assertPositiveIssuers(binding, grantsFromAttachments(binding.attachments));
  await lockSelectedReleasesForOpening(
    workTx,
    binding.attachments.map((attachment) => attachment.releaseId),
  );

  const [row] = await libraryQuery(workTx)
    .select()
    .from(libraryOpeningPreparation)
    .where(eq(libraryOpeningPreparation.id, intentId))
    .for('update');
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  assertVerifyOpeningStatus(row);

  const grantSelection = grantSelectionFromRow(row);
  assertPositiveIssuers(binding, grantSelection);
  if (!preparationMatchesBinding(row, binding, requestCanonical, requestDigest, grantSelection)) {
    throw new LibraryError('conflict');
  }

  await loadOpeningNamespaceDescriptor(workTx, binding, deps.namespaces);
  await assertOpeningAttachmentIssuersCurrent(deps, workTx, binding);

  const slots = parseOpeningPermitState(row.permitState, binding);
  for (const slot of slots) {
    if (!isEntryVerified(slot, slot.originalItemId)) {
      throw new LibraryError('not-eligible');
    }
  }

  const commitments = buildOpeningVerifiedCommitments(
    binding,
    slots,
    requestDigest,
    grantSelection,
  );

  if (prepared.id !== intentId || prepared.digest !== commitments.openingCommitment.digest) {
    throw new LibraryError('conflict');
  }
  if (row.verifiedPreparationDigest !== commitments.openingCommitment.digest) {
    throw new LibraryError('conflict');
  }

  const replay = await openingKnowledgeViewAlreadyAdmitted(workTx, commitments, binding);
  if (replay !== null) {
    return replay;
  }

  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  const libraryId = binding.reservation.libraryId;
  const scopeId = binding.reservation.namespace.storageScopeId;
  const campaignId = binding.reservation.scope.campaignId;

  const [conflictingCollection] = await libraryQuery(workTx)
    .select({ id: libraryCollection.id })
    .from(libraryCollection)
    .where(eq(libraryCollection.id, libraryId));
  if (conflictingCollection !== undefined) {
    throw new LibraryError('conflict');
  }
  const [conflictingRoot] = await libraryQuery(workTx)
    .select({ id: libraryRoot.id })
    .from(libraryRoot)
    .where(eq(libraryRoot.id, base.genesisRootId));
  if (conflictingRoot !== undefined) {
    throw new LibraryError('conflict');
  }
  const [conflictingSet] = await libraryQuery(workTx)
    .select({ id: libraryAttachmentSet.id })
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, base.attachmentSetId));
  if (conflictingSet !== undefined) {
    throw new LibraryError('conflict');
  }

  {
    const insertRow = {
      id: libraryId,
      scopeId,
      kind: 'story',
      campaignId,
      ownerId: null,
      referencePurpose: null,
    };
    assertRowFits('library_collection', insertRow);
    await libraryQuery(workTx).insert(libraryCollection).values(insertRow);
  }

  const deltaMetadata = JSON.parse(commitments.rootCommitment.canonical) as unknown;

  {
    const insertRow = {
      libraryId,
      ordinal: 0,
      id: base.genesisRootId,
      digest: commitments.rootCommitment.digest,
      format: 'library.root.v1',
      parentOrdinal: null,
      parentId: null,
      memberCount: binding.entries.length,
      deltaMetadata,
    };
    assertRowFits('library_root', insertRow);
    await libraryQuery(workTx).insert(libraryRoot).values(insertRow);
  }

  for (let index = 0; index < binding.entries.length; index += 1) {
    const entry = binding.entries[index]!;
    const member = commitments.members[index]!;
    const slot = slots[index]!;
    const verified = slot.attempts.find((attempt) => attempt.state === 'verified');
    if (verified?.confirmedRef === undefined) {
      throw new LibraryError('corrupt');
    }

    const [pathCollision] = await libraryQuery(workTx)
      .select({ id: libraryMemberSlot.id })
      .from(libraryMemberSlot)
      .where(and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.path, entry.path)));
    if (pathCollision !== undefined) {
      throw new LibraryError('conflict');
    }

    {
      const insertRow = {
        libraryId,
        id: entry.slotId,
        scopeId,
        documentId: entry.documentId,
        path: entry.path,
        bornOrdinal: 0,
      };
      assertRowFits('library_member_slot', insertRow);
      await libraryQuery(workTx).insert(libraryMemberSlot).values(insertRow);
    }

    {
      const insertRow = {
        libraryId,
        slotId: entry.slotId,
        ordinal: 0,
        id: entry.versionId,
        scopeId,
        documentId: entry.documentId,
        revisionId: verified.confirmedRef.revisionId,
        generation: BigInt(verified.confirmedRef.generation),
        title: entry.metadata.title,
        role: entry.metadata.role,
        authority: entry.metadata.authority,
        visibility: entry.metadata.visibility,
        provenance: entry.metadata.provenance,
      };
      assertRowFits('library_member_version', insertRow);
      await libraryQuery(workTx).insert(libraryMemberVersion).values(insertRow);
    }
    if (member.memberId !== entry.slotId) {
      throw new LibraryError('corrupt');
    }
  }

  {
    const insertRow = {
      id: base.attachmentSetId,
      storyLibraryId: libraryId,
      digest: commitments.attachmentSetCommitment.digest,
      format: 'library.attachments.v1',
      storyAttachmentId: base.storyAttachmentId,
    };
    assertRowFits('library_attachment_set', insertRow);
    await libraryQuery(workTx).insert(libraryAttachmentSet).values(insertRow);
  }

  for (const attachment of sortAttachmentsById(binding.attachments)) {
    {
      const insertRow = {
        setId: base.attachmentSetId,
        id: attachment.attachmentId,
        alias: attachment.alias,
        purpose: attachment.purpose,
        releaseId: attachment.releaseId,
      };
      assertRowFits('library_attachment', insertRow);
      await libraryQuery(workTx).insert(libraryAttachment).values(insertRow);
    }
    {
      const insertRow = {
        setId: base.attachmentSetId,
        attachmentId: attachment.attachmentId,
        grantId: attachment.grantId,
        state: 'active',
        epoch: 1,
      };
      assertRowFits('library_attachment_grant', insertRow);
      await libraryQuery(workTx).insert(libraryAttachmentGrant).values(insertRow);
    }
  }

  assertOpeningPreparationUpdate(row, { status: 'admitted' });
  await libraryQuery(workTx)
    .update(libraryOpeningPreparation)
    .set({ status: 'admitted' })
    .where(eq(libraryOpeningPreparation.id, intentId));

  return commitments.knowledgeView;
}

function missionScopeEqual(left: MissionScope, right: MissionScope): boolean {
  return (
    left.ownerId === right.ownerId &&
    left.campaignId === right.campaignId &&
    left.operationId === right.operationId &&
    left.missionId === right.missionId
  );
}

function knowledgeViewEqual(left: KnowledgeView, right: KnowledgeView): boolean {
  return (
    left.storyRoot.libraryId === right.storyRoot.libraryId &&
    left.storyRoot.rootId === right.storyRoot.rootId &&
    left.storyRoot.digest === right.storyRoot.digest &&
    left.storyRoot.format === right.storyRoot.format &&
    left.attachments.id === right.attachments.id &&
    left.attachments.digest === right.attachments.digest
  );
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

function assertStageReplayMatches(
  row: typeof libraryStage.$inferSelect,
  scope: MissionScope,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  storyScopeId: UUID,
): void {
  if (
    row.fence !== 0 ||
    row.state !== 'open' ||
    row.pendingInvocationId !== null ||
    row.missionId !== scope.missionId ||
    row.operationId !== scope.operationId ||
    row.campaignId !== scope.campaignId ||
    row.ownerId !== scope.ownerId ||
    row.storyLibraryId !== view.storyRoot.libraryId ||
    row.storyRootId !== view.storyRoot.rootId ||
    row.attachmentSetId !== view.attachments.id ||
    row.storyScopeId !== storyScopeId
  ) {
    throw new LibraryError('conflict');
  }
  const storedGrants = grantTuplesFromStageRow(row);
  if (!grantsEqual(storedGrants, grants)) {
    throw new LibraryError('conflict');
  }
}

async function loadLockedRootOrdinal(
  tx: Transaction,
  view: KnowledgeView,
): Promise<number> {
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, view.storyRoot.libraryId),
        eq(libraryRoot.id, view.storyRoot.rootId),
      ),
    )
    .for('update');
  if (root === undefined) {
    throw new LibraryError('not-found');
  }
  if (
    root.digest !== view.storyRoot.digest ||
    root.format !== view.storyRoot.format
  ) {
    throw new LibraryError('conflict');
  }
  return root.ordinal;
}

function preparationAdmittedMatchesReservation(
  row: typeof libraryOpeningPreparation.$inferSelect,
  reservation: OperationReservation,
): boolean {
  const base = reservation.base;
  if (base.kind !== 'opening') {
    return false;
  }
  const storedGrants = row.sourceGrantSelection;
  if (
    !Array.isArray(storedGrants) ||
    !grantsEqual(storedGrants as GrantTuple[], base.grants)
  ) {
    return false;
  }
  return (
    row.status === 'admitted' &&
    row.id === reservation.intentId &&
    row.ownerId === reservation.scope.ownerId &&
    row.clientKey === reservation.clientKey &&
    row.scopeId === reservation.namespace.storageScopeId &&
    row.namespaceDigest === reservation.namespace.namespaceDigest &&
    row.budgetId === reservation.budgetId &&
    row.reservedCampaignId === reservation.scope.campaignId &&
    row.reservedOperationId === reservation.scope.operationId &&
    row.reservedMissionId === reservation.scope.missionId &&
    row.reservedSceneId === reservation.sceneId &&
    row.reservedLibraryId === reservation.libraryId &&
    row.reservedGenesisRootId === base.genesisRootId &&
    row.reservedAttachmentSetId === base.attachmentSetId &&
    row.reservedStoryAttachmentId === base.storyAttachmentId
  );
}

async function assertOpeningAdmittedView(
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
  reservation: OperationReservation,
): Promise<void> {
  const base = reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }

  const [collection] = await libraryQuery(tx)
    .select()
    .from(libraryCollection)
    .where(eq(libraryCollection.id, view.storyRoot.libraryId));
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, view.storyRoot.libraryId),
        eq(libraryRoot.id, view.storyRoot.rootId),
      ),
    );
  const [attachmentSet] = await libraryQuery(tx)
    .select()
    .from(libraryAttachmentSet)
    .where(eq(libraryAttachmentSet.id, view.attachments.id));

  if (
    collection === undefined ||
    root === undefined ||
    attachmentSet === undefined
  ) {
    throw new LibraryError('conflict');
  }
  if (
    collection.campaignId !== scope.campaignId ||
    collection.scopeId !== reservation.namespace.storageScopeId ||
    root.libraryId !== view.storyRoot.libraryId ||
    root.id !== view.storyRoot.rootId ||
    root.digest !== view.storyRoot.digest ||
    root.format !== view.storyRoot.format ||
    attachmentSet.id !== view.attachments.id ||
    attachmentSet.digest !== view.attachments.digest ||
    attachmentSet.storyLibraryId !== view.storyRoot.libraryId ||
    attachmentSet.storyAttachmentId !== base.storyAttachmentId
  ) {
    throw new LibraryError('conflict');
  }
}

async function assertOpeningAdmittedPreparation(
  tx: Transaction,
  reservation: OperationReservation,
): Promise<void> {
  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryOpeningPreparation)
    .where(eq(libraryOpeningPreparation.id, reservation.intentId));
  if (row === undefined || !preparationAdmittedMatchesReservation(row, reservation)) {
    throw new LibraryError('conflict');
  }
}

function assertProspectiveContinuationOperationCharge(
  budgetRow: typeof libraryFixtureBudget.$inferSelect,
  partition: BudgetPartition,
  operationCharge: StoredCharge,
): void {
  const operationKey = `${operationCharge.kind}:${operationCharge.logicalKey}`;
  if (partition.charges.has(operationKey)) {
    return;
  }
  if (partition.operationKeyCount + 1 > budgetRow.maxOperationKeys) {
    throw new LibraryError('limit-exceeded');
  }
  const unitsDelta = operationCharge.units;
  const bytesDelta = BigInt(operationCharge.chargedBytes);
  if (partition.totalUnits + unitsDelta > budgetRow.maxWriteUnits) {
    throw new LibraryError('limit-exceeded');
  }
  if (partition.totalChargedBytes + bytesDelta > budgetRow.maxLogicalBytes) {
    throw new LibraryError('limit-exceeded');
  }
}

async function reserveContinuationOperationBudget(
  tx: Transaction,
  budgetId: UUID,
  operationCharge: StoredCharge,
): Promise<void> {
  const [budgetRow] = await libraryQuery(tx)
    .select()
    .from(libraryFixtureBudget)
    .where(eq(libraryFixtureBudget.id, budgetId))
    .for('update');
  if (budgetRow === undefined) {
    throw new LibraryError('not-found');
  }

  let partition = await loadBudgetPartition(tx, budgetId);
  assertOpeningBudgetCountersMatchRow(budgetRow, partition);
  assertProspectiveContinuationOperationCharge(budgetRow, partition, operationCharge);
  const decision = reserveContinuationOperationCharge(partition, operationCharge);
  if (!decision.incremented) {
    return;
  }

  partition = decision.partition;
  const chargeRow = {
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: operationCharge.kind,
    logicalKey: operationCharge.logicalKey,
    bindingCanonical: operationCharge.canonical,
    bindingDigest: operationCharge.digest,
    units: operationCharge.units,
    chargedBytes: BigInt(operationCharge.chargedBytes),
  };
  const singletonChanges = {
    operationCount: partition.operationKeyCount,
    writeUnitsCharged: partition.totalUnits,
    logicalBytesCharged: partition.totalChargedBytes,
  };
  assertBudgetChargeRow(chargeRow);
  assertBudgetSingletonUpdate(budgetRow, singletonChanges);
  await libraryQuery(tx).insert(libraryBudgetCharge).values(chargeRow);
  await libraryQuery(tx)
    .update(libraryFixtureBudget)
    .set(singletonChanges)
    .where(eq(libraryFixtureBudget.id, budgetId));
}

export async function verifyOpeningOperationCharge(
  tx: Transaction,
  reservation: OperationReservation,
  operationId: UUID,
): Promise<void> {
  const budgetId = reservation.budgetId;
  // Plain read inside the existing transaction: no new lock, lock order unchanged.
  const [budgetRow] = await libraryQuery(tx)
    .select()
    .from(libraryFixtureBudget)
    .where(eq(libraryFixtureBudget.id, budgetId));
  if (budgetRow === undefined) {
    throw new LibraryError('not-found');
  }
  assertRowFits('library_fixture_budget', budgetRow);
  const partition = await loadBudgetPartition(tx, budgetId, true);
  const operationCharge = buildOpeningOperationCharge(
    {
      ...reservation,
      namespace: {
        scopeId: reservation.namespace.storageScopeId,
        namespaceDigest: reservation.namespace.namespaceDigest,
      },
    },
    operationId,
  );
  verifyOpeningAdmissionOperationCharge(partition, operationCharge);
}

function assertContinuationReservationDigest(
  reservation: OperationReservation,
): void {
  const base = reservation.base;
  if (base.kind !== 'continuation') {
    throw new LibraryError('invalid-input');
  }
  const continuation = originalContinuation({
    intentId: reservation.intentId,
    clientKey: reservation.clientKey,
    budgetId: reservation.budgetId,
    scope: reservation.scope,
    sceneId: reservation.sceneId,
    libraryId: reservation.libraryId,
    namespace: {
      scopeId: reservation.namespace.storageScopeId,
      namespaceDigest: reservation.namespace.namespaceDigest,
    },
    view: base.view,
    grants: base.grants,
  });
  if (reservation.requestDigest !== continuation.digest) {
    throw new LibraryError('conflict');
  }
}

async function insertAdmissionStage(
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  storyScopeId: UUID,
  storyOrdinal: number,
): Promise<void> {
  const stageValues = {
    id: parseUuid(randomUUID()),
    missionId: scope.missionId,
    operationId: scope.operationId,
    campaignId: scope.campaignId,
    ownerId: scope.ownerId,
    storyLibraryId: view.storyRoot.libraryId,
    storyOrdinal,
    storyRootId: view.storyRoot.rootId,
    attachmentSetId: view.attachments.id,
    storyScopeId,
    capturedGrantTuples: grants,
    fence: 0,
    state: 'open',
    pendingInvocationId: null,
  };
  assertRowFits('library_stage', stageValues);
  await libraryQuery(tx).insert(libraryStage).values(stageValues);
}

export async function reserveCapacity(
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
): Promise<void> {
  const workTx = useCallerTransaction(tx);
  const binding = await deps.authority.lockEligible(workTx, {
    scope,
    expectedView: view,
    action: 'admit-capacity',
  });

  if (binding.phase !== 'admitting') {
    throw new LibraryError('not-eligible');
  }
  if (!missionScopeEqual(binding.reservation.scope, scope)) {
    throw new LibraryError('conflict');
  }
  if (!knowledgeViewEqual(binding.view, view)) {
    throw new LibraryError('conflict');
  }
  if (!grantsEqual(binding.grants, binding.reservation.base.grants)) {
    throw new LibraryError('conflict');
  }

  await validateCurrentGrants(workTx, { view, grants: binding.grants, mode: 'write' });

  const storyScopeId = binding.reservation.namespace.storageScopeId;

  const [existingStage] = await libraryQuery(workTx)
    .select()
    .from(libraryStage)
    .where(eq(libraryStage.operationId, scope.operationId));
  if (existingStage !== undefined) {
    assertStageReplayMatches(
      existingStage,
      scope,
      view,
      binding.grants,
      storyScopeId,
    );
    const [replayRoot] = await libraryQuery(workTx)
      .select({ ordinal: libraryRoot.ordinal })
      .from(libraryRoot)
      .where(
        and(
          eq(libraryRoot.libraryId, view.storyRoot.libraryId),
          eq(libraryRoot.id, view.storyRoot.rootId),
        ),
      );
    if (
      replayRoot === undefined ||
      replayRoot.ordinal !== existingStage.storyOrdinal
    ) {
      throw new LibraryError('conflict');
    }
    return;
  }

  const base = binding.reservation.base;
  if (base.kind === 'opening') {
    await verifyOpeningOperationCharge(workTx, binding.reservation, scope.operationId);
    await assertOpeningAdmittedView(workTx, scope, view, binding.reservation);
    await assertOpeningAdmittedPreparation(workTx, binding.reservation);
  } else {
    assertContinuationReservationDigest(binding.reservation);
    if (!knowledgeViewEqual(base.view, view)) {
      throw new LibraryError('conflict');
    }
    const operationCharge = buildOpeningOperationCharge(
      {
        ...binding.reservation,
        namespace: {
          scopeId: binding.reservation.namespace.storageScopeId,
          namespaceDigest: binding.reservation.namespace.namespaceDigest,
        },
      },
      scope.operationId,
    );
    await reserveContinuationOperationBudget(
      workTx,
      binding.reservation.budgetId,
      operationCharge,
    );
  }

  const storyOrdinal = await loadLockedRootOrdinal(workTx, view);
  await insertAdmissionStage(
    workTx,
    scope,
    view,
    binding.grants,
    storyScopeId,
    storyOrdinal,
  );
}

const MAX_PASSAGE_SELECTED_ARTIFACTS = 8;
const MAX_PASSAGE_DISTINCT_CONSULTATIONS = 32;
const INT31_MAX = 2_147_483_647;

export type PrepareAdoptionInput = Readonly<{
  scope: MissionScope;
  result: ResultRef;
}>;

type PassageCandidateCapture = Readonly<{
  ref: ArtifactRef;
  commitmentInput: SelectedArtifactCommitmentInput;
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: RevisionRef;
  targetSlotId: UUID | null;
  reservedMemberId: UUID;
  reservedVersionId: UUID;
}>;

type PassagePreparationContext = Readonly<{
  prepId: UUID;
  stageId: UUID;
  scope: MissionScope;
  view: KnowledgeView;
  body: BodyRef;
  result: ResultRef;
  seal: StageSealRef;
  sceneId: UUID;
  title: string;
  paragraphs: readonly string[];
  grants: readonly GrantTuple[];
  namespaceDigest: Sha256;
  storyScopeId: UUID;
  reservedRootId: UUID;
  passageSlotId: UUID;
  passageVersionId: UUID;
  requestCanonical: string;
  requestDigest: Sha256;
  selectedInputs: readonly SelectedArtifactCommitmentInput[];
  sparseDelta: PassageReservedSparseDelta;
}>;

type ConsultationSourceRef = Readonly<{
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: RevisionRef;
  role: MemberMetadata['role'];
}>;

function generationFromSql(value: bigint): number {
  if (value < 1n || value > BigInt(INT31_MAX)) {
    throw new LibraryError('corrupt');
  }
  const asNumber = Number(value);
  if (!Number.isSafeInteger(asNumber)) {
    throw new LibraryError('corrupt');
  }
  return asNumber;
}

function sortArtifactRefsById(refs: readonly ArtifactRef[]): ArtifactRef[] {
  return [...refs].sort((left, right) => left.artifactId.localeCompare(right.artifactId));
}

function distinctConsultationIds(evidenceLists: readonly (readonly EvidenceRef[])[]): UUID[] {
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

function passagePathForScene(sceneId: UUID): string {
  return parseMemberPath(`scenes/${sceneId}.json`);
}

function buildPassageD01Content(
  title: string,
  paragraphs: readonly string[],
): Readonly<{ kind: 'json'; schemaId: 'offscreen.narrative-passage.v1'; data: { title: string; paragraphs: string[] } }> {
  return {
    kind: 'json',
    schemaId: 'offscreen.narrative-passage.v1',
    data: { title, paragraphs: [...paragraphs] },
  };
}

function buildPassagePermitSlot(
  prepId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
): EffectSlot {
  return createReservedEffectSlot({
    originalItemId: prepId,
    originalCanonical: requestCanonical,
    originalDigest: requestDigest,
  });
}

function parsePassagePermitState(raw: unknown, prepId: UUID): EffectSlot {
  if (!Array.isArray(raw) || raw.length !== 1) {
    throw new LibraryError('corrupt');
  }
  const slot = raw[0] as EffectSlot;
  if (slot.originalItemId !== prepId || slot.originalDigest.length !== 64) {
    throw new LibraryError('corrupt');
  }
  return slot;
}

function assertPrepareEligible(binding: EligibleBinding, scope: MissionScope, view: KnowledgeView): void {
  if (binding.phase !== 'result-ready') {
    throw new LibraryError('not-eligible');
  }
  if (binding.result === null) {
    throw new LibraryError('not-eligible');
  }
  if (!missionScopeEqual(binding.reservation.scope, scope)) {
    throw new LibraryError('conflict');
  }
  if (!knowledgeViewEqual(binding.view, view)) {
    throw new LibraryError('conflict');
  }
}

async function loadStoryScopeNamespace(
  tx: Transaction,
  storyScopeId: UUID,
  namespaces: readonly NamespaceConfig[],
): Promise<Readonly<{ namespaceRef: NamespaceRef; descriptor: NamespaceDescriptorTuple }>> {
  const matches = namespaces.filter((entry) => entry.scopeId === storyScopeId);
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
    .where(eq(libraryScope.id, storyScopeId));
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
      storageScopeId: storyScopeId,
      namespaceDigest: commitment.digest,
    },
    descriptor: JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple,
  };
}

async function loadActiveCandidateVersion(
  tx: Transaction,
  stageId: UUID,
  ref: ArtifactRef,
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
  if (versionRow === undefined || versionRow.kind !== 'candidate') {
    throw new LibraryError('not-eligible');
  }
  return versionRow;
}

async function verifyOperationChargeOnly(
  tx: Transaction,
  binding: EligibleBinding,
): Promise<void> {
  await verifyOpeningOperationCharge(tx, binding.reservation, binding.reservation.scope.operationId);
}

const parseSparseDelta = parsePassageSparseDelta;

function preparationMatchesPassageRequest(
  row: typeof libraryPreparation.$inferSelect,
  context: PassagePreparationContext,
): boolean {
  return (
    row.id === context.prepId &&
    row.requestCanonical === context.requestCanonical &&
    row.requestDigest === context.requestDigest &&
    row.resultRefId === context.result.id &&
    row.resultDigest === context.result.digest &&
    row.bodyRefId === context.body.id &&
    row.bodyDigest === context.body.digest &&
    row.sealId !== undefined &&
    row.reservedRootId === context.reservedRootId &&
    row.reservedPassageSlotId === context.passageSlotId &&
    row.reservedPassageMemberVersionId === context.passageVersionId &&
    row.scopeId === context.storyScopeId &&
    row.namespaceDigest === context.namespaceDigest
  );
}

function parseStageSealRefFromRow(sealRow: typeof librarySeal.$inferSelect): StageSealRef {
  return { id: String(sealRow.id), digest: sealRow.digest as Sha256 } as StageSealRef;
}

function parseSealSelectedArtifacts(raw: unknown, stageId: UUID): ArtifactRef[] {
  if (!Array.isArray(raw)) {
    throw new LibraryError('corrupt');
  }
  return sortArtifactRefsById(
    raw.map((entry) => {
      const ref = parseArtifactRef(entry);
      if (ref.stageId !== stageId) {
        throw new LibraryError('corrupt');
      }
      return ref;
    }),
  );
}

function buildMemberDeltaFromCapture(
  capture: PassageCandidateCapture,
): RootMemberDeltaInput {
  return {
    memberId: capture.reservedMemberId,
    versionId: capture.reservedVersionId,
    path: capture.commitmentInput.targetPath,
    scopeId: capture.commitmentInput.scopeId,
    revision: capture.commitmentInput.revision,
    metadata: capture.commitmentInput.metadata,
    baseVersionId: capture.commitmentInput.baseVersionId,
  };
}

function buildPassageMemberMetadata(sceneId: UUID, title: string): MemberMetadata {
  return {
    role: 'source-passage',
    authority: 'canon',
    visibility: 'player-known',
    title: parseTitle(title),
    provenance: [{ kind: 'reserved-scene', sceneId }],
  };
}

async function assemblePassageRequestContext(
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  binding: EligibleBinding,
  input: PrepareAdoptionInput,
  forcedPrepId: UUID | null,
): Promise<PassagePreparationContext> {
  const view = binding.view;
  const resultBinding = await deps.authority.checkResult(tx, input.scope, input.result);
  const bodyBinding = await deps.authority.checkBody(tx, input.scope, resultBinding.body);
  if (
    bodyBinding.body.id !== resultBinding.body.id ||
    bodyBinding.body.digest !== resultBinding.body.digest
  ) {
    throw new LibraryError('conflict');
  }
  if (!missionScopeEqual(bodyBinding.scope, input.scope) || !missionScopeEqual(resultBinding.scope, input.scope)) {
    throw new LibraryError('conflict');
  }
  if (!knowledgeViewEqual(bodyBinding.view, view) || !knowledgeViewEqual(resultBinding.view, view)) {
    throw new LibraryError('conflict');
  }
  if (resultBinding.outcome !== 'fixture-success') {
    throw new LibraryError('not-eligible');
  }
  parseTitle(bodyBinding.title);

  const [stageRow] = await libraryQuery(tx)
    .select()
    .from(libraryStage)
    .where(eq(libraryStage.missionId, input.scope.missionId))
    .for('update');
  if (stageRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (stageRow.state !== 'sealed') {
    throw new LibraryError('not-eligible');
  }
  if ((stageRow.id as UUID) !== bodyBinding.stageId) {
    throw new LibraryError('conflict');
  }
  const stageGrants = grantTuplesFromStageRow(stageRow);
  if (!grantsEqual(stageGrants, binding.grants)) {
    throw new LibraryError('conflict');
  }

  const storyScopeId = parseUuid(String(stageRow.storyScopeId));
  const namespaceDigest = binding.reservation.namespace.namespaceDigest;
  if (binding.reservation.namespace.storageScopeId !== storyScopeId) {
    throw new LibraryError('conflict');
  }
  await loadStoryScopeNamespace(tx, storyScopeId, deps.namespaces);

  const [sealRow] = await libraryQuery(tx)
    .select()
    .from(librarySeal)
    .where(eq(librarySeal.stageId, stageRow.id));
  if (sealRow === undefined) {
    throw new LibraryError('corrupt');
  }
  const seal = parseStageSealRefFromRow(sealRow);
  if (seal.id !== resultBinding.seal.id || seal.digest !== resultBinding.seal.digest) {
    throw new LibraryError('conflict');
  }
  if (
    sealRow.bodyRefId !== bodyBinding.body.id ||
    sealRow.bodyDigest !== bodyBinding.body.digest
  ) {
    throw new LibraryError('conflict');
  }

  const selectedRefs = parseSealSelectedArtifacts(sealRow.selectedArtifactVersions, stageRow.id as UUID);
  const sortedBodySelected = sortArtifactRefsById(bodyBinding.selected);
  if (selectedRefs.length !== sortedBodySelected.length) {
    throw new LibraryError('not-eligible');
  }
  for (let index = 0; index < selectedRefs.length; index += 1) {
    const a = selectedRefs[index]!;
    const b = sortedBodySelected[index]!;
    if (
      a.stageId !== b.stageId ||
      a.artifactId !== b.artifactId ||
      a.versionId !== b.versionId
    ) {
      throw new LibraryError('conflict');
    }
  }
  if (selectedRefs.length > MAX_PASSAGE_SELECTED_ARTIFACTS) {
    throw new LibraryError('limit-exceeded');
  }

  const [parentRoot] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, view.storyRoot.libraryId),
        eq(libraryRoot.id, view.storyRoot.rootId),
      ),
    )
    .for('update');
  if (parentRoot === undefined) {
    throw new LibraryError('not-found');
  }
  if (parentRoot.digest !== view.storyRoot.digest || parentRoot.format !== view.storyRoot.format) {
    throw new LibraryError('conflict');
  }

  const [existingPrep] = await libraryQuery(tx)
    .select()
    .from(libraryPreparation)
    .where(eq(libraryPreparation.stageId, stageRow.id));

  const prepId = forcedPrepId ?? parseUuid(randomUUID());
  if (existingPrep !== undefined && forcedPrepId !== null && existingPrep.id !== forcedPrepId) {
    throw new LibraryError('conflict');
  }
  if (existingPrep !== undefined && existingPrep.id !== prepId) {
    throw new LibraryError('conflict');
  }

  const storedSparse =
    existingPrep === undefined ? null : parseSparseDelta(existingPrep.sparseDelta);
  const storedByArtifact =
    storedSparse === null
      ? null
      : new Map(storedSparse.candidates.map((entry) => [entry.artifactId, entry]));

  const sparseCandidates: PassageReservedSparseDelta['candidates'][number][] = [];
  const selectedInputs: SelectedArtifactCommitmentInput[] = [];
  const seenTargets = new Set<string>();

  for (const ref of selectedRefs) {
    const versionRow = await loadActiveCandidateVersion(tx, stageRow.id as UUID, ref);
    if (versionRow.targetPath === null) {
      throw new LibraryError('corrupt');
    }
    const targetPath = parseMemberPath(versionRow.targetPath);
    if (seenTargets.has(targetPath)) {
      throw new LibraryError('conflict');
    }
    seenTargets.add(targetPath);
    const [pointer] = await libraryQuery(tx)
      .select()
      .from(libraryActiveArtifact)
      .where(
        and(
          eq(libraryActiveArtifact.stageId, stageRow.id),
          eq(libraryActiveArtifact.artifactId, ref.artifactId),
        ),
      );
    const targetSlotId =
      pointer?.targetSlotId === null || pointer?.targetSlotId === undefined
        ? null
        : parseUuid(String(pointer.targetSlotId));

    const reserved = storedByArtifact?.get(ref.artifactId);
    const memberId = reserved?.memberId ?? targetSlotId ?? parseUuid(randomUUID());
    const versionId = reserved?.versionId ?? parseUuid(randomUUID());
    sparseCandidates.push({ artifactId: ref.artifactId, memberId, versionId });

    const revision = parseRevisionRef({
      documentId: String(versionRow.documentId),
      revisionId: String(versionRow.revisionId),
      generation: generationFromSql(versionRow.generation),
    });
    const metadata = parseMemberMetadata(versionRow.metadata);
    let baseVersionId: UUID | null = null;
    if (pointer?.targetSlotId !== null && pointer?.targetSlotId !== undefined) {
      const [baseRow] = await libraryQuery(tx)
        .select({ versionId: libraryMemberVersion.id })
        .from(libraryMemberVersion)
        .where(
          and(
            eq(libraryMemberVersion.libraryId, view.storyRoot.libraryId),
            eq(libraryMemberVersion.slotId, pointer.targetSlotId),
            eq(libraryMemberVersion.ordinal, parentRoot.ordinal),
          ),
        );
      if (baseRow === undefined) {
        throw new LibraryError('corrupt');
      }
      baseVersionId = parseUuid(String(baseRow.versionId));
    }

    selectedInputs.push({
      artifact: ref,
      targetPath,
      baseVersionId,
      scopeId: parseUuid(String(versionRow.scopeId)),
      revision,
      metadata,
    });
  }

  const sparseDelta: PassageReservedSparseDelta = {
    candidates: sparseCandidates,
    parentOrdinal: parentRoot.ordinal,
    parentMemberCount: parentRoot.memberCount,
    // Initially null: persisted only once evidence bytes were verified (before permit issuance).
    evidenceSnapshotDigest: existingPrep === undefined ? null : (storedSparse?.evidenceSnapshotDigest ?? null),
  };

  const reservedRootId =
    existingPrep === undefined
      ? parseUuid(randomUUID())
      : (existingPrep.reservedRootId as UUID);
  const passageSlotId =
    existingPrep === undefined
      ? parseUuid(randomUUID())
      : (existingPrep.reservedPassageSlotId as UUID);
  const passageVersionId =
    existingPrep === undefined
      ? parseUuid(randomUUID())
      : (existingPrep.reservedPassageMemberVersionId as UUID);

  const prCommitment = passageRequest({
    prepId,
    scope: input.scope,
    view,
    result: resultBinding.result,
    body: bodyBinding.body,
    seal,
    namespace: {
      scopeId: storyScopeId,
      namespaceDigest,
    },
    sceneId: bodyBinding.sceneId,
    title: bodyBinding.title,
    paragraphs: bodyBinding.paragraphs,
    reservedRootId,
    passageSlotId,
    passageVersionId,
    selected: selectedInputs,
  });
  assertPassagePreparationCanonicalUtf8Bound(prCommitment.canonical);

  if (existingPrep !== undefined) {
    if (existingPrep.status === 'quarantined') {
      throw new LibraryError('conflict');
    }
    const context: PassagePreparationContext = {
      prepId: existingPrep.id as UUID,
      stageId: stageRow.id as UUID,
      scope: input.scope,
      view,
      body: bodyBinding.body,
      result: resultBinding.result,
      seal,
      sceneId: bodyBinding.sceneId,
      title: bodyBinding.title,
      paragraphs: bodyBinding.paragraphs,
      grants: stageGrants,
      namespaceDigest,
      storyScopeId,
      reservedRootId: existingPrep.reservedRootId as UUID,
      passageSlotId: existingPrep.reservedPassageSlotId as UUID,
      passageVersionId: existingPrep.reservedPassageMemberVersionId as UUID,
      requestCanonical: existingPrep.requestCanonical,
      requestDigest: existingPrep.requestDigest as Sha256,
      selectedInputs,
      sparseDelta: parseSparseDelta(existingPrep.sparseDelta),
    };
    if (!preparationMatchesPassageRequest(existingPrep, context)) {
      throw new LibraryError('conflict');
    }
    if (
      existingPrep.requestCanonical !== prCommitment.canonical ||
      existingPrep.requestDigest !== prCommitment.digest
    ) {
      throw new LibraryError('conflict');
    }
    return context;
  }

  await verifyOperationChargeOnly(tx, binding);

  const permitSlot = buildPassagePermitSlot(
    prepId,
    prCommitment.canonical,
    prCommitment.digest,
  );

  const preparationValues = {
    stageId: stageRow.id,
    id: prepId,
    sealId: seal.id,
    scopeId: storyScopeId,
    namespaceDigest,
    requestCanonical: prCommitment.canonical,
    requestDigest: prCommitment.digest,
    resultRefId: resultBinding.result.id,
    resultDigest: resultBinding.result.digest,
    bodyRefId: bodyBinding.body.id,
    bodyDigest: bodyBinding.body.digest,
    reservedRootId,
    reservedPassageSlotId: passageSlotId,
    reservedPassageMemberVersionId: passageVersionId,
    sparseDelta,
    status: 'reserved',
    verifiedReceiptDigest: null,
    attemptCount: 0,
    permitState: [permitSlot],
  };
  // LIB-E1-R06 T02: maximum retained shape (both attempts, verified receipt, evidence digest)
  // must fit BEFORE the reservation row exists, so before any permit issuance or origin.
  assertBoundedExecutorId(deps.executor.executorId);
  precheckMaxShape('library_preparation', maxPreparationRow(preparationValues));
  assertRowFits('library_preparation', preparationValues);
  await libraryQuery(tx).insert(libraryPreparation).values(preparationValues);

  return {
    prepId,
    stageId: stageRow.id as UUID,
    scope: input.scope,
    view,
    body: bodyBinding.body,
    result: resultBinding.result,
    seal,
    sceneId: bodyBinding.sceneId,
    title: bodyBinding.title,
    paragraphs: bodyBinding.paragraphs,
    grants: stageGrants,
    namespaceDigest,
    storyScopeId,
    reservedRootId,
    passageSlotId,
    passageVersionId,
    requestCanonical: prCommitment.canonical,
    requestDigest: prCommitment.digest,
    selectedInputs,
    sparseDelta,
  };
}

async function reservePassagePreparationRow(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  remainingMs: number,
  forcedPrepId: UUID | null,
): Promise<PassagePreparationContext> {
  try {
    return await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const provisional = await deps.authority.checkResult(
        tx,
        input.scope,
        input.result,
      );
      const binding = await deps.authority.lockEligible(tx, {
        scope: input.scope,
        expectedView: provisional.view,
        action: 'prepare',
      });
      assertPrepareEligible(binding, input.scope, binding.view);
      if (
        binding.result === null ||
        binding.result.id !== input.result.id ||
        binding.result.digest !== input.result.digest
      ) {
        throw new LibraryError('not-eligible');
      }
      await validateCurrentGrants(tx, { view: binding.view, grants: binding.grants, mode: 'write' });
      return assemblePassageRequestContext(deps, tx, binding, input, forcedPrepId);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function resolvePassageCandidateCaptures(
  tx: Transaction,
  deps: OpeningPublicationDependencies,
  context: PassagePreparationContext,
): Promise<PassageCandidateCapture[]> {
  const reservationByArtifact = new Map(
    context.sparseDelta.candidates.map((entry) => [entry.artifactId, entry]),
  );
  const captures: PassageCandidateCapture[] = [];
  for (const input of context.selectedInputs) {
    const ref = input.artifact;
    const reservation = reservationByArtifact.get(ref.artifactId);
    if (reservation === undefined) {
      throw new LibraryError('corrupt');
    }
    const versionRow = await loadActiveCandidateVersion(tx, context.stageId, ref);
    const namespace = await loadStoryScopeNamespace(tx, context.storyScopeId, deps.namespaces);
    const d01Ref = input.revision;
    const [pointer] = await libraryQuery(tx)
      .select()
      .from(libraryActiveArtifact)
      .where(
        and(
          eq(libraryActiveArtifact.stageId, context.stageId),
          eq(libraryActiveArtifact.artifactId, ref.artifactId),
        ),
      );
    captures.push({
      ref,
      commitmentInput: input,
      namespaceRef: namespace.namespaceRef,
      descriptor: namespace.descriptor,
      d01Ref,
      targetSlotId:
        pointer?.targetSlotId === null || pointer?.targetSlotId === undefined
          ? null
          : parseUuid(String(pointer.targetSlotId)),
      reservedMemberId: reservation.memberId,
      reservedVersionId: reservation.versionId,
    });
    void versionRow;
  }
  return captures;
}

async function verifyPassageArtifactsOffLock(
  deps: OpeningPublicationDependencies,
  captures: readonly PassageCandidateCapture[],
  namespaceDigest: Sha256,
): Promise<void> {
  const resolver = deps.resolver;
  for (const capture of captures) {
    if (capture.namespaceRef.namespaceDigest !== namespaceDigest) {
      throw new LibraryError('conflict');
    }
    const versioning = resolver.resolveNamespace(capture.namespaceRef, capture.descriptor);
    try {
      const readResult = await versioning.read(capture.d01Ref);
      projectDocumentContent(readResult.record.content);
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

/**
 * Recompute the exact passage evidence snapshot (body evidence and selected candidate
 * provenance) under current authority, SQL-only: reload consultation records, reselect each
 * consulted source and apply the source policy. The same codec as seal/workbench evidence.
 */
async function computePassageEvidenceSnapshotDigest(
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  scope: MissionScope,
  view: KnowledgeView,
  grants: readonly GrantTuple[],
  evidenceLists: readonly (readonly EvidenceRef[])[],
): Promise<Sha256> {
  const ids = distinctConsultationIds(evidenceLists);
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

async function verifyPassageSealEvidenceOffLock(
  deps: OpeningPublicationDependencies,
  scope: MissionScope,
  context: PassagePreparationContext,
  bodyBinding: ValidatedBodyBinding,
  remainingMs: number,
): Promise<Sha256> {
  const evidenceLists: (readonly EvidenceRef[])[] = [
    bodyBinding.evidence,
    ...context.selectedInputs.map((entry) => entry.metadata.provenance),
  ];
  const consultationIds = distinctConsultationIds(evidenceLists);
  if (consultationIds.length > MAX_PASSAGE_DISTINCT_CONSULTATIONS) {
    throw new LibraryError('limit-exceeded');
  }
  if (consultationIds.length === 0) {
    return buildEvidenceSnapshot([]).digest;
  }

  const consultations = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => deps.authority.checkConsultations(tx, scope, consultationIds),
  );
  const recordById = new Map(consultations.map((record) => [record.consultationId, record]));
  const sources = await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const resolved = new Map<UUID, PassageConsultationSource>();
    for (const list of evidenceLists) {
      for (const entry of list) {
        if (!isConsultationEvidence(entry) || resolved.has(entry.consultationId)) {
          continue;
        }
        resolved.set(
          entry.consultationId,
          await resolvePassageConsultationSource(tx, context, entry.handle, deps.namespaces),
        );
      }
    }
    return resolved;
  });
  // Exact digest of the evidence about to be byte-verified (SQL-only, same reselection).
  const evidenceSnapshotDigest = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) =>
      computePassageEvidenceSnapshotDigest(
        deps,
        tx,
        scope,
        context.view,
        context.grants,
        evidenceLists,
      ),
  );

  const resolver = deps.resolver;
  const verifiedReads = new Set<UUID>();
  for (const list of evidenceLists) {
    assertEvidenceListShape(list);
    for (const entry of list) {
      if (!isConsultationEvidence(entry)) {
        continue;
      }
      const record = recordById.get(entry.consultationId);
      if (record === undefined || !missionScopeEqual(record.scope, scope)) {
        throw new LibraryError('not-eligible');
      }
      if (!grantsEqual(record.capturedGrantTuples, context.grants)) {
        throw new LibraryError('not-eligible');
      }
      const source = sources.get(entry.consultationId);
      if (source === undefined) {
        throw new LibraryError('not-eligible');
      }
      assertSealConsultationSourceRole(entry, source);
      if (verifiedReads.has(entry.consultationId)) {
        verifyConsultationEvidenceBytesAgainstRecord(entry, record);
        continue;
      }
      verifiedReads.add(entry.consultationId);
      const versioning = resolver.resolveNamespace(source.namespaceRef, source.descriptor);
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
  return evidenceSnapshotDigest;
}

type PassageConsultationSource = Readonly<{
  namespaceRef: NamespaceRef;
  descriptor: NamespaceDescriptorTuple;
  d01Ref: RevisionRef;
  role: Role;
  authority: MemberMetadata['authority'];
  purpose: Purpose | null;
}>;

async function resolvePassageConsultationSource(
  tx: Transaction,
  context: PassagePreparationContext,
  handle: SourceHandle,
  namespaces: readonly NamespaceConfig[],
): Promise<PassageConsultationSource> {
  const { member, purpose } = await selectEvidenceMember(tx, {
    view: context.view,
    grants: context.grants,
    handle,
    namespaces,
  });
  return {
    namespaceRef: member.namespaceRef,
    descriptor: member.descriptor,
    d01Ref: member.d01Ref,
    role: member.row.role,
    authority: member.row.authority,
    purpose,
  };
}

type LockedPassageContext = Readonly<{
  row: typeof libraryPreparation.$inferSelect;
  context: PassagePreparationContext;
  slot: EffectSlot;
  /** Recompute the digest from current selected sources in this transaction (lazy; SQL-only). */
  currentEvidenceDigest: () => Promise<Sha256>;
  /** Digest retained in the private sparseDelta (null until evidence bytes were verified). */
  retainedEvidenceDigest: Sha256 | null;
}>;

async function lockAndRecheckPassagePreparation(
  tx: Transaction,
  deps: OpeningPublicationDependencies,
  prepId: UUID,
  input: PrepareAdoptionInput,
): Promise<LockedPassageContext> {
  const provisional = await deps.authority.checkResult(tx, input.scope, input.result);
  const binding = await deps.authority.lockEligible(tx, {
    scope: input.scope,
    expectedView: provisional.view,
    action: 'prepare',
  });
  assertPrepareEligible(binding, input.scope, binding.view);
  await validateCurrentGrants(tx, { view: binding.view, grants: binding.grants, mode: 'write' });

  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryPreparation)
    .where(eq(libraryPreparation.id, prepId))
    .for('update');
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }

  const context = await assemblePassageRequestContext(deps, tx, binding, input, prepId);
  if (row.id !== prepId || row.stageId !== context.stageId) {
    throw new LibraryError('conflict');
  }
  if (
    row.requestCanonical !== context.requestCanonical ||
    row.requestDigest !== context.requestDigest
  ) {
    throw new LibraryError('conflict');
  }

  await loadStoryScopeNamespace(tx, context.storyScopeId, deps.namespaces);
  const bodyForGrants = await deps.authority.checkBody(tx, input.scope, context.body);
  const lockedEvidenceLists = [
    bodyForGrants.evidence,
    ...context.selectedInputs.map((entry) => entry.metadata.provenance),
  ];
  const consultationIds = distinctConsultationIds(lockedEvidenceLists);
  if (consultationIds.length > 0) {
    const consultations = await deps.authority.checkConsultations(
      tx,
      input.scope,
      consultationIds,
    );
    for (const record of consultations) {
      if (!missionScopeEqual(record.scope, input.scope)) {
        throw new LibraryError('not-eligible');
      }
      if (!grantsEqual(record.capturedGrantTuples, binding.grants)) {
        throw new LibraryError('not-eligible');
      }
    }
  }
  const currentEvidenceDigest = (): Promise<Sha256> =>
    computePassageEvidenceSnapshotDigest(
      deps,
      tx,
      input.scope,
      binding.view,
      binding.grants,
      lockedEvidenceLists,
    );
  const retainedEvidenceDigest = parseSparseDelta(row.sparseDelta).evidenceSnapshotDigest;
  const slot = parsePassagePermitState(row.permitState, context.prepId);

  return { row, context, slot, currentEvidenceDigest, retainedEvidenceDigest };
}

async function persistPassagePermitState(
  tx: Transaction,
  stageId: UUID,
  slot: EffectSlot,
): Promise<void> {
  const [currentPrep] = await libraryQuery(tx)
    .select()
    .from(libraryPreparation)
    .where(eq(libraryPreparation.stageId, stageId))
    .for('update');
  if (currentPrep === undefined) {
    throw new LibraryError('not-found');
  }
  assertPreparationUpdate(currentPrep, { permitState: [slot], attemptCount: slot.attemptCount });
  await libraryQuery(tx)
    .update(libraryPreparation)
    .set({
      permitState: [slot],
      attemptCount: slot.attemptCount,
    })
    .where(eq(libraryPreparation.stageId, stageId));
}

type ConfirmedPassagePermit = Readonly<{
  context: PassagePreparationContext;
  slot: EffectSlot;
  permitId: UUID;
  attemptNumber: 1 | 2;
}>;

async function issueConfirmedPassagePermit(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  remainingMs: number,
  recover: boolean,
  verifiedEvidenceDigest: Sha256,
): Promise<ConfirmedPassagePermit> {
  try {
    return await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      if (locked.row.status === 'refused') {
        throw new LibraryError('conflict');
      }
      // Persist (or match on recovery) the exact verified evidence digest BEFORE permit issuance.
      const decision = decidePassageEvidenceDigestBeforePermit(
        locked.retainedEvidenceDigest,
        verifiedEvidenceDigest,
        await locked.currentEvidenceDigest(),
      );
      if (decision === 'persist') {
        assertPreparationUpdate(locked.row, {
          sparseDelta: {
            ...parseSparseDelta(locked.row.sparseDelta),
            evidenceSnapshotDigest: verifiedEvidenceDigest,
          },
        });
        await libraryQuery(tx)
          .update(libraryPreparation)
          .set({
            sparseDelta: {
              ...parseSparseDelta(locked.row.sparseDelta),
              evidenceSnapshotDigest: verifiedEvidenceDigest,
            },
          })
          .where(eq(libraryPreparation.id, prepId));
      }
      let slot = locked.slot;
      if (recover) {
        assertSlotEligibleForRecover(slot);
      } else {
        assertSlotEligibleForExecute(slot);
      }

      const current = latestAttempt(slot);
      if (current !== undefined && current.state === 'issued') {
        if (recover) {
          const stopped = deps.executor.stoppedExecutors.find(
            (entry) =>
              entry.executorId === current.executorId && entry.exitReceiptId.length > 0,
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
        } else {
          throw new LibraryError('uncertain');
        }
      }

      const attemptId = parseUuid(randomUUID());
      const permitId = parseUuid(randomUUID());
      const issued = recover
        ? recoverIssuePermit(
            slot,
            { originalId: prepId, expectedRequestDigest: locked.context.requestDigest },
            deps.executor,
            { executorId: deps.executor.executorId, attemptId, permitId },
          )
        : issuePermit(slot, {
            executorId: deps.executor.executorId,
            attemptId,
            permitId,
          });
      const confirmed = acknowledgePermitIssue(issued, 'confirmed');
      await persistPassagePermitState(tx, locked.context.stageId, confirmed);

      const attempt = latestAttempt(confirmed);
      if (attempt === undefined || attempt.state !== 'issued') {
        throw new LibraryError('corrupt');
      }

      return {
        context: locked.context,
        slot: confirmed,
        permitId: attempt.permitId,
        attemptNumber: attempt.attemptNumber,
      };
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function persistReturnedPassagePermit(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  permitId: UUID,
  attemptNumber: 1 | 2,
  outcomeCode: string,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      const slot = parsePassagePermitState(locked.row.permitState, locked.context.prepId);
      const current = assertCurrentAttempt(slot, {
        permitId,
        attemptNumber,
        executorId: deps.executor.executorId,
      });
      if (current.state !== 'issued') {
        throw new LibraryError('conflict');
      }
      const next = markEffectReturned(slot, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode,
      });
      await persistPassagePermitState(tx, locked.context.stageId, next);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function quarantinePassagePreparation(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  expected: ExpectedAttempt,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      const slot = quarantineEffectSlot(
        parsePassagePermitState(locked.row.permitState, locked.context.prepId),
        expected,
      );
      assertPreparationUpdate(locked.row, {
        status: 'quarantined',
        permitState: [slot],
        attemptCount: slot.attemptCount,
      });
      await libraryQuery(tx)
        .update(libraryPreparation)
        .set({
          status: 'quarantined',
          permitState: [slot],
          attemptCount: slot.attemptCount,
        })
        .where(eq(libraryPreparation.id, prepId));
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function settleVerifiedPassagePermit(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  permitId: UUID,
  attemptNumber: 1 | 2,
  confirmedRef: Readonly<{ documentId: UUID; revisionId: Sha256; generation: number }>,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      assertRetainedPassageEvidenceDigest(
        locked.retainedEvidenceDigest,
        await locked.currentEvidenceDigest(),
      );
      if (confirmedRef.documentId !== locked.context.sceneId) {
        throw new LibraryError('corrupt');
      }
      const slot = parsePassagePermitState(locked.row.permitState, locked.context.prepId);
      assertCurrentAttempt(slot, {
        permitId,
        attemptNumber,
        executorId: deps.executor.executorId,
      });
      let next = markEffectReturned(slot, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode: 'verified',
      });
      next = settleEffectVerified(next, {
        permitId,
        executorId: deps.executor.executorId,
        attemptNumber,
        confirmedRef,
      });
      await persistPassagePermitState(tx, locked.context.stageId, next);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

const MAX_STORY_SUCCESSOR_ROOTS = 2048;
const MAX_STORY_MEMBER_SLOTS = 4096;
const MAX_ROOT_COMMITMENT_CANONICAL_BYTES = 500 * 1024;

type CompletePassageRootDelta = Readonly<{
  members: readonly RootMemberDeltaInput[];
  nextOrdinal: number;
  resultingMemberCount: number;
  rootCommitment: Commitment;
}>;

/**
 * The single builder of the complete next-root delta: every descriptive candidate delta plus the
 * mandatory passage delta. Preparation, next-root, adoption verification, the inserted root row
 * and capacity checks must all consume this result and never reassemble a member list.
 */
export function buildCompletePassageRootDelta(
  context: PassagePreparationContext,
  captures: readonly PassageCandidateCapture[],
  passageRevision: RevisionRef,
): CompletePassageRootDelta {
  const newSlots = captures.filter((entry) => entry.commitmentInput.baseVersionId === null).length;
  const resultingMemberCount = context.sparseDelta.parentMemberCount + newSlots + 1;
  const nextOrdinal = context.sparseDelta.parentOrdinal + 1;
  const passageDelta: RootMemberDeltaInput = {
    memberId: context.passageSlotId,
    versionId: context.passageVersionId,
    path: passagePathForScene(context.sceneId),
    scopeId: context.storyScopeId,
    revision: passageRevision,
    metadata: buildPassageMemberMetadata(context.sceneId, context.title),
    baseVersionId: null,
  };
  const members = [
    ...captures.map((capture) => buildMemberDeltaFromCapture(capture)),
    passageDelta,
  ].sort((left, right) =>
    left.memberId < right.memberId ? -1 : left.memberId > right.memberId ? 1 : 0,
  );
  const rootCommitment = commitmentRoot({
    libraryId: context.view.storyRoot.libraryId,
    rootId: context.reservedRootId,
    ordinal: nextOrdinal,
    parent: context.view.storyRoot,
    kind: 'story',
    scopeId: context.storyScopeId,
    resultingMemberCount,
    members,
  });
  return { members, nextOrdinal, resultingMemberCount, rootCommitment };
}

export function assertPassageRootCapacity(delta: CompletePassageRootDelta): void {
  if (delta.nextOrdinal > MAX_STORY_SUCCESSOR_ROOTS) {
    throw new LibraryError('limit-exceeded');
  }
  if (delta.resultingMemberCount > MAX_STORY_MEMBER_SLOTS) {
    throw new LibraryError('limit-exceeded');
  }
  if (
    Buffer.byteLength(delta.rootCommitment.canonical, 'utf8') > MAX_ROOT_COMMITMENT_CANONICAL_BYTES
  ) {
    throw new LibraryError('limit-exceeded');
  }
}

/** Worst-case-shape precheck run before any origin effect (placeholder fixed-size passage revision). */
export function precheckPassageRootCapacity(
  context: PassagePreparationContext,
  captures: readonly PassageCandidateCapture[],
): void {
  assertPassageRootCapacity(
    buildCompletePassageRootDelta(context, captures, {
      documentId: context.sceneId,
      revisionId: parseSha256('f'.repeat(64)),
      generation: Number.MAX_SAFE_INTEGER,
    }),
  );
  const passagePath = passagePathForScene(context.sceneId);
  if (captures.some((capture) => capture.commitmentInput.targetPath === passagePath)) {
    throw new LibraryError('conflict');
  }
  precheckPassageRetainedRows(context, captures);
}

/**
 * LIB-E1-R06 T02: before passage origin, every eventual adopted row (complete root with the
 * placeholder passage revision, descriptive and mandatory passage slot/version rows, adoption
 * row) must fit its full-row cap. Exact captured values; unissued identities are placeholders.
 */
export function precheckPassageRetainedRows(
  context: PassagePreparationContext,
  captures: readonly PassageCandidateCapture[],
): void {
  const delta = buildCompletePassageRootDelta(context, captures, {
    documentId: context.sceneId,
    revisionId: parseSha256('f'.repeat(64)),
    generation: Number.MAX_SAFE_INTEGER,
  });
  const libraryId = context.view.storyRoot.libraryId;
  precheckMaxShape('library_root', {
    libraryId,
    ordinal: delta.nextOrdinal,
    id: context.reservedRootId,
    digest: PLACEHOLDER_SHA,
    format: 'library.root.v1',
    parentOrdinal: context.sparseDelta.parentOrdinal,
    parentId: context.view.storyRoot.rootId,
    memberCount: delta.resultingMemberCount,
    deltaMetadata: JSON.parse(delta.rootCommitment.canonical) as unknown,
  });
  for (const member of delta.members) {
    const metadata = parseMemberMetadata(member.metadata);
    const revision = parseRevisionRef(member.revision);
    precheckMaxShape('library_member_slot', {
      libraryId,
      id: member.memberId,
      scopeId: member.scopeId,
      documentId: revision.documentId,
      path: member.path,
      bornOrdinal: delta.nextOrdinal,
    });
    precheckMaxShape('library_member_version', {
      libraryId,
      slotId: member.memberId,
      ordinal: delta.nextOrdinal,
      id: member.versionId,
      scopeId: member.scopeId,
      documentId: revision.documentId,
      revisionId: revision.revisionId,
      generation: BigInt(revision.generation),
      title: metadata.title,
      role: metadata.role,
      authority: metadata.authority,
      visibility: metadata.visibility,
      provenance: metadata.provenance,
    });
  }
  precheckMaxShape('library_adoption', {
    stageId: context.stageId,
    receiptId: PLACEHOLDER_UUID,
    receiptDigest: PLACEHOLDER_SHA,
    preparationId: context.prepId,
    admittedLibraryId: libraryId,
    admittedOrdinal: delta.nextOrdinal,
    admittedRootId: context.reservedRootId,
    passageLibraryId: libraryId,
    passageSlotId: context.passageSlotId,
    passageMemberVersionId: context.passageVersionId,
  });
}

function buildVerifiedPassagePreparation(
  context: PassagePreparationContext,
  captures: readonly PassageCandidateCapture[],
  passageRevision: RevisionRef,
): Commitment {
  const delta = buildCompletePassageRootDelta(context, captures, passageRevision);
  assertPassageRootCapacity(delta);
  const members = delta.members;
  const nextRootCommitment = delta.rootCommitment;
  return commitmentPreparation({
    prepId: context.prepId,
    scope: context.scope,
    view: context.view,
    seal: context.seal,
    body: context.body,
    result: context.result,
    capturedGrantTuples: context.grants,
    namespaceDigest: context.namespaceDigest,
    nextRoot: {
      libraryId: context.view.storyRoot.libraryId,
      rootId: context.reservedRootId,
      digest: nextRootCommitment.digest,
      format: 'library.root.v1',
    },
    passageRevision: {
      scopeId: context.storyScopeId,
      revision: passageRevision,
    },
    passageMemberVersionId: context.passageVersionId,
    members,
  });
}

async function commitVerifiedPassagePreparation(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  preparationCommitment: Commitment,
  remainingMs: number,
): Promise<PreparedRef> {
  try {
    return await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      // A verified preparation must retain a nonnull digest equal to the current recompute.
      assertRetainedPassageEvidenceDigest(
        locked.retainedEvidenceDigest,
        await locked.currentEvidenceDigest(),
      );
      const slot = parsePassagePermitState(locked.row.permitState, locked.context.prepId);
      const verified = latestAttempt(slot);
      if (verified === undefined || verified.state !== 'verified' || verified.confirmedRef === undefined) {
        throw new LibraryError('not-eligible');
      }

      if (locked.row.status === 'verified') {
        if (locked.row.verifiedReceiptDigest !== preparationCommitment.digest) {
          throw new LibraryError('corrupt');
        }
        return parsePreparedRef({ id: prepId, digest: preparationCommitment.digest });
      }
      if (locked.row.status !== 'reserved') {
        throw new LibraryError('conflict');
      }

      assertPreparationUpdate(locked.row, {
        status: 'verified',
        verifiedReceiptDigest: preparationCommitment.digest,
      });
      await libraryQuery(tx)
        .update(libraryPreparation)
        .set({
          status: 'verified',
          verifiedReceiptDigest: preparationCommitment.digest,
        })
        .where(eq(libraryPreparation.id, prepId));

      return parsePreparedRef({ id: prepId, digest: preparationCommitment.digest });
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function tryReturnVerifiedPassageWithoutOrigin(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  remainingMs: number,
): Promise<PreparedRef | null> {
  try {
    return await deps.database.transaction(libraryPolicy('prepare', remainingMs), async (tx) => {
      const [row] = await libraryQuery(tx)
        .select()
        .from(libraryPreparation)
        .where(eq(libraryPreparation.id, prepId));
      if (row === undefined || row.status !== 'verified') {
        return null;
      }
      const locked = await lockAndRecheckPassagePreparation(tx, deps, prepId, input);
      assertRetainedPassageEvidenceDigest(
        locked.retainedEvidenceDigest,
        await locked.currentEvidenceDigest(),
      );
      if (row.verifiedReceiptDigest === null) {
        throw new LibraryError('corrupt');
      }
      return parsePreparedRef({ id: prepId, digest: row.verifiedReceiptDigest as Sha256 });
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function loadPassageNamespaceForPreparation(
  deps: OpeningPublicationDependencies,
  context: PassagePreparationContext,
  remainingMs: number,
): Promise<Readonly<{ descriptor: NamespaceDescriptorTuple; namespaceRef: NamespaceRef }>> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
  return loadStoryScopeNamespace(tx, context.storyScopeId, deps.namespaces);
  });
}

async function invokePassageDocumentOrigin(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepId: UUID,
  versioning: DocumentVersioning,
  confirmed: ConfirmedPassagePermit,
  remainingMs: number,
): Promise<RevisionRef> {
  const context = confirmed.context;
  authorizeOriginPermit(confirmed.slot, confirmed.permitId, deps.executor.executorId);
  const content = buildPassageD01Content(context.title, context.paragraphs);

  let revisionRef;
  try {
    revisionRef = await versioning.create({
      documentId: context.sceneId,
      content,
    });
  } catch (error) {
    if (error instanceof DocumentVersioningError) {
      const code = error.code;
      if (code === 'unavailable') {
        await persistReturnedPassagePermit(
          deps,
          input,
          prepId,
          confirmed.permitId,
          confirmed.attemptNumber,
          code,
          remainingMs,
        );
        throw new LibraryError('uncertain');
      }
      if (QUARANTINE_DOCUMENT_VERSIONING_CODES.has(code)) {
        await quarantinePassagePreparation(deps, input, prepId, {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        }, remainingMs);
        throw new LibraryError('conflict');
      }
      await quarantinePassagePreparation(deps, input, prepId, {
          permitId: confirmed.permitId,
          attemptNumber: confirmed.attemptNumber,
          executorId: deps.executor.executorId,
        }, remainingMs);
      throw new LibraryError('conflict');
    }
    throw error;
  }

  await settleVerifiedPassagePermit(
    deps,
    input,
    prepId,
    confirmed.permitId,
    confirmed.attemptNumber,
    {
      documentId: parseUuid(revisionRef.documentId),
      revisionId: parseSha256(revisionRef.revisionId),
      generation: revisionRef.generation,
    },
    remainingMs,
  );
  return {
    documentId: revisionRef.documentId,
    revisionId: revisionRef.revisionId,
    generation: revisionRef.generation,
  };
}

function passageSlotVerified(slot: EffectSlot, sceneId: UUID): boolean {
  const current = latestAttempt(slot);
  return (
    current !== undefined &&
    current.state === 'verified' &&
    current.confirmedRef !== undefined &&
    current.confirmedRef.documentId === sceneId
  );
}

async function runPassagePreparation(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  remainingMs: number,
  recover: boolean,
  forcedPrepId: UUID | null,
): Promise<PreparedRef> {
  assertExecutorDeadline(deps);

  const reserved = await reservePassagePreparationRow(deps, input, remainingMs, forcedPrepId);
  const prepId = reserved.prepId;

  const verifiedEarly = await tryReturnVerifiedPassageWithoutOrigin(deps, input, prepId, remainingMs);
  if (verifiedEarly !== null) {
    return verifiedEarly;
  }

  const bodyBinding = await deps.database.transaction(libraryPolicy('read', remainingMs), (tx) =>
    deps.authority.checkBody(tx, input.scope, reserved.body),
  );

  const captures = await deps.database.transaction(libraryPolicy('read', remainingMs), (tx) =>
    resolvePassageCandidateCaptures(tx, deps, reserved),
  );

  await verifyPassageArtifactsOffLock(deps, captures, reserved.namespaceDigest);
  const verifiedEvidenceDigest = await verifyPassageSealEvidenceOffLock(
    deps,
    input.scope,
    reserved,
    bodyBinding,
    remainingMs,
  );

  const currentSlotState = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [row] = await libraryQuery(tx)
        .select()
        .from(libraryPreparation)
        .where(eq(libraryPreparation.id, prepId));
      if (row === undefined) {
        throw new LibraryError('not-found');
      }
      return parsePassagePermitState(row.permitState, reserved.prepId);
    },
  );

  if (!passageSlotVerified(currentSlotState, reserved.sceneId)) {
    if (recover) {
      assertSlotEligibleForRecover(currentSlotState);
    } else {
      assertSlotEligibleForExecute(currentSlotState);
    }

    precheckPassageRootCapacity(reserved, captures);
    await deps.database.transaction(libraryPolicy('read', remainingMs), (tx) =>
      assertAdoptNewMemberPath(
        tx,
        reserved.stageId,
        reserved.view.storyRoot.libraryId,
        passagePathForScene(reserved.sceneId),
      ),
    );
    const confirmed = await issueConfirmedPassagePermit(
      deps,
      input,
      prepId,
      remainingMs,
      recover,
      verifiedEvidenceDigest,
    );

    const { descriptor, namespaceRef } = await loadPassageNamespaceForPreparation(
      deps,
      reserved,
      remainingMs,
    );
    const resolver = deps.resolver;
    let passageRevision: RevisionRef;
    const versioning = resolver.resolveNamespace(namespaceRef, descriptor);
    passageRevision = await invokePassageDocumentOrigin(
      deps,
      input,
      prepId,
      versioning,
      confirmed,
      remainingMs,
    );

    const preparationCommitment = buildVerifiedPassagePreparation(
      reserved,
      captures,
      passageRevision,
    );
    return commitVerifiedPassagePreparation(
      deps,
      input,
      prepId,
      preparationCommitment,
      remainingMs,
    );
  }

  const verified = latestAttempt(currentSlotState)!;
  const passageRevision: RevisionRef = {
    documentId: verified.confirmedRef!.documentId,
    revisionId: verified.confirmedRef!.revisionId,
    generation: verified.confirmedRef!.generation,
  };
  const preparationCommitment = buildVerifiedPassagePreparation(
    reserved,
    captures,
    passageRevision,
  );
  return commitVerifiedPassagePreparation(
    deps,
    input,
    prepId,
    preparationCommitment,
    remainingMs,
  );
}

export async function prepareAdoption(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  remainingMs: number,
): Promise<PreparedRef> {
  return runPassagePreparation(deps, input, remainingMs, false, null);
}

export async function recoverPassage(
  deps: OpeningPublicationDependencies,
  scope: MissionScope,
  key: RecoveryKey,
  remainingMs: number,
): Promise<PreparedRef> {
  const row = await deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const [matched] = await libraryQuery(tx)
      .select({
        id: libraryPreparation.id,
        requestDigest: libraryPreparation.requestDigest,
        resultRefId: libraryPreparation.resultRefId,
        resultDigest: libraryPreparation.resultDigest,
        stageId: libraryPreparation.stageId,
      })
      .from(libraryPreparation)
      .where(eq(libraryPreparation.id, key.originalId));
    return matched;
  });
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (key.expectedRequestDigest !== row.requestDigest) {
    throw new LibraryError('conflict');
  }
  const stageRow = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [stage] = await libraryQuery(tx)
        .select({ missionId: libraryStage.missionId })
        .from(libraryStage)
        .where(eq(libraryStage.id, row.stageId));
      return stage;
    },
  );
  if (stageRow === undefined || (stageRow.missionId as UUID) !== scope.missionId) {
    throw new LibraryError('not-found');
  }

  const input: PrepareAdoptionInput = {
    scope,
    result: { id: String(row.resultRefId), digest: row.resultDigest as Sha256 } as ResultRef,
  };
  return runPassagePreparation(deps, input, remainingMs, true, key.originalId);
}

const EXECUTOR_BUDGET_MS = 45 * 60 * 1000;

export type AdoptionResult = Readonly<{
  view: KnowledgeView;
  passage: ScopedRevision;
  receipt: AdoptionRef;
}>;

function computeRemainingMs(deps: OpeningPublicationDependencies): number {
  const remainingMs = deps.executor.deadlineEpochMs - Date.now();
  if (!Number.isInteger(remainingMs) || remainingMs <= 0) {
    throw new LibraryError('not-eligible');
  }
  return remainingMs;
}

function assertAdoptEligible(
  binding: EligibleBinding,
  input: PrepareAdoptionInput,
  resultBinding: ValidatedResultBinding,
): void {
  if (binding.phase !== 'result-ready') {
    throw new LibraryError('not-eligible');
  }
  if (binding.result === null) {
    throw new LibraryError('not-eligible');
  }
  if (
    binding.result.id !== input.result.id ||
    binding.result.digest !== input.result.digest
  ) {
    throw new LibraryError('not-eligible');
  }
  if (!missionScopeEqual(binding.reservation.scope, input.scope)) {
    throw new LibraryError('conflict');
  }
  if (!knowledgeViewEqual(binding.view, resultBinding.view)) {
    throw new LibraryError('conflict');
  }
}

function assertAdoptStageEligible(stageRow: typeof libraryStage.$inferSelect): void {
  if (stageRow.state !== 'sealed') {
    throw new LibraryError('not-eligible');
  }
  if (stageRow.pendingInvocationId !== null) {
    throw new LibraryError('busy');
  }
}

function assertVerifiedPreparationRow(
  row: typeof libraryPreparation.$inferSelect,
  prepared: PreparedRef,
): void {
  if (row.status === 'reserved' || row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (row.status !== 'verified') {
    throw new LibraryError('corrupt');
  }
  if (row.verifiedReceiptDigest !== prepared.digest) {
    throw new LibraryError('conflict');
  }
}

async function assertAdoptNewMemberPath(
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

type VerifiedPassageAdoption = Readonly<{
  context: PassagePreparationContext;
  binding: EligibleBinding;
  preparationCommitment: Commitment;
  captures: readonly PassageCandidateCapture[];
  passageRevision: RevisionRef;
  delta: CompletePassageRootDelta;
  nextRootCommitment: Commitment;
  nextRoot: RootRef;
}>;

async function verifyPassageAdoptionInputs(
  workTx: Transaction,
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepared: PreparedRef,
): Promise<VerifiedPassageAdoption> {
  const provisional = await deps.authority.checkResult(workTx, input.scope, input.result);
  const binding = await deps.authority.lockEligible(workTx, {
    scope: input.scope,
    expectedView: provisional.view,
    action: 'adopt',
  });
  assertAdoptEligible(binding, input, provisional);
  await validateCurrentGrants(workTx, { view: binding.view, grants: binding.grants, mode: 'write' });

  // Lock order: nonlocking preparation lookup -> exact stage lock -> preparation lock + identity recheck.
  const [lookupRow] = await libraryQuery(workTx)
    .select()
    .from(libraryPreparation)
    .where(eq(libraryPreparation.id, prepared.id));
  if (lookupRow === undefined) {
    throw new LibraryError('not-found');
  }
  const [stageRow] = await libraryQuery(workTx)
    .select()
    .from(libraryStage)
    .where(eq(libraryStage.id, lookupRow.stageId))
    .for('update');
  if (stageRow === undefined) {
    throw new LibraryError('not-found');
  }
  const [prepRow] = await libraryQuery(workTx)
    .select()
    .from(libraryPreparation)
    .where(eq(libraryPreparation.id, prepared.id))
    .for('update');
  if (prepRow === undefined) {
    throw new LibraryError('not-found');
  }
  if (prepRow.id !== lookupRow.id || prepRow.stageId !== lookupRow.stageId) {
    throw new LibraryError('conflict');
  }
  assertVerifiedPreparationRow(prepRow, prepared);
  if (prepRow.id !== prepared.id) {
    throw new LibraryError('conflict');
  }
  assertAdoptStageEligible(stageRow);

  const context = await assemblePassageRequestContext(
    deps,
    workTx,
    binding,
    input,
    prepared.id,
  );
  if (!preparationMatchesPassageRequest(prepRow, context)) {
    throw new LibraryError('conflict');
  }
  if (prepared.id !== context.prepId) {
    throw new LibraryError('conflict');
  }

  // Evidence recheck (SQL-only, no origin read) BEFORE any root/member/receipt write.
  const adoptionBody = await deps.authority.checkBody(workTx, input.scope, context.body);
  assertRetainedPassageEvidenceDigest(
    parseSparseDelta(prepRow.sparseDelta).evidenceSnapshotDigest,
    await computePassageEvidenceSnapshotDigest(
      deps,
      workTx,
      input.scope,
      binding.view,
      binding.grants,
      [adoptionBody.evidence, ...context.selectedInputs.map((entry) => entry.metadata.provenance)],
    ),
  );

  const slot = parsePassagePermitState(prepRow.permitState, context.prepId);
  if (!passageSlotVerified(slot, context.sceneId)) {
    throw new LibraryError('not-eligible');
  }
  const verified = latestAttempt(slot)!;
  if (verified.confirmedRef === undefined) {
    throw new LibraryError('corrupt');
  }

  const captures = await resolvePassageCandidateCaptures(workTx, deps, context);
  const passageRevision: RevisionRef = {
    documentId: verified.confirmedRef.documentId,
    revisionId: verified.confirmedRef.revisionId,
    generation: verified.confirmedRef.generation,
  };
  const preparationCommitment = buildVerifiedPassagePreparation(
    context,
    captures,
    passageRevision,
  );
  if (preparationCommitment.digest !== prepared.digest) {
    throw new LibraryError('conflict');
  }

  const delta = buildCompletePassageRootDelta(context, captures, passageRevision);
  assertPassageRootCapacity(delta);
  const nextRootCommitment = delta.rootCommitment;
  const nextRoot: RootRef = {
    libraryId: context.view.storyRoot.libraryId,
    rootId: context.reservedRootId,
    digest: nextRootCommitment.digest,
    format: 'library.root.v1',
  };

  return {
    context,
    binding,
    preparationCommitment,
    captures,
    passageRevision,
    delta,
    nextRootCommitment,
    nextRoot,
  };
}

async function verifyHistoricalAdoptionRows(
  tx: Transaction,
  binding: HistoricalAdoptionBinding,
  adoption: typeof libraryAdoption.$inferSelect,
): Promise<void> {
  if (binding.prepared.id !== adoption.preparationId) {
    throw new LibraryError('conflict');
  }
  if (
    adoption.admittedLibraryId !== binding.view.storyRoot.libraryId ||
    adoption.admittedRootId !== binding.view.storyRoot.rootId
  ) {
    throw new LibraryError('conflict');
  }

  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, adoption.admittedLibraryId),
        eq(libraryRoot.ordinal, adoption.admittedOrdinal),
        eq(libraryRoot.id, adoption.admittedRootId),
      ),
    );
  if (root === undefined) {
    throw new LibraryError('not-found');
  }
  if (
    root.digest !== binding.view.storyRoot.digest ||
    root.format !== binding.view.storyRoot.format
  ) {
    throw new LibraryError('conflict');
  }

  const [passageVersion] = await libraryQuery(tx)
    .select()
    .from(libraryMemberVersion)
    .where(
      and(
        eq(libraryMemberVersion.libraryId, adoption.passageLibraryId),
        eq(libraryMemberVersion.slotId, adoption.passageSlotId),
        eq(libraryMemberVersion.id, adoption.passageMemberVersionId),
      ),
    );
  if (passageVersion === undefined) {
    throw new LibraryError('not-found');
  }
  if (passageVersion.ordinal !== adoption.admittedOrdinal) {
    throw new LibraryError('conflict');
  }
  if (binding.passage.storageScopeId !== passageVersion.scopeId) {
    throw new LibraryError('conflict');
  }
  if (binding.passage.revision.documentId !== passageVersion.documentId) {
    throw new LibraryError('conflict');
  }
  if (
    binding.passage.revision.revisionId !==
    parseRevisionRef({
      documentId: passageVersion.documentId,
      revisionId: String(passageVersion.revisionId),
      generation: generationFromSql(passageVersion.generation),
    }).revisionId
  ) {
    throw new LibraryError('conflict');
  }
  if (
    binding.passage.revision.generation !==
    generationFromSql(passageVersion.generation)
  ) {
    throw new LibraryError('conflict');
  }
  if (binding.passageHandle.memberVersionId !== adoption.passageMemberVersionId) {
    throw new LibraryError('conflict');
  }
  if (binding.passageHandle.view.storyRoot.libraryId !== adoption.passageLibraryId) {
    throw new LibraryError('conflict');
  }

  const adoptionCommitment = commitmentAdoption({
    receiptId: adoption.receiptId as UUID,
    scope: binding.scope,
    prepared: binding.prepared,
    nextRoot: binding.view.storyRoot,
    passageRevision: {
      scopeId: binding.passage.storageScopeId,
      revision: binding.passage.revision,
    },
    passageMemberVersionId: adoption.passageMemberVersionId as UUID,
  });
  if (adoption.receiptDigest !== adoptionCommitment.digest) {
    throw new LibraryError('conflict');
  }
  if (
    binding.receipt.id !== adoption.receiptId ||
    binding.receipt.digest !== adoption.receiptDigest
  ) {
    throw new LibraryError('conflict');
  }
}

function adoptionResultFromVerified(
  verified: VerifiedPassageAdoption,
  receipt: AdoptionRef,
): AdoptionResult {
  const view: KnowledgeView = {
    ...verified.binding.view,
    storyRoot: verified.nextRoot,
  };
  const passage: ScopedRevision = {
    storageScopeId: verified.context.storyScopeId,
    revision: verified.passageRevision,
  };
  return { view, passage, receipt };
}

async function tryReturnExistingAdoption(
  workTx: Transaction,
  verified: VerifiedPassageAdoption,
  prepared: PreparedRef,
): Promise<AdoptionResult | null> {
  const { context, nextRoot } = verified;
  const [adoption] = await libraryQuery(workTx)
    .select()
    .from(libraryAdoption)
    .where(eq(libraryAdoption.stageId, context.stageId));
  if (adoption === undefined) {
    const [stageRow] = await libraryQuery(workTx)
      .select()
      .from(libraryStage)
      .where(eq(libraryStage.id, context.stageId));
    if (stageRow?.state === 'adopted') {
      throw new LibraryError('conflict');
    }
    return null;
  }
  if (adoption.preparationId !== prepared.id) {
    throw new LibraryError('conflict');
  }

  const receipt = parseAdoptionRef({
    id: adoption.receiptId,
    digest: adoption.receiptDigest as Sha256,
  });
  const adoptionCommitment = commitmentAdoption({
    receiptId: adoption.receiptId as UUID,
    scope: context.scope,
    prepared,
    nextRoot,
    passageRevision: {
      scopeId: context.storyScopeId,
      revision: verified.passageRevision,
    },
    passageMemberVersionId: context.passageVersionId,
  });
  if (adoption.receiptDigest !== adoptionCommitment.digest) {
    throw new LibraryError('conflict');
  }
  if (
    adoption.admittedRootId !== context.reservedRootId ||
    adoption.admittedOrdinal !== context.sparseDelta.parentOrdinal + 1 ||
    adoption.admittedLibraryId !== context.view.storyRoot.libraryId ||
    adoption.passageSlotId !== context.passageSlotId ||
    adoption.passageMemberVersionId !== context.passageVersionId
  ) {
    throw new LibraryError('conflict');
  }

  const [root] = await libraryQuery(workTx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, adoption.admittedLibraryId),
        eq(libraryRoot.ordinal, adoption.admittedOrdinal),
        eq(libraryRoot.id, adoption.admittedRootId),
      ),
    );
  if (root === undefined || root.digest !== nextRoot.digest) {
    throw new LibraryError('conflict');
  }

  return adoptionResultFromVerified(verified, receipt);
}

async function insertAdoptedSparseMembers(
  workTx: Transaction,
  verified: VerifiedPassageAdoption,
  parentRoot: typeof libraryRoot.$inferSelect,
): Promise<void> {
  const { context, captures, nextRootCommitment } = verified;
  const libraryId = context.view.storyRoot.libraryId;
  const scopeId = context.storyScopeId;
  const nextOrdinal = context.sparseDelta.parentOrdinal + 1;

  const [conflictingRoot] = await libraryQuery(workTx)
    .select({ id: libraryRoot.id })
    .from(libraryRoot)
    .where(eq(libraryRoot.id, context.reservedRootId));
  if (conflictingRoot !== undefined) {
    throw new LibraryError('conflict');
  }

  const deltaMetadata = JSON.parse(nextRootCommitment.canonical) as unknown;
  { const row = {
    libraryId,
    ordinal: nextOrdinal,
    id: context.reservedRootId,
    digest: nextRootCommitment.digest,
    format: 'library.root.v1',
    parentOrdinal: parentRoot.ordinal,
    parentId: parentRoot.id,
    memberCount: verified.delta.resultingMemberCount,
    deltaMetadata,
  }; assertRowFits('library_root', row); await libraryQuery(workTx).insert(libraryRoot).values(row); };

  for (const capture of captures) {
    const input = capture.commitmentInput;
    const metadata = parseMemberMetadata(input.metadata);
    const revision = parseRevisionRef(input.revision);

    if (input.baseVersionId === null) {
      await assertAdoptNewMemberPath(
        workTx,
        context.stageId,
        libraryId,
        input.targetPath,
      );
      { const row = {
        libraryId,
        id: capture.reservedMemberId,
        scopeId,
        documentId: revision.documentId,
        path: input.targetPath,
        bornOrdinal: nextOrdinal,
      }; assertRowFits('library_member_slot', row); await libraryQuery(workTx).insert(libraryMemberSlot).values(row); };
    } else {
      const [existingSlot] = await libraryQuery(workTx)
        .select()
        .from(libraryMemberSlot)
        .where(
          and(
            eq(libraryMemberSlot.libraryId, libraryId),
            eq(libraryMemberSlot.id, capture.reservedMemberId),
          ),
        );
      if (existingSlot === undefined) {
        throw new LibraryError('conflict');
      }
      if (
        existingSlot.path !== input.targetPath ||
        existingSlot.documentId !== revision.documentId ||
        existingSlot.scopeId !== scopeId
      ) {
        throw new LibraryError('conflict');
      }
    }

    { const row = {
      libraryId,
      slotId: capture.reservedMemberId,
      ordinal: nextOrdinal,
      id: capture.reservedVersionId,
      scopeId,
      documentId: revision.documentId,
      revisionId: revision.revisionId,
      generation: BigInt(revision.generation),
      title: metadata.title,
      role: metadata.role,
      authority: metadata.authority,
      visibility: metadata.visibility,
      provenance: metadata.provenance,
    }; assertRowFits('library_member_version', row); await libraryQuery(workTx).insert(libraryMemberVersion).values(row); };
  }

  const passageDelta = verified.delta.members.find(
    (member) => member.memberId === context.passageSlotId,
  );
  if (passageDelta === undefined || passageDelta.versionId !== context.passageVersionId) {
    throw new LibraryError('corrupt');
  }
  const passagePath = passageDelta.path;
  await assertAdoptNewMemberPath(workTx, context.stageId, libraryId, passagePath);
  const passageMetadata = parseMemberMetadata(passageDelta.metadata);
  const passageRevision = parseRevisionRef(passageDelta.revision);
  { const row = {
    libraryId,
    id: passageDelta.memberId,
    scopeId: passageDelta.scopeId,
    documentId: context.sceneId,
    path: passagePath,
    bornOrdinal: nextOrdinal,
  }; assertRowFits('library_member_slot', row); await libraryQuery(workTx).insert(libraryMemberSlot).values(row); };
  { const row = {
    libraryId,
    slotId: passageDelta.memberId,
    ordinal: nextOrdinal,
    id: passageDelta.versionId,
    scopeId: passageDelta.scopeId,
    documentId: passageRevision.documentId,
    revisionId: passageRevision.revisionId,
    generation: BigInt(passageRevision.generation),
    title: passageMetadata.title,
    role: passageMetadata.role,
    authority: passageMetadata.authority,
    visibility: passageMetadata.visibility,
    provenance: passageMetadata.provenance,
  }; assertRowFits('library_member_version', row); await libraryQuery(workTx).insert(libraryMemberVersion).values(row); };
}

export async function adoptPrepared(
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  input: PrepareAdoptionInput,
  prepared: PreparedRef,
): Promise<AdoptionResult> {
  const workTx = useCallerTransaction(tx);
  const verified = await verifyPassageAdoptionInputs(workTx, deps, input, prepared);

  const replay = await tryReturnExistingAdoption(workTx, verified, prepared);
  if (replay !== null) {
    return replay;
  }

  const [parentRoot] = await libraryQuery(workTx)
    .select()
    .from(libraryRoot)
    .where(
      and(
        eq(libraryRoot.libraryId, verified.context.view.storyRoot.libraryId),
        eq(libraryRoot.id, verified.context.view.storyRoot.rootId),
      ),
    )
    .for('update');
  if (parentRoot === undefined) {
    throw new LibraryError('not-found');
  }
  if (
    parentRoot.digest !== verified.context.view.storyRoot.digest ||
    parentRoot.ordinal !== verified.context.sparseDelta.parentOrdinal
  ) {
    throw new LibraryError('conflict');
  }

  await insertAdoptedSparseMembers(workTx, verified, parentRoot);

  const receiptId = parseUuid(randomUUID());
  const receiptCommitment = commitmentAdoption({
    receiptId,
    scope: verified.context.scope,
    prepared,
    nextRoot: verified.nextRoot,
    passageRevision: {
      scopeId: verified.context.storyScopeId,
      revision: verified.passageRevision,
    },
    passageMemberVersionId: verified.context.passageVersionId,
  });
  const receipt = parseAdoptionRef({
    id: receiptId,
    digest: receiptCommitment.digest,
  });

  { const row = {
    stageId: verified.context.stageId,
    receiptId,
    receiptDigest: receiptCommitment.digest,
    preparationId: prepared.id,
    admittedLibraryId: verified.context.view.storyRoot.libraryId,
    admittedOrdinal: verified.context.sparseDelta.parentOrdinal + 1,
    admittedRootId: verified.context.reservedRootId,
    passageLibraryId: verified.context.view.storyRoot.libraryId,
    passageSlotId: verified.context.passageSlotId,
    passageMemberVersionId: verified.context.passageVersionId,
  }; assertRowFits('library_adoption', row); await libraryQuery(workTx).insert(libraryAdoption).values(row); };

  const [adoptStage] = await libraryQuery(workTx)
    .select()
    .from(libraryStage)
    .where(eq(libraryStage.id, verified.context.stageId))
    .for('update');
  if (adoptStage === undefined) {
    throw new LibraryError('corrupt');
  }
  assertProspectiveRowFits('library_stage', adoptStage, { state: 'adopted' });
  await libraryQuery(workTx)
    .update(libraryStage)
    .set({ state: 'adopted' })
    .where(eq(libraryStage.id, verified.context.stageId));

  return adoptionResultFromVerified(verified, receipt);
}

export async function readAdoption(
  deps: OpeningPublicationDependencies,
  input: PrepareAdoptionInput,
  prepared: PreparedRef,
  remainingMs: number,
): Promise<AdoptionResult> {
  try {
    return await deps.database.transaction(
      libraryPolicy('read', remainingMs),
      async (tx) => {
        const binding = await deps.authority.checkHistoricalAdoption(tx, {
          scope: input.scope,
          result: input.result,
          prepared,
        });
        if (
          binding.result.id !== input.result.id ||
          binding.result.digest !== input.result.digest
        ) {
          throw new LibraryError('conflict');
        }
        if (
          binding.prepared.id !== prepared.id ||
          binding.prepared.digest !== prepared.digest
        ) {
          throw new LibraryError('conflict');
        }

        const [adoption] = await libraryQuery(tx)
          .select()
          .from(libraryAdoption)
          .where(
            and(
              eq(libraryAdoption.receiptId, binding.receipt.id),
              eq(libraryAdoption.receiptDigest, binding.receipt.digest),
            ),
          );
        if (adoption === undefined) {
          throw new LibraryError('not-found');
        }

        await verifyHistoricalAdoptionRows(tx, binding, adoption);

        return {
          view: binding.view,
          passage: binding.passage,
          receipt: binding.receipt,
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

export function makePublication(deps: OpeningPublicationDependencies): Readonly<{
  reserveCapacity(
    tx: Transaction,
    scope: MissionScope,
    view: KnowledgeView,
  ): Promise<void>;
  prepareOpening(intentId: UUID): Promise<OpeningPreparationRef>;
  verifyOpening(
    tx: Transaction,
    intentId: UUID,
    prepared: OpeningPreparationRef,
  ): Promise<KnowledgeView>;
  prepareAdoption(input: PrepareAdoptionInput): Promise<PreparedRef>;
  adoptPrepared(
    tx: Transaction,
    input: PrepareAdoptionInput,
    prepared: PreparedRef,
  ): Promise<AdoptionResult>;
  seal(input: Readonly<{ scope: MissionScope; body: BodyRef }>): Promise<StageSealRef>;
}> {
  const workbench = makeWorkbench(deps);
  const impl = {
    reserveCapacity,
    verifyOpening,
    prepareAdoption,
    adoptPrepared,
  };
  return {
    reserveCapacity: (tx, scope, view) => impl.reserveCapacity(deps, tx, scope, view),
    prepareOpening: async (intentId: UUID) => {
      const remainingMs = computeRemainingMs(deps);
      await reserveOpeningPreparation(deps, intentId, remainingMs);
      return executeOpeningPreparation(deps, intentId, computeRemainingMs(deps));
    },
    verifyOpening: (tx, intentId, prepared) =>
      impl.verifyOpening(deps, tx, intentId, prepared),
    prepareAdoption: (input) =>
      impl.prepareAdoption(deps, input, computeRemainingMs(deps)),
    adoptPrepared: (tx, input, prepared) =>
      impl.adoptPrepared(deps, tx, input, prepared),
    seal: async (input) => {
      const bodyBinding = await deps.database.transaction(
        libraryPolicy('read', computeRemainingMs(deps)),
        (tx) => deps.authority.checkBody(tx, input.scope, input.body),
      );
      const bound = { scope: input.scope, view: bodyBinding.view };
      const snapshot = await workbench.verifySealBody(
        bound,
        input.body,
        computeRemainingMs(deps),
      );
      return workbench.commitSeal(bound, snapshot, computeRemainingMs(deps));
    },
  };
}