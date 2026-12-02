import { createHash, randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type {
  KnowledgeView,
  MissionScope,
  MutationReceipt,
  Sha256,
  UUID,
} from '../../contracts/index.js';
import { parseMissionScope, parseUuid } from '../../contracts/identity.js';
import type { MutationRequest } from '../../contracts/workbench.js';
import {
  acknowledgePermitIssue,
  abandonEffectSlot,
  recoverIssuePermit,
  retireHolderForRecovery,
  type ConfirmedRevisionRef,
  type EffectSlot,
  type RecoveryKey,
} from '../../internal/effects.js';
import { decideAbandonEligibility } from '../../internal/mutation-accounting.js';
import { validateCurrentGrants } from '../../internal/grants.js';
import { assertProspectiveRowFits } from '../../internal/row-accounting.js';
import {
  assertBoundedExecutorId,
  assertMutationUpdate,
} from '../../internal/row-shapes.js';
import { libraryPolicy } from '../../internal/transaction.js';
import { libraryMutation, libraryStage } from '../../persistence/schema.js';
import { captureLibraryValue, LibraryError } from '../capture.js';
import {
  MUTATION_REQUEST_BYTE_CAP,
  assertEligibleRunning,
  assertInvocationBinding,
  assertNamespaceBinding,
  grantTuplesFromStageRow,
  grantsEqual,
  libraryQuery,
  missionScopeEqual,
  mutationProvenance,
  mutationRequestCommitment,
  propagateTransactionError,
} from './context.js';
import {
  assertMutationEligibleForRecover,
  latestEffectAttempt,
  loadKnowledgeViewForStage,
  maxMutationAttemptCount,
  mutationRequestFromStoredCanonical,
  parseMutationPermitState,
  slotRecoveryKey,
} from './mutation-state.js';
import type { WorkbenchDependencies } from './context.js';
import type { HeldReceipt } from './mutation-state.js';
import {
  invokeMutationDocumentOrigin,
  loadMutationNamespace,
  loadPendingMutationContext,
  recheckEvidenceSnapshot,
  verifyMutationConsultationsOffLock,
} from './dispatch.js';
import type { ConfirmedMutationPermit } from './dispatch.js';
import { settleMutation } from './settlement.js';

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
