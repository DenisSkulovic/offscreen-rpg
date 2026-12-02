import { and, eq } from 'drizzle-orm';
import type { KnowledgeView, MissionScope, MutationReceipt, UUID } from '../../contracts/index.js';
import { parseKnowledgeView, parseMissionScope, parseUuid } from '../../contracts/identity.js';
import type { MutationRequest } from '../../contracts/workbench.js';
import { parseMutationRequest } from '../../contracts/workbench.js';
import { validateCurrentGrants } from '../../internal/grants.js';
import { assertProspectiveRowFits, assertRowFits } from '../../internal/row-accounting.js';
import { assertMutationUpdate } from '../../internal/row-shapes.js';
import {
  assertCurrentAttempt,
  markEffectReturned,
  quarantineEffectSlot,
  settleEffectVerified,
} from '../../internal/effects.js';
import { libraryPolicy } from '../../internal/transaction.js';
import {
  libraryActiveArtifact,
  libraryArtifactVersion,
  libraryMutation,
  libraryStage,
} from '../../persistence/schema.js';
import { captureLibraryValue, LibraryError } from '../capture.js';
import {
  MUTATION_REQUEST_BYTE_CAP,
  assertEligibleRunning,
  assertInvocationBinding,
  assertNamespaceBinding,
  grantTuplesFromStageRow,
  grantsEqual,
  libraryQuery,
  mutationProvenance,
  mutationRequestCommitment,
  propagateTransactionError,
} from './context.js';
import { projectMutationReceipt, resolveArtifactVersionWrite } from './artifacts.js';
import {
  latestEffectAttempt,
  maxMutationAttemptCount,
  parseMutationPermitState,
} from './mutation-state.js';
import { recheckEvidenceSnapshot } from './dispatch.js';
import type {
  MutationDispatchResult,
  WorkbenchBoundMission,
  WorkbenchDependencies,
} from './context.js';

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