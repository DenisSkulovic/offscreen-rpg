import { createHash, randomUUID } from 'node:crypto';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, eq, ne } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import { DatabaseTransactionError, type Database, type Transaction } from '@offscreen/db';
import {
  DocumentVersioningError,
  type DocumentVersioning,
} from '@offscreen/document-versioning';
import type {
  GrantTuple,
  KnowledgeView,
  MissionScope,
  OpeningPreparationRef,
  RootRef,
  Sha256,
  UUID,
} from '../contracts/index.js';
import {
  parseAttachmentSetRef,
  parseOpeningPreparationRef,
  parseUuid,
} from '../contracts/identity.js';
import {
  CHARGE_BYTES,
  CHARGE_UNITS,
  assertOpeningReferenceOriginalAggregateUtf8Bound,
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
  acknowledgePermitIssue,
  authorizeOriginPermit,
  issuePermit,
  markEffectReturned,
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
  createNamespaceResolver,
  type NamespaceDescriptorTuple,
} from '../internal/namespace.js';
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
  libraryRelease,
  libraryRoot,
  libraryScope,
  libraryStage,
} from '../persistence/schema.js';
import type {
  AuthorityPort,
  ExecutorContext,
  GenesisEntry,
  NamespaceConfig,
  OpeningAttachment,
  OpeningBinding,
  OperationReservation,
} from './access.js';
import { LibraryError } from './capture.js';
import {
  commitmentAttachments,
  commitmentNamespace,
  commitmentOpening,
  commitmentRoot,
  originalContinuation,
  originalOpening,
  type Commitment,
  type GenesisEntryInput,
  type OpeningAttachmentInput,
  type RootMemberDeltaInput,
} from './identity-codec.js';

type LibraryPersistenceSchema = {
  libraryAttachment: typeof libraryAttachment;
  libraryAttachmentGrant: typeof libraryAttachmentGrant;
  libraryAttachmentSet: typeof libraryAttachmentSet;
  libraryBudgetCharge: typeof libraryBudgetCharge;
  libraryCollection: typeof libraryCollection;
  libraryFixtureBudget: typeof libraryFixtureBudget;
  libraryMemberSlot: typeof libraryMemberSlot;
  libraryMemberVersion: typeof libraryMemberVersion;
  libraryOpeningPreparation: typeof libraryOpeningPreparation;
  libraryRelease: typeof libraryRelease;
  libraryRoot: typeof libraryRoot;
  libraryScope: typeof libraryScope;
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
    scopeId: config.scopeId,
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
): Promise<BudgetPartition> {
  const rows = await libraryQuery(tx)
    .select()
    .from(libraryBudgetCharge)
    .where(eq(libraryBudgetCharge.budgetId, budgetId));
  let partition = createBudgetPartition(budgetId);
  for (const row of rows) {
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
  await libraryQuery(tx).insert(libraryBudgetCharge).values({
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: openingCharge.kind,
    logicalKey: openingCharge.logicalKey,
    bindingCanonical: openingCharge.canonical,
    bindingDigest: openingCharge.digest,
    units: openingCharge.units,
    chargedBytes: BigInt(openingCharge.chargedBytes),
  });
  await libraryQuery(tx).insert(libraryBudgetCharge).values({
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: operationCharge.kind,
    logicalKey: operationCharge.logicalKey,
    bindingCanonical: operationCharge.canonical,
    bindingDigest: operationCharge.digest,
    units: operationCharge.units,
    chargedBytes: BigInt(operationCharge.chargedBytes),
  });
  await libraryQuery(tx)
    .update(libraryFixtureBudget)
    .set({
      openingCount: partition.openingKeyCount,
      operationCount: partition.operationKeyCount,
      writeUnitsCharged: partition.totalUnits,
      logicalBytesCharged: partition.totalChargedBytes,
    })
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
    await libraryQuery(tx).insert(libraryScope).values({
      id: scopeId,
      kind: 'story',
      reservationIntentId: intentId,
      namespaceDescriptor,
      namespaceDigest,
      deploymentId: config.deploymentId,
      bucket: config.bucket,
    });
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

async function insertOpeningPreparation(
  tx: Transaction,
  binding: OpeningBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  grantSelection: readonly GrantTuple[],
): Promise<void> {
  const base = binding.reservation.base;
  if (base.kind !== 'opening') {
    throw new LibraryError('invalid-input');
  }
  await libraryQuery(tx).insert(libraryOpeningPreparation).values({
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
  });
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
    assertGenesisEntryShape(binding.entries);

    const namespaceConfig = resolveTrustedNamespace(binding, deps.namespaces);
    const namespaceDescriptor = commitmentNamespace({
      scopeId: namespaceConfig.scopeId,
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
    scopeId: namespaceConfig.scopeId,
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
): Promise<void> {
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
        await persistOpeningPermitState(tx, intentId, nextSlots);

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
  outcomeCode: string,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
      const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
      const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
      const current = latestAttempt(slots[slotIndex]!);
      if (
        current === undefined ||
        current.state !== 'issued' ||
        current.permitId !== permitId ||
        current.executorId !== deps.executor.executorId
      ) {
        throw new LibraryError('conflict');
      }
      const nextSlots = [...slots];
      nextSlots[slotIndex] = markEffectReturned(slots[slotIndex]!, {
        permitId,
        executorId: deps.executor.executorId,
        outcomeCode,
      });
      await persistOpeningPermitState(tx, intentId, nextSlots);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function quarantineOpeningSlot(
  deps: OpeningPublicationDependencies,
  intentId: UUID,
  slotIndex: number,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('opening', remainingMs), async (tx) => {
      const locked = await lockAndRecheckOpeningPreparation(tx, deps, intentId);
      const slots = parseOpeningPermitState(locked.row.permitState, locked.binding);
      const nextSlots = [...slots];
      nextSlots[slotIndex] = quarantineEffectSlot(slots[slotIndex]!);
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
    revisionId: UUID;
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
      await persistOpeningPermitState(tx, intentId, nextSlots);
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
      scopeId: namespaceConfig.scopeId,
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
          code,
          remainingMs,
        );
        throw new LibraryError('uncertain');
      }
      if (QUARANTINE_DOCUMENT_VERSIONING_CODES.has(code)) {
        await quarantineOpeningSlot(deps, intentId, slotIndex, remainingMs);
        throw new LibraryError('conflict');
      }
      await quarantineOpeningSlot(deps, intentId, slotIndex, remainingMs);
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
      revisionId: parseUuid(revisionRef.revisionId),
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

  let closeResolver: (() => void) | null = null;
  let versioning: DocumentVersioning | null = null;

  try {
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
        const resolver = createNamespaceResolver(deps.namespaces);
        closeResolver = resolver.close;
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
  } finally {
    closeResolver?.();
  }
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
  deps: OpeningPublicationDependencies,
  tx: Transaction,
  binding: OpeningBinding,
): Promise<void> {
  for (const attachment of binding.attachments) {
    const control = await deps.authority.lockReleaseControl(tx, attachment.releaseId);
    const issuer = attachment.issuer;
    const permission = control.permission;
    if (
      control.releaseId !== attachment.releaseId ||
      control.libraryId !== issuer.libraryId ||
      control.purpose !== attachment.purpose ||
      permission.permissionId !== issuer.permissionId ||
      permission.epoch !== issuer.epoch ||
      permission.ownerId !== issuer.ownerId ||
      permission.libraryId !== issuer.libraryId ||
      permission.purpose !== issuer.purpose
    ) {
      throw new LibraryError('not-eligible');
    }
    const [release] = await libraryQuery(tx)
      .select()
      .from(libraryRelease)
      .where(eq(libraryRelease.id, attachment.releaseId))
      .for('update');
    if (release === undefined) {
      throw new LibraryError('not-eligible');
    }
    if (release.epoch !== attachment.releaseEpoch) {
      throw new LibraryError('conflict');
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

  await libraryQuery(workTx).insert(libraryCollection).values({
    id: libraryId,
    scopeId,
    kind: 'story',
    campaignId,
    ownerId: null,
    referencePurpose: null,
  });

  const deltaMetadata = JSON.parse(commitments.rootCommitment.canonical) as unknown;

  await libraryQuery(workTx).insert(libraryRoot).values({
    libraryId,
    ordinal: 0,
    id: base.genesisRootId,
    digest: commitments.rootCommitment.digest,
    format: 'library.root.v1',
    parentOrdinal: null,
    parentId: null,
    memberCount: binding.entries.length,
    deltaMetadata,
  });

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

    await libraryQuery(workTx).insert(libraryMemberSlot).values({
      libraryId,
      id: entry.slotId,
      scopeId,
      documentId: entry.documentId,
      path: entry.path,
      bornOrdinal: 0,
    });

    await libraryQuery(workTx).insert(libraryMemberVersion).values({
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
    });
    if (member.memberId !== entry.slotId) {
      throw new LibraryError('corrupt');
    }
  }

  await libraryQuery(workTx).insert(libraryAttachmentSet).values({
    id: base.attachmentSetId,
    storyLibraryId: libraryId,
    digest: commitments.attachmentSetCommitment.digest,
    format: 'library.attachments.v1',
    storyAttachmentId: base.storyAttachmentId,
  });

  for (const attachment of sortAttachmentsById(binding.attachments)) {
    await libraryQuery(workTx).insert(libraryAttachment).values({
      setId: base.attachmentSetId,
      id: attachment.attachmentId,
      alias: attachment.alias,
      purpose: attachment.purpose,
      releaseId: attachment.releaseId,
    });
    await libraryQuery(workTx).insert(libraryAttachmentGrant).values({
      setId: base.attachmentSetId,
      attachmentId: attachment.attachmentId,
      grantId: attachment.grantId,
      state: 'active',
      epoch: 1,
    });
  }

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
  await libraryQuery(tx).insert(libraryBudgetCharge).values({
    id: parseUuid(randomUUID()),
    budgetId,
    chargeKind: operationCharge.kind,
    logicalKey: operationCharge.logicalKey,
    bindingCanonical: operationCharge.canonical,
    bindingDigest: operationCharge.digest,
    units: operationCharge.units,
    chargedBytes: BigInt(operationCharge.chargedBytes),
  });
  await libraryQuery(tx)
    .update(libraryFixtureBudget)
    .set({
      operationCount: partition.operationKeyCount,
      writeUnitsCharged: partition.totalUnits,
      logicalBytesCharged: partition.totalChargedBytes,
    })
    .where(eq(libraryFixtureBudget.id, budgetId));
}

async function verifyOpeningOperationCharge(
  tx: Transaction,
  reservation: OperationReservation,
  operationId: UUID,
): Promise<void> {
  const budgetId = reservation.budgetId;
  const partition = await loadBudgetPartition(tx, budgetId);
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
  await libraryQuery(tx).insert(libraryStage).values({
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
  });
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