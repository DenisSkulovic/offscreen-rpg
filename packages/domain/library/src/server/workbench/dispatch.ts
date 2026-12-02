import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  Authority,
  GrantTuple,
  EvidenceRef,
  KnowledgeView,
  MissionScope,
  Purpose,
  RevisionRef,
  Role,
  Sha256,
  SourceHandle,
  UUID,
  Visibility,
} from '../../contracts/index.js';
import { parseKnowledgeView, parseMissionScope, parseSha256, parseUuid } from '../../contracts/identity.js';
import type { ConsultationRecord } from '../../contracts/knowledge.js';
import type { Mutation, MutationRequest } from '../../contracts/workbench.js';
import { parseMutationRequest } from '../../contracts/workbench.js';
import {
  acknowledgePermitIssue,
  authorizeOriginPermit,
  issuePermit,
  markEffectReturned,
  assertCurrentAttempt,
  quarantineEffectSlot,
  replayEffectPermit,
  type ConfirmedRevisionRef,
  type ExpectedAttempt,
  type EffectSlot,
} from '../../internal/effects.js';
import {
  type EvidenceTargetFacts,
  assertConsultationSourceRole,
  assertEvidenceSnapshotDigest,
  assertEvidenceSourcePolicy,
  buildEvidenceSnapshot,
  type EvidenceSnapshotEntry,
  isConsultationEvidence,
  projectDocumentContent,
  verifyConsultationEvidenceBytes,
  verifyConsultationEvidenceBytesAgainstRecord,
} from '../../internal/evidence.js';
import { validateCurrentGrants } from '../../internal/grants.js';
import type { NamespaceDescriptorTuple } from '../../internal/namespace.js';
import { selectEvidenceMember } from '../../internal/selection.js';
import {
  assertBoundedExecutorId,
  assertBoundedOutcomeCode,
  assertMutationUpdate,
} from '../../internal/row-shapes.js';
import { libraryPolicy } from '../../internal/transaction.js';
import { libraryMutation, libraryScope, libraryStage } from '../../persistence/schema.js';
import type { NamespaceConfig, NamespaceRef } from '../access.js';
import { captureLibraryValue, LibraryError } from '../capture.js';
import { commitmentNamespace } from '../identity-codec.js';
import {
  DocumentVersioningError,
  type DocumentVersioning,
} from '@offscreen/document-versioning';
import {
  MUTATION_REQUEST_BYTE_CAP,
  QUARANTINE_DOCUMENT_VERSIONING_CODES,
  assertEligibleRunning,
  assertInvocationBinding,
  assertNamespaceBinding,
  consultationIds,
  distinctConsultationIdsFromEvidence,
  generationFromSql,
  grantTuplesFromStageRow,
  grantsEqual,
  libraryQuery,
  missionScopeEqual,
  mutationProvenance,
  mutationRequestCommitment,
  propagateTransactionError,
} from './context.js';
import { resolvePendingTargetFacts } from './artifacts.js';
import {
  latestEffectAttempt,
  maxMutationAttemptCount,
  parseMutationPermitState,
} from './mutation-state.js';
import type {
  CapturedMissionMutationInput,
  MutationDispatchResult,
  WorkbenchBoundMission,
  WorkbenchDependencies,
} from './context.js';

export type ConsultationSourceRef = Readonly<{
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
export async function computeEvidenceSnapshotDigest(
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
export async function recheckEvidenceSnapshot(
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

export async function resolveConsultationSource(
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

export async function loadPendingMutationContext(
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

export async function verifyMutationConsultationsOffLock(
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

export type ConfirmedMutationPermit = Readonly<{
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

export async function loadMutationNamespace(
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

export async function invokeMutationDocumentOrigin(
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
