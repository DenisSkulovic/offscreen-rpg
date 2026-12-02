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
} from '../../contracts/index.js';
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
} from '../../contracts/identity.js';
import { parseArtifactRef } from '../../contracts/knowledge.js';
import {
  type Mutation,
  type MutationCandidateRole,
  type MutationRequest,
  parseMutation,
  parseMutationRequest,
} from '../../contracts/workbench.js';
import {
  buildOpeningOperationCharge,
  createBudgetPartition,
  verifyOpeningAdmissionOperationCharge,
  type BudgetPartition,
  type StoredCharge,
} from '../../internal/capacity.js';
import { validateCurrentGrants } from '../../internal/grants.js';
import { assertProspectiveRowFits, assertRowFits } from '../../internal/row-accounting.js';
import {
  assertBoundedExecutorId,
  assertBoundedOutcomeCode,
  assertMutationUpdate,
  maxActiveArtifactRow,
  maxArtifactVersionRow,
  maxMutationRow,
  maxStageRow,
  precheckMaxShape,
} from '../../internal/row-shapes.js';
import { selectEvidenceMember } from '../../internal/selection.js';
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
} from '../../internal/effects.js';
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
} from '../../internal/evidence.js';
import {
  type NamespaceDescriptorTuple,
  type NamespaceResolver,
} from '../../internal/namespace.js';
import { libraryPolicy } from '../../internal/transaction.js';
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
} from '../../persistence/schema.js';
import type { ConsultationRecord } from '../../contracts/knowledge.js';
import type {
  AuthorityPort,
  EligibleBinding,
  ExecutorContext,
  InvocationBinding,
  NamespaceConfig,
  NamespaceRef,
  ValidatedBodyBinding,
} from '../access.js';
import {
  assertNoUnresolvedCustody,
  assertRetainedMutationAccounting,
  decideAbandonEligibility,
} from '../../internal/mutation-accounting.js';
import { captureLibraryValue, LibraryError } from '../capture.js';
import {
  commitmentNamespace,
  commitmentSeal,
  mutationCommitment,
  type Commitment,
  type SelectedArtifactCommitmentInput,
} from '../identity-codec.js';

import {
  MUTATION_REQUEST_BYTE_CAP,
  MAX_SEAL_SELECTED_ARTIFACTS,
  MAX_SEAL_DISTINCT_CONSULTATIONS,
  libraryQuery,
  type WorkbenchDependencies,
  type WorkbenchBoundMission,
  propagateTransactionError,
  missionScopeEqual,
  viewsMatch,
  grantsEqual,
  grantTuplesFromStageRow,
  generationFromSql,
  assertEligibleRunning,
  consultationIds,
  assertNamespaceBinding,
  distinctConsultationIdsFromEvidence,
} from './context.js';
import { artifactSummaryFromVersionRow, loadActiveArtifactVersion } from './artifacts.js';
import {
  computeEvidenceSnapshotDigest,
  recheckEvidenceSnapshot,
  resolveConsultationSource,
} from './dispatch.js';
import type { ConsultationSourceRef } from './dispatch.js';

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

