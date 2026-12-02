import {
  MUTATION_REQUEST_BYTE_CAP,
  libraryQuery,
  type WorkbenchDependencies,
  type WorkbenchBoundMission,
  digestUtf8Canonical,
  propagateTransactionError,
  viewsMatch,
  grantsEqual,
  grantTuplesFromStageRow,
  generationFromSql,
  type CapturedMissionMutationInput,
  mutationRequestCommitment,
  assertInvocationBinding,
  assertEligibleRunning,
  consultationIds,
  assertNamespaceBinding,
} from './context.js';
import {
  projectMutationReceipt,
  loadActiveArtifactVersion,
  factsFromStoredMetadata,
  loadMemberBaseTargetFacts,
  candidateRoleAuthority,
  resolveArtifactVersionWrite,
} from './artifacts.js';
import {
  randomUUID,
} from 'node:crypto';
import {
  and,
  eq,
  sql,
} from 'drizzle-orm';
import type {
  Transaction,
} from '@offscreen/db';
import type {
  InvocationId,
  KnowledgeView,
  MissionScope,
  MutationReceipt,
  RevisionRef,
  Sha256,
  SourceHandle,
  UUID,
} from '../../contracts/index.js';
import {
  parseKnowledgeView,
  parseMissionScope,
  parseUuid,
} from '../../contracts/identity.js';
import {
  Mutation,
  MutationRequest,
  parseMutationRequest,
} from '../../contracts/workbench.js';
import {
  buildOpeningOperationCharge,
  createBudgetPartition,
  verifyOpeningAdmissionOperationCharge,
  StoredCharge,
} from '../../internal/capacity.js';
import {
  validateCurrentGrants,
} from '../../internal/grants.js';
import {
  assertProspectiveRowFits,
  assertRowFits,
} from '../../internal/row-accounting.js';
import {
  assertBoundedExecutorId,
  maxActiveArtifactRow,
  maxArtifactVersionRow,
  maxMutationRow,
  maxStageRow,
  precheckMaxShape,
} from '../../internal/row-shapes.js';
import {
  createReservedEffectSlot,
} from '../../internal/effects.js';
import {
  EvidenceTargetFacts,
  assertCandidateProvenance,
} from '../../internal/evidence.js';
import {
  libraryPolicy,
} from '../../internal/transaction.js';
import {
  libraryActiveArtifact,
  libraryAttachmentSet,
  libraryBudgetCharge,
  libraryFixtureBudget,
  libraryMemberSlot,
  libraryMutation,
  libraryStage,
} from '../../persistence/schema.js';
import type {
  AuthorityPort,
  EligibleBinding,
} from '../access.js';
import {
  assertNoUnresolvedCustody,
  assertRetainedMutationAccounting,
} from '../../internal/mutation-accounting.js';
import {
  captureLibraryValue,
  LibraryError,
} from '../capture.js';

const MAX_STAGE_ARTIFACTS = 16;

export type MutationReserveResult =
  | MutationReceipt
  | Readonly<{
      disposition: 'pending';
      invocationId: InvocationId;
      requestDigest: Sha256;
    }>;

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

export async function precheckMutationReservation(
  tx: Transaction,
  stageRow: typeof libraryStage.$inferSelect,
  mutationValues: Readonly<Record<string, unknown>>,
  mutation: Mutation,
  reserved: ReservedMutationIds,
  executorId: string,
): Promise<void> {
  assertBoundedExecutorId(executorId);
  precheckMaxShape('library_mutation', maxMutationRow(mutationValues));
  precheckMaxShape('library_stage', maxStageRow(stageRow));
  if (mutation.kind === 'discard') {
    return;
  }
  // The SAME exact algorithm settlement runs, over the ACTUAL retained base rows (metadata, path,
  // bindings) under the already-held stage lock. Only not-yet-issued identities are placeholders
  // (maxArtifactVersionRow: revisionId/generation); no role/title/path value is fabricated.
  const write = await resolveArtifactVersionWrite(
    tx,
    stageRow.id as UUID,
    mutationValues as unknown as typeof libraryMutation.$inferSelect,
    mutation,
  );
  const targetPath = write.targetPath;
  const targetSlotId = write.targetSlotId;
  const version = {
    stageId: stageRow.id,
    artifactId: reserved.artifactId,
    versionId: reserved.versionId,
    kind: write.kind,
    scopeId: stageRow.storyScopeId,
    documentId: reserved.documentId,
    revisionId: '',
    generation: 0n,
    targetPath,
    targetSlotId,
    targetBaseLibraryId: write.targetBaseLibraryId,
    targetBaseSlotId: write.targetBaseSlotId,
    targetBaseVersionId: write.targetBaseVersionId,
    baseRootLibraryId: null,
    baseRootOrdinal: null,
    baseRootId: null,
    metadata: write.metadata,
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
      targetSlotId,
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
      await precheckMutationReservation(
        tx,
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
