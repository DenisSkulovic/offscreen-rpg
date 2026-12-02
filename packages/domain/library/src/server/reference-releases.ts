import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import { and, desc, eq, inArray, lte, ne, or } from 'drizzle-orm';
import type { NodePgTransaction } from 'drizzle-orm/node-postgres';
import { DatabaseTransactionError, type Database, type Transaction } from '@offscreen/db';
import {
  DocumentVersioningError,
  type DocumentVersioning,
} from '@offscreen/document-versioning';
import type { ReferencePreparationRef, RootRef, Sha256, UUID } from '../contracts/index.js';
import { parseReferencePreparationRef } from '../contracts/index.js';
import { parseSha256, parseUuid } from '../contracts/identity.js';
import {
  CHARGE_BYTES,
  CHARGE_UNITS,
  createBudgetPartition,
  reserveReferenceCharge,
  storedChargeFromInput,
  type BudgetPartition,
  type StoredCharge,
} from '../internal/capacity.js';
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
import { assertProspectiveRowFits, assertRowFits } from '../internal/row-accounting.js';
import {
  MAX_INT,
  PLACEHOLDER_SHA,
  assertBudgetChargeRow,
  assertBudgetSingletonUpdate,
  assertReferencePreparationUpdate,
  precheckMaxShape,
  precheckReferencePreparationRow,
} from '../internal/row-shapes.js';
import { libraryPolicy, useCallerTransaction } from '../internal/transaction.js';
import {
  libraryAttachment,
  libraryAttachmentGrant,
  libraryBudgetCharge,
  libraryCollection,
  libraryFixtureBudget,
  libraryMemberSlot,
  libraryMemberVersion,
  libraryReferencePreparation,
  libraryRelease,
  libraryRoot,
  libraryScope,
} from '../persistence/schema.js';
import type {
  AuthorityPort,
  ExecutorContext,
  NamespaceConfig,
  OwnedCampaignRef,
  ReferenceBinding,
} from './access.js';
import { LibraryError } from './capture.js';
import {
  commitmentNamespace,
  commitmentReferencePrepare,
  commitmentRoot,
  originalReference,
  type Commitment,
  type ReleaseEntryInput,
  type RootMemberDeltaInput,
} from './identity-codec.js';

const INT31_MAX = 2_147_483_647;

type LibraryPersistenceSchema = {
  libraryAttachment: typeof libraryAttachment;
  libraryAttachmentGrant: typeof libraryAttachmentGrant;
  libraryBudgetCharge: typeof libraryBudgetCharge;
  libraryCollection: typeof libraryCollection;
  libraryFixtureBudget: typeof libraryFixtureBudget;
  libraryMemberSlot: typeof libraryMemberSlot;
  libraryMemberVersion: typeof libraryMemberVersion;
  libraryReferencePreparation: typeof libraryReferencePreparation;
  libraryRelease: typeof libraryRelease;
  libraryRoot: typeof libraryRoot;
  libraryScope: typeof libraryScope;
};

type LibraryQueryTx = NodePgTransaction<
  LibraryPersistenceSchema,
  ExtractTablesWithRelations<LibraryPersistenceSchema>
>;

function libraryQuery(tx: Transaction): LibraryQueryTx {
  return tx as unknown as LibraryQueryTx;
}

export type ReferenceReleaseDependencies = Readonly<{
  database: Database;
  authority: AuthorityPort;
  namespaces: readonly NamespaceConfig[];
  resolver: NamespaceResolver;
  executor: ExecutorContext;
}>;

type ReserveResult = Readonly<{
  preparationId: UUID;
  requestDigest: Sha256;
  requestCanonical: string;
  status: 'reserved' | 'verified' | 'admitted';
}>;

const UNRESOLVED_STATUSES = ['reserved', 'verified', 'quarantined'] as const;

function verifyRequestCommitment(binding: ReferenceBinding): Readonly<{
  requestCanonical: string;
  requestDigest: Sha256;
}> {
  const commitment = originalReference({
    intentId: binding.intentId,
    authorId: binding.authorId,
    clientKey: binding.clientKey,
    budgetId: binding.budgetId,
    libraryId: binding.libraryId,
    namespace: {
      scopeId: binding.namespace.storageScopeId,
      namespaceDigest: binding.namespace.namespaceDigest,
    },
    purpose: binding.purpose,
    parent: binding.predecessor,
    rootId: binding.rootId,
    releaseId: binding.releaseId,
    label: binding.label,
    permission: binding.permission,
    entries: binding.entries as readonly ReleaseEntryInput[],
  });
  if (
    binding.requestCanonical !== commitment.canonical ||
    binding.requestDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  return { requestCanonical: commitment.canonical, requestDigest: commitment.digest };
}

function assertPositiveAuthor(binding: ReferenceBinding): void {
  const { permission, authorId, purpose, libraryId } = binding;
  if (
    permission.epoch < 1 ||
    permission.ownerId !== authorId ||
    permission.purpose !== purpose ||
    permission.libraryId !== libraryId
  ) {
    throw new LibraryError('not-eligible');
  }
}

function assertEntryShape(binding: ReferenceBinding): void {
  const slotIds = new Set<string>();
  const versionIds = new Set<string>();
  const documentIds = new Set<string>();
  const paths = new Set<string>();
  for (const entry of binding.entries) {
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

  const count = binding.entries.length;
  if (count < 1 || count > 32) {
    throw new LibraryError('invalid-input');
  }
  if (binding.predecessor === null) {
    for (const entry of binding.entries) {
      if (entry.base !== null) {
        throw new LibraryError('invalid-input');
      }
    }
    return;
  }
  // Successor: a mixture of new null-base slots and revisions of retained slots. Fixed
  // reference-purpose role/authority/visibility for every entry; a revision base must be bound to the
  // same document. Retained-row binding (slot, path, version, revision) is verified under lock.
  const role = referenceRoleForPurpose(binding.purpose);
  for (const entry of binding.entries) {
    if (
      entry.metadata.role !== role ||
      entry.metadata.authority !== 'source' ||
      entry.metadata.visibility !== 'storyteller-private'
    ) {
      throw new LibraryError('invalid-input');
    }
    if (entry.base !== null && entry.base.revision.documentId !== entry.documentId) {
      throw new LibraryError('invalid-input');
    }
  }
}

function referenceRoleForPurpose(purpose: 'world' | 'rules'): 'world-reference' | 'rule-reference' {
  return purpose === 'world' ? 'world-reference' : 'rule-reference';
}

export const MAX_REFERENCE_RELEASES = 64;
export const MAX_REFERENCE_SLOTS = 16_384;
export const MAX_REFERENCE_ROOT_CANONICAL_BYTES = 500 * 1024;

/**
 * The single exact resulting member count: genesis = entries.length; successor = the retained
 * predecessor's member count plus the number of new (null-base) slots. Used by the pre-origin
 * prospective root, verified commitment and admission (Part B callers).
 */
export function referenceResultingMemberCount(
  binding: Pick<ReferenceBinding, 'predecessor' | 'entries'>,
  parentMemberCount: number | null,
): number {
  if (binding.predecessor === null) {
    return binding.entries.length;
  }
  if (
    parentMemberCount === null ||
    !Number.isSafeInteger(parentMemberCount) ||
    parentMemberCount < 1
  ) {
    throw new LibraryError('corrupt');
  }
  let added = 0;
  for (const entry of binding.entries) {
    if (entry.base === null) {
      added += 1;
    }
  }
  return parentMemberCount + added;
}

/** Structural reference ceilings checked before origin: releases, slots and the 500 KiB root tuple. */
export function assertReferenceStructuralBounds(
  ordinal: number,
  memberCount: number,
  rootCanonical: string,
): void {
  if (ordinal < 0 || ordinal >= MAX_REFERENCE_RELEASES) {
    throw new LibraryError('limit-exceeded');
  }
  if (memberCount > MAX_REFERENCE_SLOTS) {
    throw new LibraryError('limit-exceeded');
  }
  if (Buffer.byteLength(rootCanonical, 'utf8') > MAX_REFERENCE_ROOT_CANONICAL_BYTES) {
    throw new LibraryError('limit-exceeded');
  }
}

function resolveTrustedNamespace(
  binding: ReferenceBinding,
  namespaces: readonly NamespaceConfig[],
): NamespaceConfig {
  const matches = namespaces.filter(
    (config) => config.scopeId === binding.namespace.storageScopeId,
  );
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
  if (descriptor.digest !== binding.namespace.namespaceDigest) {
    throw new LibraryError('conflict');
  }
  return config;
}

function preparationMatchesBinding(
  row: typeof libraryReferencePreparation.$inferSelect,
  binding: ReferenceBinding,
  requestCanonical: string,
  requestDigest: Sha256,
): boolean {
  return (
    row.requestCanonical === requestCanonical &&
    row.requestDigest === requestDigest &&
    row.scopeId === binding.namespace.storageScopeId &&
    row.namespaceDigest === binding.namespace.namespaceDigest &&
    row.libraryId === binding.libraryId &&
    row.referencePurpose === binding.purpose &&
    row.reservedRootId === binding.rootId &&
    row.reservedReleaseId === binding.releaseId
  );
}

async function checkIntentReplay(
  tx: Transaction,
  intentId: UUID,
  binding: ReferenceBinding,
  requestCanonical: string,
  requestDigest: Sha256,
): Promise<ReserveResult | null> {
  const [existing] = await libraryQuery(tx)
    .select()
    .from(libraryReferencePreparation)
    .where(eq(libraryReferencePreparation.id, intentId));
  if (existing === undefined) {
    return null;
  }
  // Exact retained reserved/verified/admitted rows replay without a new charge, identity, permit or
  // insert; quarantine and any changed binding/current author are refused.
  if (
    existing.status !== 'reserved' &&
    existing.status !== 'verified' &&
    existing.status !== 'admitted'
  ) {
    throw new LibraryError('conflict');
  }
  if (!preparationMatchesBinding(existing, binding, requestCanonical, requestDigest)) {
    throw new LibraryError('conflict');
  }
  assertExpectedAuthorBinding(existing, binding);
  return {
    preparationId: existing.id as UUID,
    requestDigest: existing.requestDigest as Sha256,
    requestCanonical: existing.requestCanonical,
    status: existing.status,
  };
}

async function assertNoUnresolvedLane(
  tx: Transaction,
  libraryId: UUID,
  intentId: UUID,
): Promise<void> {
  const [blocking] = await libraryQuery(tx)
    .select({ id: libraryReferencePreparation.id })
    .from(libraryReferencePreparation)
    .where(
      and(
        eq(libraryReferencePreparation.libraryId, libraryId),
        ne(libraryReferencePreparation.id, intentId),
        inArray(libraryReferencePreparation.status, [...UNRESOLVED_STATUSES]),
      ),
    );
  if (blocking !== undefined) {
    throw new LibraryError('conflict');
  }
}

export type PredecessorMode = 'fresh' | 'admitted-replay';

export type SelectedPredecessor = Readonly<{
  parentOrdinal: number;
  parentMemberCount: number;
}>;

/**
 * Under the existing collection (FOR UPDATE) lock selects the exact original predecessor.
 * 'fresh': the predecessor must still be the current maximum admitted root. 'admitted-replay':
 * the immutable historical predecessor selected by exact library/id/digest (never latest); fresh
 * collision tests are NOT applied, because the successor's own rows are already admitted.
 * Revision bindings are verified in both modes against rows with ordinal <= predecessor ordinal.
 * No origin, permit or charge is reachable before this returns.
 */
export async function assertSuccessorCollectionAndPredecessor(
  tx: Transaction,
  binding: ReferenceBinding,
  namespaceDescriptor: string,
  namespaceDigest: Sha256,
  mode: PredecessorMode = 'fresh',
): Promise<SelectedPredecessor | null> {
  if (binding.predecessor === null) {
    return null;
  }

  const [collection] = await libraryQuery(tx)
    .select()
    .from(libraryCollection)
    .where(eq(libraryCollection.id, binding.libraryId))
    .for('update');
  if (collection === undefined) {
    throw new LibraryError('conflict');
  }
  if (
    collection.kind !== 'reference' ||
    collection.referencePurpose !== binding.purpose ||
    collection.ownerId !== binding.authorId ||
    collection.scopeId !== binding.namespace.storageScopeId
  ) {
    throw new LibraryError('conflict');
  }

  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, collection.scopeId));
  if (
    scope === undefined ||
    scope.kind !== 'reference' ||
    scope.namespaceDigest !== namespaceDigest ||
    scope.namespaceDescriptor !== namespaceDescriptor
  ) {
    throw new LibraryError('conflict');
  }

  const predecessor = binding.predecessor;
  let selected: typeof libraryRoot.$inferSelect | undefined;
  if (mode === 'fresh') {
    [selected] = await libraryQuery(tx)
      .select()
      .from(libraryRoot)
      .where(eq(libraryRoot.libraryId, binding.libraryId))
      .orderBy(desc(libraryRoot.ordinal))
      .limit(1);
  } else {
    [selected] = await libraryQuery(tx)
      .select()
      .from(libraryRoot)
      .where(
        and(
          eq(libraryRoot.libraryId, predecessor.libraryId),
          eq(libraryRoot.id, predecessor.rootId),
          eq(libraryRoot.digest, predecessor.digest),
        ),
      )
      .limit(1);
  }
  if (selected === undefined) {
    throw new LibraryError('conflict');
  }
  if (!Number.isSafeInteger(selected.ordinal)) {
    throw new LibraryError('invalid-input');
  }
  if (
    selected.libraryId !== predecessor.libraryId ||
    selected.id !== predecessor.rootId ||
    selected.digest !== predecessor.digest
  ) {
    throw new LibraryError('conflict');
  }
  if (!Number.isSafeInteger(selected.memberCount) || selected.memberCount < 1) {
    throw new LibraryError('corrupt');
  }

  await assertRevisionBindings(tx, binding, collection.scopeId, selected.ordinal);
  if (mode === 'fresh') {
    await assertNoNewEntryCollisions(tx, binding);
  }

  return { parentOrdinal: selected.ordinal, parentMemberCount: selected.memberCount };
}

/** Each revision: exact retained slot/scope/path/document, exact greatest version <= predecessor. */
async function assertRevisionBindings(
  tx: Transaction,
  binding: ReferenceBinding,
  scopeId: string,
  parentOrdinal: number,
): Promise<void> {
  const role = referenceRoleForPurpose(binding.purpose);
  for (const entry of binding.entries) {
    if (entry.base === null) {
      continue;
    }
    const base = entry.base;
    const [slot] = await libraryQuery(tx)
      .select()
      .from(libraryMemberSlot)
      .where(
        and(
          eq(libraryMemberSlot.libraryId, binding.libraryId),
          eq(libraryMemberSlot.id, entry.slotId),
        ),
      );
    if (
      slot === undefined ||
      slot.scopeId !== scopeId ||
      slot.path !== entry.path ||
      slot.documentId !== entry.documentId ||
      slot.bornOrdinal > parentOrdinal
    ) {
      throw new LibraryError('conflict');
    }
    const [greatest] = await libraryQuery(tx)
      .select()
      .from(libraryMemberVersion)
      .where(
        and(
          eq(libraryMemberVersion.libraryId, binding.libraryId),
          eq(libraryMemberVersion.slotId, entry.slotId),
          lte(libraryMemberVersion.ordinal, parentOrdinal),
        ),
      )
      .orderBy(desc(libraryMemberVersion.ordinal))
      .limit(1);
    if (
      greatest === undefined ||
      greatest.id !== base.versionId ||
      greatest.scopeId !== scopeId ||
      greatest.documentId !== entry.documentId ||
      greatest.revisionId !== base.revision.revisionId ||
      greatest.generation !== BigInt(base.revision.generation) ||
      greatest.role !== role ||
      greatest.authority !== 'source' ||
      greatest.visibility !== 'storyteller-private' ||
      greatest.role !== entry.metadata.role ||
      greatest.authority !== entry.metadata.authority ||
      greatest.visibility !== entry.metadata.visibility
    ) {
      throw new LibraryError('conflict');
    }
  }
}

/** New null-base entries (and all reserved version IDs) must not collide with retained rows. */
async function assertNoNewEntryCollisions(
  tx: Transaction,
  binding: ReferenceBinding,
): Promise<void> {
  const fresh = binding.entries.filter((entry) => entry.base === null);
  if (fresh.length > 0) {
    const [slotCollision] = await libraryQuery(tx)
      .select({ id: libraryMemberSlot.id })
      .from(libraryMemberSlot)
      .where(
        and(
          eq(libraryMemberSlot.libraryId, binding.libraryId),
          or(
            inArray(
              libraryMemberSlot.id,
              fresh.map((entry) => entry.slotId),
            ),
            inArray(
              libraryMemberSlot.path,
              fresh.map((entry) => entry.path),
            ),
            inArray(
              libraryMemberSlot.documentId,
              fresh.map((entry) => entry.documentId),
            ),
          ),
        ),
      )
      .limit(1);
    if (slotCollision !== undefined) {
      throw new LibraryError('conflict');
    }
  }
  const [versionCollision] = await libraryQuery(tx)
    .select({ id: libraryMemberVersion.id })
    .from(libraryMemberVersion)
    .where(
      inArray(
        libraryMemberVersion.id,
        binding.entries.map((entry) => entry.versionId),
      ),
    )
    .limit(1);
  if (versionCollision !== undefined) {
    throw new LibraryError('conflict');
  }
}

function digestUtf8Canonical(canonical: string): Sha256 {
  return createHash('sha256').update(canonical).digest('hex') as Sha256;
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

function applyStoredCharge(partition: BudgetPartition, charge: StoredCharge): BudgetPartition {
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

function assertBudgetCountersMatchRow(
  budgetRow: typeof libraryFixtureBudget.$inferSelect,
  partition: BudgetPartition,
): void {
  if (
    budgetRow.referenceCount !== partition.referenceKeyCount ||
    budgetRow.writeUnitsCharged !== partition.totalUnits ||
    budgetRow.logicalBytesCharged !== partition.totalChargedBytes
  ) {
    throw new LibraryError('corrupt');
  }
}

function assertProspectiveWithinBudgetMax(
  budgetRow: typeof libraryFixtureBudget.$inferSelect,
  partition: BudgetPartition,
  referenceCharge: StoredCharge,
): void {
  const key = `${referenceCharge.kind}:${referenceCharge.logicalKey}`;
  if (partition.charges.has(key)) {
    return;
  }
  if (partition.referenceKeyCount + 1 > budgetRow.maxReferenceIntents) {
    throw new LibraryError('limit-exceeded');
  }
  if (partition.totalUnits + referenceCharge.units > budgetRow.maxWriteUnits) {
    throw new LibraryError('limit-exceeded');
  }
  const prospectiveBytes =
    partition.totalChargedBytes + BigInt(referenceCharge.chargedBytes);
  if (prospectiveBytes > budgetRow.maxLogicalBytes) {
    throw new LibraryError('limit-exceeded');
  }
}

function buildReferenceCharge(binding: ReferenceBinding): StoredCharge {
  return storedChargeFromInput({
    budgetId: binding.budgetId,
    kind: 'reference',
    logicalKey: binding.intentId,
    authorityTuple: [
      binding.intentId,
      binding.authorId,
      binding.clientKey,
      binding.requestDigest,
      [binding.namespace.storageScopeId, binding.namespace.namespaceDigest],
    ],
    units: CHARGE_UNITS.reference,
    chargedBytes: CHARGE_BYTES.reference.toString(),
  });
}

function buildPermitState(
  binding: ReferenceBinding,
  requestCanonical: string,
): readonly EffectSlot[] {
  const parsed = JSON.parse(requestCanonical) as unknown[];
  const entryTuples = parsed[parsed.length - 1];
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

async function reserveBudget(tx: Transaction, binding: ReferenceBinding): Promise<void> {
  const [budgetRow] = await libraryQuery(tx)
    .select()
    .from(libraryFixtureBudget)
    .where(eq(libraryFixtureBudget.id, binding.budgetId))
    .for('update');
  if (budgetRow === undefined) {
    throw new LibraryError('not-found');
  }

  let partition = await loadBudgetPartition(tx, binding.budgetId);
  assertBudgetCountersMatchRow(budgetRow, partition);
  const referenceCharge = buildReferenceCharge(binding);
  assertProspectiveWithinBudgetMax(budgetRow, partition, referenceCharge);
  const decision = reserveReferenceCharge(partition, referenceCharge);

  if (!decision.incremented) {
    return;
  }

  partition = decision.partition;
  const chargeRow = {
    id: parseUuid(randomUUID()),
    budgetId: binding.budgetId,
    chargeKind: referenceCharge.kind,
    logicalKey: referenceCharge.logicalKey,
    bindingCanonical: referenceCharge.canonical,
    bindingDigest: referenceCharge.digest,
    units: referenceCharge.units,
    chargedBytes: BigInt(referenceCharge.chargedBytes),
  };
  const singletonChanges = {
    referenceCount: partition.referenceKeyCount,
    writeUnitsCharged: partition.totalUnits,
    logicalBytesCharged: partition.totalChargedBytes,
  };
  // LIB-E1-R06 T03: full charge row and full prospective singleton fit BEFORE any write.
  assertBudgetChargeRow(chargeRow);
  assertBudgetSingletonUpdate(budgetRow, singletonChanges);
  await libraryQuery(tx).insert(libraryBudgetCharge).values(chargeRow);
  await libraryQuery(tx)
    .update(libraryFixtureBudget)
    .set(singletonChanges)
    .where(eq(libraryFixtureBudget.id, binding.budgetId));
}

async function assertGenesisInsertsAvailable(
  tx: Transaction,
  binding: ReferenceBinding,
  intentId: UUID,
): Promise<void> {
  const scopeId = binding.namespace.storageScopeId;
  const [scopeById] = await libraryQuery(tx)
    .select({ id: libraryScope.id })
    .from(libraryScope)
    .where(eq(libraryScope.id, scopeId));
  const [scopeByIntent] = await libraryQuery(tx)
    .select({ id: libraryScope.id })
    .from(libraryScope)
    .where(eq(libraryScope.reservationIntentId, intentId));
  if (scopeById !== undefined || scopeByIntent !== undefined) {
    throw new LibraryError('conflict');
  }
  const [collectionByLibrary] = await libraryQuery(tx)
    .select({ id: libraryCollection.id })
    .from(libraryCollection)
    .where(eq(libraryCollection.id, binding.libraryId));
  const [collectionByScope] = await libraryQuery(tx)
    .select({ id: libraryCollection.id })
    .from(libraryCollection)
    .where(eq(libraryCollection.scopeId, scopeId));
  if (collectionByLibrary !== undefined || collectionByScope !== undefined) {
    throw new LibraryError('conflict');
  }
}

async function insertGenesisScopeAndCollection(
  tx: Transaction,
  binding: ReferenceBinding,
  intentId: UUID,
  namespaceDescriptor: string,
  namespaceDigest: Sha256,
  config: NamespaceConfig,
): Promise<void> {
  await assertGenesisInsertsAvailable(tx, binding, intentId);
  const scopeRow = {
    id: binding.namespace.storageScopeId,
    kind: 'reference',
    reservationIntentId: intentId,
    namespaceDescriptor,
    namespaceDigest,
    deploymentId: config.deploymentId,
    bucket: config.bucket,
  };
  const collectionRow = {
    id: binding.libraryId,
    scopeId: binding.namespace.storageScopeId,
    kind: 'reference',
    campaignId: null,
    ownerId: binding.authorId,
    referencePurpose: binding.purpose,
  };
  assertRowFits('library_scope', scopeRow);
  assertRowFits('library_collection', collectionRow);
  await libraryQuery(tx).insert(libraryScope).values(scopeRow);
  await libraryQuery(tx).insert(libraryCollection).values(collectionRow);
}

function buildReferencePreparationRow(
  binding: ReferenceBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  parentOrdinal: number | null,
) {
  const permission = binding.permission;
  const predecessor = binding.predecessor;
  return {
    id: intentId,
    authorId: binding.authorId,
    clientKey: binding.clientKey,
    libraryId: binding.libraryId,
    referencePurpose: binding.purpose,
    scopeId: binding.namespace.storageScopeId,
    namespaceDigest: binding.namespace.namespaceDigest,
    parentLibraryId: predecessor === null ? null : predecessor.libraryId,
    parentOrdinal: predecessor === null ? null : parentOrdinal,
    parentRootId: predecessor === null ? null : predecessor.rootId,
    reservedRootId: binding.rootId,
    reservedReleaseId: binding.releaseId,
    releaseLabel: binding.label,
    requestCanonical,
    requestDigest,
    expectedAuthorBinding: [
      permission.permissionId,
      permission.epoch,
      permission.ownerId,
      permission.libraryId,
      permission.purpose,
    ],
    budgetId: binding.budgetId,
    status: 'reserved',
    verifiedReceiptDigest: null,
    attemptCount: 0,
    permitState: buildPermitState(binding, requestCanonical),
  };
}

/**
 * LIB-E1-R06 T03: before ANY budget charge or origin, the complete maximum retained preparation row
 * (all original per-item input with duplicated encoded values, both attempt records per item) and the
 * eventual scope/collection/root/slot/version/release rows must fit. Over the cap -> limit-exceeded.
 */
export function precheckReferenceRetainedRows(
  binding: ReferenceBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  parentOrdinal: number | null,
  namespaceDescriptor: string,
  config: NamespaceConfig,
  parentMemberCount: number | null = null,
): void {
  precheckReferencePreparationRow(
    buildReferencePreparationRow(binding, intentId, requestCanonical, requestDigest, parentOrdinal),
  );
  const libraryId = binding.libraryId;
  const scopeId = binding.namespace.storageScopeId;
  if (binding.predecessor === null) {
    precheckMaxShape('library_scope', {
      id: scopeId,
      kind: 'reference',
      reservationIntentId: intentId,
      namespaceDescriptor,
      namespaceDigest: binding.namespace.namespaceDigest,
      deploymentId: config.deploymentId,
      bucket: config.bucket,
    });
    precheckMaxShape('library_collection', {
      id: libraryId,
      scopeId,
      kind: 'reference',
      campaignId: null,
      ownerId: binding.authorId,
      referencePurpose: binding.purpose,
    });
  }
  const ordinal = parentOrdinal === null ? 0 : parentOrdinal + 1;
  const resultingMemberCount = referenceResultingMemberCount(binding, parentMemberCount);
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
    baseVersionId: entry.base === null ? null : entry.base.versionId,
  }));
  const rootCommitment = commitmentRoot({
    libraryId,
    rootId: binding.rootId,
    ordinal,
    parent: binding.predecessor,
    kind: binding.purpose === 'world' ? 'reference-world' : 'reference-rules',
    scopeId,
    resultingMemberCount,
    members,
  });
  assertReferenceStructuralBounds(ordinal, resultingMemberCount, rootCommitment.canonical);
  precheckMaxShape('library_root', {
    libraryId,
    ordinal,
    id: binding.rootId,
    digest: PLACEHOLDER_SHA,
    format: 'library.root.v1',
    parentOrdinal,
    parentId: binding.predecessor === null ? null : binding.predecessor.rootId,
    memberCount: resultingMemberCount,
    deltaMetadata: JSON.parse(rootCommitment.canonical) as unknown,
  });
  for (const entry of binding.entries) {
    if (entry.base === null) {
      precheckMaxShape('library_member_slot', {
        libraryId,
        id: entry.slotId,
        scopeId,
        documentId: entry.documentId,
        path: entry.path,
        bornOrdinal: ordinal,
      });
    }
    precheckMaxShape('library_member_version', {
      libraryId,
      slotId: entry.slotId,
      ordinal,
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
  precheckMaxShape('library_release', {
    id: binding.releaseId,
    libraryId,
    ordinal,
    rootId: binding.rootId,
    label: binding.label,
    eligibility: 'withdrawn',
    epoch: MAX_INT,
  });
}

async function insertReferencePreparation(
  tx: Transaction,
  binding: ReferenceBinding,
  intentId: UUID,
  requestCanonical: string,
  requestDigest: Sha256,
  parentOrdinal: number | null,
): Promise<void> {
  const row = buildReferencePreparationRow(binding, intentId, requestCanonical, requestDigest, parentOrdinal);
  assertRowFits('library_reference_preparation', row);
  await libraryQuery(tx).insert(libraryReferencePreparation).values(row);
}

export async function reserveAuthoredReference(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<ReserveResult> {
  return deps.database.transaction(libraryPolicy('reference', remainingMs), async (tx) => {
    const binding = await deps.authority.lockReference(tx, intentId);

    const { requestCanonical, requestDigest } = verifyRequestCommitment(binding);
    assertPositiveAuthor(binding);
    assertEntryShape(binding);

    const namespaceConfig = resolveTrustedNamespace(binding, deps.namespaces);
    const namespaceDescriptor = commitmentNamespace({
      deploymentId: namespaceConfig.deploymentId,
      endpoint: namespaceConfig.endpoint,
      region: namespaceConfig.region,
      bucket: namespaceConfig.bucket,
    }).canonical;

    const replay = await checkIntentReplay(
      tx,
      intentId,
      binding,
      requestCanonical,
      requestDigest,
    );
    if (replay !== null) {
      return replay;
    }

    await assertNoUnresolvedLane(tx, binding.libraryId, intentId);

    const parentOrdinal = await assertSuccessorCollectionAndPredecessor(
      tx,
      binding,
      namespaceDescriptor,
      binding.namespace.namespaceDigest,
    );

    // LIB-E1-R06 T03: exact retained-row bounds BEFORE any charge or origin.
    precheckReferenceRetainedRows(
      binding,
      intentId,
      requestCanonical,
      requestDigest,
      parentOrdinal === null ? null : parentOrdinal.parentOrdinal,
      namespaceDescriptor,
      namespaceConfig,
      parentOrdinal === null ? null : parentOrdinal.parentMemberCount,
    );

    await reserveBudget(tx, binding);

    if (binding.predecessor === null) {
      await insertGenesisScopeAndCollection(
        tx,
        binding,
        intentId,
        namespaceDescriptor,
        binding.namespace.namespaceDigest,
        namespaceConfig,
      );
    }

    await insertReferencePreparation(
      tx,
      binding,
      intentId,
      requestCanonical,
      requestDigest,
      parentOrdinal === null ? null : parentOrdinal.parentOrdinal,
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

type LockedPreparationContext = Readonly<{
  row: typeof libraryReferencePreparation.$inferSelect;
  binding: ReferenceBinding;
  requestCanonical: string;
  requestDigest: Sha256;
  namespaceDescriptor: NamespaceDescriptorTuple;
  /** Selected original predecessor (null for genesis); historical when the preparation is admitted. */
  predecessor: SelectedPredecessor | null;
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

function assertExecutorDeadline(deps: ReferenceReleaseDependencies): void {
  if (Date.now() > deps.executor.deadlineEpochMs) {
    throw new LibraryError('not-eligible');
  }
}

function latestAttempt(slot: EffectSlot): EffectAttempt | undefined {
  return slot.attempts.length === 0 ? undefined : slot.attempts[slot.attempts.length - 1];
}

function parsePermitState(
  raw: unknown,
  binding: ReferenceBinding,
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

function assertExpectedAuthorBinding(
  row: typeof libraryReferencePreparation.$inferSelect,
  binding: ReferenceBinding,
): void {
  const expected = row.expectedAuthorBinding;
  if (!Array.isArray(expected) || expected.length !== 5) {
    throw new LibraryError('corrupt');
  }
  const permission = binding.permission;
  if (
    expected[0] !== permission.permissionId ||
    expected[1] !== permission.epoch ||
    expected[2] !== permission.ownerId ||
    expected[3] !== permission.libraryId ||
    expected[4] !== permission.purpose
  ) {
    throw new LibraryError('not-eligible');
  }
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

async function loadNamespaceDescriptor(
  tx: Transaction,
  binding: ReferenceBinding,
  namespaces: readonly NamespaceConfig[],
): Promise<NamespaceDescriptorTuple> {
  const namespaceConfig = resolveTrustedNamespace(binding, namespaces);
  const commitment = commitmentNamespace({
    deploymentId: namespaceConfig.deploymentId,
    endpoint: namespaceConfig.endpoint,
    region: namespaceConfig.region,
    bucket: namespaceConfig.bucket,
  });
  const [scope] = await libraryQuery(tx)
    .select()
    .from(libraryScope)
    .where(eq(libraryScope.id, binding.namespace.storageScopeId));
  if (scope === undefined) {
    throw new LibraryError('conflict');
  }
  if (
    scope.namespaceDescriptor !== commitment.canonical ||
    scope.deploymentId !== namespaceConfig.deploymentId ||
    scope.bucket !== namespaceConfig.bucket ||
    scope.namespaceDigest !== binding.namespace.namespaceDigest ||
    scope.namespaceDigest !== commitment.digest
  ) {
    throw new LibraryError('conflict');
  }
  return JSON.parse(scope.namespaceDescriptor) as NamespaceDescriptorTuple;
}

async function lockAndRecheckPreparation(
  tx: Transaction,
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
): Promise<LockedPreparationContext> {
  const binding = await deps.authority.lockReference(tx, intentId);
  const { requestCanonical, requestDigest } = verifyRequestCommitment(binding);
  assertPositiveAuthor(binding);

  const [row] = await libraryQuery(tx)
    .select()
    .from(libraryReferencePreparation)
    .where(eq(libraryReferencePreparation.id, intentId))
    .for('update');
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }

  assertExpectedAuthorBinding(row, binding);
  if (!preparationMatchesBinding(row, binding, requestCanonical, requestDigest)) {
    throw new LibraryError('conflict');
  }

  const namespaceDescriptor = await loadNamespaceDescriptor(
    tx,
    binding,
    deps.namespaces,
  );
  const descriptorCanonical = commitmentNamespace({
    deploymentId: namespaceDescriptor[1],
    endpoint: namespaceDescriptor[2],
    region: namespaceDescriptor[3],
    bucket: namespaceDescriptor[4],
  }).canonical;
  if (descriptorCanonical !== JSON.stringify(namespaceDescriptor)) {
    throw new LibraryError('conflict');
  }

  // Admitted: immutable historical predecessor by exact id/digest (no latest-head or collision test).
  // Verified-but-not-admitted and earlier: the predecessor must still be the current head (fresh).
  const predecessor = await assertSuccessorCollectionAndPredecessor(
    tx,
    binding,
    descriptorCanonical,
    binding.namespace.namespaceDigest,
    row.status === 'admitted' ? 'admitted-replay' : 'fresh',
  );

  return { row, binding, requestCanonical, requestDigest, namespaceDescriptor, predecessor };
}

function maxSlotAttemptCount(slots: readonly EffectSlot[]): number {
  return slots.reduce((max, slot) => Math.max(max, slot.attemptCount), 0);
}

async function persistPermitState(
  tx: Transaction,
  preparationId: UUID,
  slots: readonly EffectSlot[],
  current: Readonly<Record<string, unknown>>,
): Promise<void> {
  assertReferencePreparationUpdate(current, {
    permitState: slots,
    attemptCount: maxSlotAttemptCount(slots),
  });
  await libraryQuery(tx)
    .update(libraryReferencePreparation)
    .set({
      permitState: slots,
      attemptCount: maxSlotAttemptCount(slots),
    })
    .where(eq(libraryReferencePreparation.id, preparationId));
}

type ConfirmedPermit = Readonly<{
  binding: ReferenceBinding;
  slots: EffectSlot[];
  slotIndex: number;
  permitId: UUID;
  attemptNumber: 1 | 2;
}>;

async function issueConfirmedPermit(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  slotIndex: number,
  remainingMs: number,
  recover: boolean,
): Promise<ConfirmedPermit> {
  try {
    return await deps.database.transaction(
      libraryPolicy('reference', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckPreparation(tx, deps, intentId);
        const slots = parsePermitState(locked.row.permitState, locked.binding);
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
        await persistPermitState(tx, intentId, nextSlots, locked.row);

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

function currentExpected(
  confirmed: ConfirmedPermit,
  deps: ReferenceReleaseDependencies,
): ExpectedAttempt {
  return {
    permitId: confirmed.permitId,
    attemptNumber: confirmed.attemptNumber,
    executorId: deps.executor.executorId,
  };
}

async function persistReturnedPermit(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  slotIndex: number,
  permitId: UUID,
  attemptNumber: 1 | 2,
  outcomeCode: string,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('reference', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPreparation(tx, deps, intentId);
      const slots = parsePermitState(locked.row.permitState, locked.binding);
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
      await persistPermitState(tx, intentId, nextSlots, locked.row);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function quarantinePreparationSlot(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  slotIndex: number,
  expected: ExpectedAttempt,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.database.transaction(libraryPolicy('reference', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPreparation(tx, deps, intentId);
      const slots = parsePermitState(locked.row.permitState, locked.binding);
      const nextSlots = [...slots];
      nextSlots[slotIndex] = quarantineEffectSlot(slots[slotIndex]!, expected);
      assertReferencePreparationUpdate(locked.row, {
        status: 'quarantined',
        permitState: nextSlots,
        attemptCount: maxSlotAttemptCount(nextSlots),
      });
      await libraryQuery(tx)
        .update(libraryReferencePreparation)
        .set({
          status: 'quarantined',
          permitState: nextSlots,
          attemptCount: maxSlotAttemptCount(nextSlots),
        })
        .where(eq(libraryReferencePreparation.id, intentId));
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function settleVerifiedPermit(
  deps: ReferenceReleaseDependencies,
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
    await deps.database.transaction(libraryPolicy('reference', remainingMs), async (tx) => {
      const locked = await lockAndRecheckPreparation(tx, deps, intentId);
      const slots = parsePermitState(locked.row.permitState, locked.binding);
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
      await persistPermitState(tx, intentId, nextSlots, locked.row);
    });
  } catch (error) {
    propagateTransactionError(error);
  }
}

function buildPreparationMembers(
  binding: ReferenceBinding,
  slots: readonly EffectSlot[],
): readonly RootMemberDeltaInput[] {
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
      scopeId: binding.namespace.storageScopeId,
      revision: verified.confirmedRef,
      metadata: entry.metadata,
      baseVersionId: entry.base === null ? null : entry.base.versionId,
    };
  });
}

type VerifiedCommitments = Readonly<{
  members: readonly RootMemberDeltaInput[];
  nextRoot: RootRef;
  rootCommitment: Commitment;
  preparationCommitment: Commitment;
  ordinal: number;
  parentOrdinal: number | null;
  parentId: UUID | null;
  resultingMemberCount: number;
}>;

/**
 * The single source of truth for verified commitments, shared by pre-origin replay, verification
 * and admission. Uses the locked, selected ORIGINAL predecessor (never the latest head) and the
 * exact resulting member count.
 */
function buildVerifiedCommitments(
  locked: LockedPreparationContext,
  slots: readonly EffectSlot[],
): VerifiedCommitments {
  const members = buildPreparationMembers(locked.binding, slots);
  const rootKind =
    locked.binding.purpose === 'world' ? 'reference-world' : 'reference-rules';

  let ordinal = 0;
  let parentOrdinal: number | null = null;
  let parentId: UUID | null = null;
  if (locked.binding.predecessor !== null) {
    if (locked.predecessor === null) {
      throw new LibraryError('corrupt');
    }
    ordinal = locked.predecessor.parentOrdinal + 1;
    parentOrdinal = locked.predecessor.parentOrdinal;
    parentId = locked.binding.predecessor.rootId;
  }
  const parent: RootRef | null = locked.binding.predecessor;
  const resultingMemberCount = referenceResultingMemberCount(
    locked.binding,
    locked.predecessor === null ? null : locked.predecessor.parentMemberCount,
  );

  const rootCommitment = commitmentRoot({
    libraryId: locked.binding.libraryId,
    rootId: locked.binding.rootId,
    ordinal,
    parent,
    kind: rootKind,
    scopeId: locked.binding.namespace.storageScopeId,
    resultingMemberCount,
    members,
  });
  const nextRoot: RootRef = {
    libraryId: locked.binding.libraryId,
    rootId: locked.binding.rootId,
    digest: rootCommitment.digest,
    format: 'library.root.v1',
  };

  const preparationCommitment = commitmentReferencePrepare({
    intentId: locked.binding.intentId,
    authorId: locked.binding.authorId,
    libraryId: locked.binding.libraryId,
    scopeId: locked.binding.namespace.storageScopeId,
    purpose: locked.binding.purpose,
    requestDigest: locked.requestDigest,
    namespaceDigest: locked.binding.namespace.namespaceDigest,
    parent: locked.binding.predecessor,
    nextRoot,
    releaseId: locked.binding.releaseId,
    label: locked.binding.label,
    members,
  });

  return {
    members,
    nextRoot,
    rootCommitment,
    preparationCommitment,
    ordinal,
    parentOrdinal,
    parentId,
    resultingMemberCount,
  };
}

/**
 * Historical verification of an already admitted preparation: the original root (library, id,
 * ordinal, digest, member count, parent, delta) and its release (id/library/root/ordinal/label,
 * valid state and epoch). Read-only; never consults the current head.
 */
async function assertAdmittedOriginalIntact(
  tx: Transaction,
  locked: LockedPreparationContext,
  commitments: VerifiedCommitments,
): Promise<void> {
  const binding = locked.binding;
  const [root] = await libraryQuery(tx)
    .select()
    .from(libraryRoot)
    .where(eq(libraryRoot.id, binding.rootId));
  if (
    root === undefined ||
    root.libraryId !== binding.libraryId ||
    root.id !== binding.rootId ||
    root.ordinal !== commitments.ordinal ||
    root.digest !== commitments.rootCommitment.digest ||
    root.format !== 'library.root.v1' ||
    root.memberCount !== commitments.resultingMemberCount ||
    root.parentOrdinal !== commitments.parentOrdinal ||
    root.parentId !== commitments.parentId ||
    !isDeepStrictEqual(
      root.deltaMetadata,
      JSON.parse(commitments.rootCommitment.canonical) as unknown,
    )
  ) {
    throw new LibraryError('conflict');
  }
  const [release] = await libraryQuery(tx)
    .select()
    .from(libraryRelease)
    .where(eq(libraryRelease.id, binding.releaseId));
  if (
    release === undefined ||
    release.id !== binding.releaseId ||
    release.libraryId !== binding.libraryId ||
    release.rootId !== binding.rootId ||
    release.ordinal !== commitments.ordinal ||
    release.label !== binding.label ||
    (release.eligibility !== 'active' && release.eligibility !== 'withdrawn') ||
    !Number.isSafeInteger(release.epoch) ||
    release.epoch < 1
  ) {
    throw new LibraryError('conflict');
  }
}

function assertAdmitEligibleStatus(
  row: typeof libraryReferencePreparation.$inferSelect,
): void {
  if (row.status === 'reserved' || row.status === 'quarantined') {
    throw new LibraryError('conflict');
  }
  if (row.status !== 'verified' && row.status !== 'admitted') {
    throw new LibraryError('corrupt');
  }
}

function computeRemainingMs(deps: ReferenceReleaseDependencies): number {
  const remainingMs = deps.executor.deadlineEpochMs - Date.now();
  if (!Number.isInteger(remainingMs) || remainingMs <= 0) {
    throw new LibraryError('not-eligible');
  }
  return remainingMs;
}

async function admitReferenceInCallerTx(
  deps: ReferenceReleaseDependencies,
  tx: Transaction,
  intentId: UUID,
  prepared: ReferencePreparationRef,
): Promise<RootRef> {
  const workTx = useCallerTransaction(tx);
  const locked = await lockAndRecheckPreparation(workTx, deps, intentId);
  assertAdmitEligibleStatus(locked.row);

  const slots = parsePermitState(locked.row.permitState, locked.binding);
  for (const slot of slots) {
    if (!isEntryVerified(slot, slot.originalItemId)) {
      throw new LibraryError('not-eligible');
    }
  }

  const commitments = buildVerifiedCommitments(locked, slots);

  if (prepared.id !== intentId || prepared.digest !== commitments.preparationCommitment.digest) {
    throw new LibraryError('conflict');
  }
  if (locked.row.verifiedReceiptDigest !== commitments.preparationCommitment.digest) {
    throw new LibraryError('conflict');
  }

  if (locked.row.status === 'admitted') {
    await assertAdmittedOriginalIntact(workTx, locked, commitments);
    return commitments.nextRoot;
  }

  assertReferenceStructuralBounds(
    commitments.ordinal,
    commitments.resultingMemberCount,
    commitments.rootCommitment.canonical,
  );

  const [conflictingRoot] = await libraryQuery(workTx)
    .select()
    .from(libraryRoot)
    .where(eq(libraryRoot.id, locked.binding.rootId));
  if (conflictingRoot !== undefined) {
    throw new LibraryError('conflict');
  }
  const [conflictingRelease] = await libraryQuery(workTx)
    .select()
    .from(libraryRelease)
    .where(eq(libraryRelease.id, locked.binding.releaseId));
  if (conflictingRelease !== undefined) {
    throw new LibraryError('conflict');
  }

  const deltaMetadata = JSON.parse(commitments.rootCommitment.canonical) as unknown;

  {
    const insertRow = {
      libraryId: locked.binding.libraryId,
      ordinal: commitments.ordinal,
      id: locked.binding.rootId,
      digest: commitments.rootCommitment.digest,
      format: 'library.root.v1',
      parentOrdinal: commitments.parentOrdinal,
      parentId: commitments.parentId,
      memberCount: commitments.resultingMemberCount,
      deltaMetadata,
    };
    assertRowFits('library_root', insertRow);
    await libraryQuery(workTx).insert(libraryRoot).values(insertRow);
  }

  const scopeId = locked.binding.namespace.storageScopeId;
  const libraryId = locked.binding.libraryId;

  for (let index = 0; index < locked.binding.entries.length; index += 1) {
    const entry = locked.binding.entries[index]!;
    const member = commitments.members[index]!;
    const slot = slots[index]!;
    const verified = slot.attempts.find((attempt) => attempt.state === 'verified');
    if (verified?.confirmedRef === undefined) {
      throw new LibraryError('corrupt');
    }

    if (entry.base === null) {
      const [pathCollision] = await libraryQuery(workTx)
        .select({ id: libraryMemberSlot.id })
        .from(libraryMemberSlot)
        .where(
          and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.path, entry.path)),
        );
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
          bornOrdinal: commitments.ordinal,
        };
        assertRowFits('library_member_slot', insertRow);
        await libraryQuery(workTx).insert(libraryMemberSlot).values(insertRow);
      }
    } else {
      const [existingSlot] = await libraryQuery(workTx)
        .select()
        .from(libraryMemberSlot)
        .where(
          and(eq(libraryMemberSlot.libraryId, libraryId), eq(libraryMemberSlot.id, entry.slotId)),
        );
      if (existingSlot === undefined || existingSlot.bornOrdinal >= commitments.ordinal) {
        throw new LibraryError('conflict');
      }
      if (
        existingSlot.path !== entry.path ||
        existingSlot.documentId !== entry.documentId ||
        existingSlot.scopeId !== scopeId
      ) {
        throw new LibraryError('conflict');
      }
    }

    {
      const insertRow = {
        libraryId,
        slotId: entry.slotId,
        ordinal: commitments.ordinal,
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
      id: locked.binding.releaseId,
      libraryId,
      ordinal: commitments.ordinal,
      rootId: locked.binding.rootId,
      label: locked.binding.label,
      eligibility: 'active',
      epoch: 1,
    };
    assertRowFits('library_release', insertRow);
    await libraryQuery(workTx).insert(libraryRelease).values(insertRow);
  }

  assertReferencePreparationUpdate(locked.row, { status: 'admitted' });
  await libraryQuery(workTx)
    .update(libraryReferencePreparation)
    .set({ status: 'admitted' })
    .where(eq(libraryReferencePreparation.id, intentId));

  return commitments.nextRoot;
}

async function withdrawReleaseInPolicy(
  deps: ReferenceReleaseDependencies,
  releaseId: UUID,
  expectedEpoch: number,
  remainingMs: number,
): Promise<{ releaseId: UUID; epoch: number; state: 'withdrawn' }> {
  try {
    return await deps.database.transaction(
      libraryPolicy('reference', remainingMs),
      async (tx) => {
        const control = await deps.authority.lockReleaseControl(tx, releaseId);
        if (control.permission.epoch < 1) {
          throw new LibraryError('not-eligible');
        }

        const [release] = await libraryQuery(tx)
          .select()
          .from(libraryRelease)
          .where(eq(libraryRelease.id, releaseId))
          .for('update');
        if (release === undefined) {
          throw new LibraryError('not-found');
        }
        if (control.libraryId !== release.libraryId) {
          throw new LibraryError('conflict');
        }

        if (release.eligibility === 'active' && expectedEpoch === release.epoch) {
          const nextEpoch = release.epoch + 1;
          if (nextEpoch > INT31_MAX) {
            throw new LibraryError('conflict');
          }
          const releaseChanges = { eligibility: 'withdrawn', epoch: nextEpoch };
          assertProspectiveRowFits('library_release', release, releaseChanges);
          await libraryQuery(tx)
            .update(libraryRelease)
            .set(releaseChanges)
            .where(eq(libraryRelease.id, releaseId));
          return { releaseId, epoch: nextEpoch, state: 'withdrawn' };
        }

        if (release.eligibility === 'withdrawn' && expectedEpoch + 1 === release.epoch) {
          return { releaseId, epoch: release.epoch, state: 'withdrawn' };
        }

        throw new LibraryError('conflict');
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function revokeAttachmentInCallerTx(
  deps: ReferenceReleaseDependencies,
  tx: Transaction,
  campaign: OwnedCampaignRef,
  setId: UUID,
  attachmentId: UUID,
  expectedEpoch: number,
): Promise<{ attachmentId: UUID; epoch: number; state: 'revoked' }> {
  const workTx = useCallerTransaction(tx);
  const control = await deps.authority.lockAttachmentControl(
    workTx,
    campaign,
    setId,
    attachmentId,
  );
  if (
    control.campaign.ownerId !== campaign.ownerId ||
    control.campaign.campaignId !== campaign.campaignId
  ) {
    throw new LibraryError('conflict');
  }

  const [release] = await libraryQuery(workTx)
    .select()
    .from(libraryRelease)
    .where(eq(libraryRelease.id, control.releaseId))
    .for('update');
  if (release === undefined) {
    throw new LibraryError('conflict');
  }

  const [attachment] = await libraryQuery(workTx)
    .select()
    .from(libraryAttachment)
    .where(
      and(eq(libraryAttachment.setId, setId), eq(libraryAttachment.id, attachmentId)),
    );
  if (attachment === undefined || attachment.releaseId !== control.releaseId) {
    throw new LibraryError('conflict');
  }

  const [grant] = await libraryQuery(workTx)
    .select()
    .from(libraryAttachmentGrant)
    .where(
      and(
        eq(libraryAttachmentGrant.setId, setId),
        eq(libraryAttachmentGrant.attachmentId, attachmentId),
      ),
    )
    .for('update');
  if (grant === undefined) {
    throw new LibraryError('not-found');
  }

  if (grant.state === 'active' && expectedEpoch === grant.epoch) {
    const nextEpoch = grant.epoch + 1;
    if (nextEpoch > INT31_MAX) {
      throw new LibraryError('conflict');
    }
    const grantChanges = { state: 'revoked', epoch: nextEpoch };
    assertProspectiveRowFits('library_attachment_grant', grant, grantChanges);
    await libraryQuery(workTx)
      .update(libraryAttachmentGrant)
      .set(grantChanges)
      .where(
        and(
          eq(libraryAttachmentGrant.setId, setId),
          eq(libraryAttachmentGrant.attachmentId, attachmentId),
        ),
      );
    return { attachmentId, epoch: nextEpoch, state: 'revoked' };
  }

  if (grant.state === 'revoked' && expectedEpoch + 1 === grant.epoch) {
    return { attachmentId, epoch: grant.epoch, state: 'revoked' };
  }

  throw new LibraryError('conflict');
}

async function commitVerifiedPreparation(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<ReferencePreparationRef> {
  try {
    return await deps.database.transaction(
      libraryPolicy('reference', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckPreparation(tx, deps, intentId);
        const slots = parsePermitState(locked.row.permitState, locked.binding);
        for (const slot of slots) {
          if (!isEntryVerified(slot, slot.originalItemId)) {
            throw new LibraryError('not-eligible');
          }
        }

        const { preparationCommitment } = buildVerifiedCommitments(locked, slots);

        if (locked.row.status === 'verified' || locked.row.status === 'admitted') {
          if (locked.row.verifiedReceiptDigest !== preparationCommitment.digest) {
            throw new LibraryError('corrupt');
          }
          return parseReferencePreparationRef({
            id: intentId,
            digest: preparationCommitment.digest,
          });
        }

        assertReferencePreparationUpdate(locked.row, {
          status: 'verified',
          verifiedReceiptDigest: preparationCommitment.digest,
        });
        await libraryQuery(tx)
          .update(libraryReferencePreparation)
          .set({
            status: 'verified',
            verifiedReceiptDigest: preparationCommitment.digest,
          })
          .where(eq(libraryReferencePreparation.id, intentId));

        return parseReferencePreparationRef({
          id: intentId,
          digest: preparationCommitment.digest,
        });
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function tryReturnVerifiedWithoutOrigin(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<ReferencePreparationRef | null> {
  try {
    return await deps.database.transaction(
      libraryPolicy('reference', remainingMs),
      async (tx) => {
        const [row] = await libraryQuery(tx)
          .select()
          .from(libraryReferencePreparation)
          .where(eq(libraryReferencePreparation.id, intentId));
        if (row === undefined || (row.status !== 'verified' && row.status !== 'admitted')) {
          return null;
        }
        // Admitted rows lock against the immutable historical predecessor; verified-not-admitted rows
        // still require the current predecessor (lockAndRecheckPreparation selects the mode).
        const locked = await lockAndRecheckPreparation(tx, deps, intentId);
        const slots = parsePermitState(locked.row.permitState, locked.binding);
        for (const slot of slots) {
          if (!isEntryVerified(slot, slot.originalItemId)) {
            throw new LibraryError('corrupt');
          }
        }
        const commitments = buildVerifiedCommitments(locked, slots);
        if (locked.row.verifiedReceiptDigest !== commitments.preparationCommitment.digest) {
          throw new LibraryError('corrupt');
        }
        if (locked.row.status === 'admitted') {
          await assertAdmittedOriginalIntact(tx, locked, commitments);
        }
        return parseReferencePreparationRef({
          id: intentId,
          digest: commitments.preparationCommitment.digest,
        });
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function invokeDocumentOrigin(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  slotIndex: number,
  versioning: DocumentVersioning,
  confirmed: ConfirmedPermit,
  remainingMs: number,
): Promise<void> {
  const entry = confirmed.binding.entries[slotIndex]!;
  const slot = confirmed.slots[slotIndex]!;
  authorizeOriginPermit(slot, confirmed.permitId, deps.executor.executorId);
  const body = extractBodyFromCanonical(slot.originalCanonical);

  let revisionRef;
  try {
    if (entry.base === null) {
      revisionRef = await versioning.create({
        documentId: entry.documentId,
        content: { kind: 'markdown', body },
      });
    } else {
      revisionRef = await versioning.revise({
        documentId: entry.documentId,
        expectedParent: entry.base.revision,
        content: { kind: 'markdown', body },
      });
    }
  } catch (error) {
    if (error instanceof DocumentVersioningError) {
      const code = error.code;
      if (code === 'unavailable') {
        await persistReturnedPermit(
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
        await quarantinePreparationSlot(deps, intentId, slotIndex, currentExpected(confirmed, deps), remainingMs);
        throw new LibraryError('conflict');
      }
      await quarantinePreparationSlot(deps, intentId, slotIndex, currentExpected(confirmed, deps), remainingMs);
      throw new LibraryError('conflict');
    }
    throw error;
  }

  await settleVerifiedPermit(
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

async function loadPreparationNamespaceDescriptor(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<
  Readonly<{
    descriptor: NamespaceDescriptorTuple;
    namespaceRef: ReferenceBinding['namespace'];
  }>
> {
  return deps.database.transaction(libraryPolicy('read', remainingMs), async (tx) => {
    const [row] = await libraryQuery(tx)
      .select()
      .from(libraryReferencePreparation)
      .where(eq(libraryReferencePreparation.id, intentId));
    if (row === undefined) {
      throw new LibraryError('not-found');
    }
    const namespaceRef: ReferenceBinding['namespace'] = {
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

async function loadBindingEntryCount(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<Readonly<{ binding: ReferenceBinding; slots: EffectSlot[] }>> {
  try {
    return await deps.database.transaction(
      libraryPolicy('reference', remainingMs),
      async (tx) => {
        const locked = await lockAndRecheckPreparation(tx, deps, intentId);
        return {
          binding: locked.binding,
          slots: parsePermitState(locked.row.permitState, locked.binding),
        };
      },
    );
  } catch (error) {
    propagateTransactionError(error);
  }
}

async function runReferencePreparation(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
  recover: boolean,
): Promise<ReferencePreparationRef> {
  assertExecutorDeadline(deps);

  const verified = await tryReturnVerifiedWithoutOrigin(deps, intentId, remainingMs);
  if (verified !== null) {
    return verified;
  }

  let versioning: DocumentVersioning | null = null;

  const initial = await loadBindingEntryCount(deps, intentId, remainingMs);

  for (let index = 0; index < initial.binding.entries.length; index += 1) {
    const current = await loadBindingEntryCount(deps, intentId, remainingMs);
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

    const confirmed = await issueConfirmedPermit(
      deps,
      intentId,
      index,
      remainingMs,
      recover,
    );

    if (versioning === null) {
      const { descriptor, namespaceRef } = await loadPreparationNamespaceDescriptor(
        deps,
        intentId,
        remainingMs,
      );
      const resolver = deps.resolver;
      versioning = resolver.resolveNamespace(namespaceRef, descriptor);
    }

    await invokeDocumentOrigin(
      deps,
      intentId,
      index,
      versioning,
      confirmed,
      remainingMs,
    );
  }

  return await commitVerifiedPreparation(deps, intentId, remainingMs);
}

export async function executeReferencePreparation(
  deps: ReferenceReleaseDependencies,
  intentId: UUID,
  remainingMs: number,
): Promise<ReferencePreparationRef> {
  return runReferencePreparation(deps, intentId, remainingMs, false);
}

export async function recoverReferencePreparation(
  deps: ReferenceReleaseDependencies,
  key: RecoveryKey,
  remainingMs: number,
): Promise<ReferencePreparationRef> {
  const row = await deps.database.transaction(
    libraryPolicy('read', remainingMs),
    async (tx) => {
      const [matched] = await libraryQuery(tx)
        .select({
          id: libraryReferencePreparation.id,
          requestDigest: libraryReferencePreparation.requestDigest,
        })
        .from(libraryReferencePreparation)
        .where(eq(libraryReferencePreparation.id, key.originalId));
      return matched;
    },
  );
  if (row === undefined) {
    throw new LibraryError('not-found');
  }
  if (
    key.originalId !== row.id ||
    key.expectedRequestDigest !== row.requestDigest
  ) {
    throw new LibraryError('conflict');
  }
  return runReferencePreparation(deps, key.originalId, remainingMs, true);
}

export function makeReference(deps: ReferenceReleaseDependencies): Readonly<{
  prepareReference(intentId: UUID): Promise<ReferencePreparationRef>;
  admitReference(
    tx: Transaction,
    intentId: UUID,
    prepared: ReferencePreparationRef,
  ): Promise<RootRef>;
  withdrawRelease(
    releaseId: UUID,
    expectedEpoch: number,
  ): Promise<{ releaseId: UUID; epoch: number; state: 'withdrawn' }>;
  revokeAttachment(
    tx: Transaction,
    campaign: OwnedCampaignRef,
    setId: UUID,
    attachmentId: UUID,
    expectedEpoch: number,
  ): Promise<{ attachmentId: UUID; epoch: number; state: 'revoked' }>;
  recoverReference(key: RecoveryKey): Promise<ReferencePreparationRef>;
}> {
  return {
    prepareReference: async (intentId: UUID) => {
      const remainingMs = computeRemainingMs(deps);
      await reserveAuthoredReference(deps, intentId, remainingMs);
      return executeReferencePreparation(deps, intentId, computeRemainingMs(deps));
    },
    admitReference: (tx, intentId, prepared) =>
      admitReferenceInCallerTx(deps, tx, intentId, prepared),
    withdrawRelease: (releaseId, expectedEpoch) =>
      withdrawReleaseInPolicy(deps, releaseId, expectedEpoch, computeRemainingMs(deps)),
    revokeAttachment: (tx, campaign, setId, attachmentId, expectedEpoch) =>
      revokeAttachmentInCallerTx(deps, tx, campaign, setId, attachmentId, expectedEpoch),
    recoverReference: (key) =>
      recoverReferencePreparation(deps, key, computeRemainingMs(deps)),
  };
}