import { createHash } from 'node:crypto';
import type {
  ConsultationRecord,
  GrantTuple,
  MissionScope,
  ReadResult,
  Sha256,
  UUID,
} from '@offscreen/library/contracts';
import { LibraryError } from '@offscreen/library/server';

/**
 * Pure (database-free) lifecycle decision/guard functions for the private fixture authority.
 * Each refuses with a LibraryError code; none reads or writes storage.
 */

function refuse(code: 'conflict' | 'not-eligible' | 'corrupt' | 'limit-exceeded' | 'not-found'): never {
  throw new LibraryError(code);
}

export type OperationIdentity = Readonly<{
  id: string;
  campaignId: string;
  ownerId: string;
  sceneId: string;
  reservedMissionId: string;
  budgetId: string;
  intentId: string;
  baseViewCanonical: string;
  grantVector: string;
}>;

/** Exact committed admission replay: every original identity field, view and grant vector must match. */
export function assertAdmissionReplayExact(existing: OperationIdentity, expected: OperationIdentity): void {
  const keys: readonly (keyof OperationIdentity)[] = [
    'id',
    'campaignId',
    'ownerId',
    'sceneId',
    'reservedMissionId',
    'budgetId',
    'intentId',
    'baseViewCanonical',
    'grantVector',
  ];
  for (const key of keys) {
    if (existing[key] !== expected[key]) {
      refuse('conflict');
    }
  }
}

/** A replay is only valid for an operation that was actually admitted (running or later). */
export function assertReplayableAdmittedPhase(
  phase: string,
  intentState: string,
): void {
  if (intentState !== 'admitted') {
    refuse('conflict');
  }
  if (phase === 'admitting') {
    refuse('corrupt');
  }
}

/** Continuation: the actual current committed view must equal the original reserved view. */
export function assertContinuationViewEquality(currentViewCanonical: string, reservedViewCanonical: string): void {
  if (currentViewCanonical !== reservedViewCanonical) {
    refuse('conflict');
  }
}

/** Continuation requires an existing owned campaign with no other active operation. */
export function assertNoOtherActiveOperation(activeOperationId: string | null, operationId: string): void {
  if (activeOperationId !== null && activeOperationId !== operationId) {
    refuse('not-eligible');
  }
}

export type RetainedStage = Readonly<{
  id: string;
  operationId: string;
  missionId: string;
  fence: number;
  state: string;
}>;

/** The retained (library_stage) row must be the open stage for this exact operation/mission. */
export function assertRetainedStageForScope(stage: RetainedStage | null, scope: MissionScope): RetainedStage {
  if (stage === null) {
    return refuse('not-found');
  }
  if (stage.operationId !== scope.operationId || stage.missionId !== scope.missionId) {
    refuse('corrupt');
  }
  if (stage.state !== 'open') {
    refuse('not-eligible');
  }
  return stage;
}

export type InvocationRequestFields = Readonly<{
  invocationId: string;
  expectedFence: number;
}>;

/** Invocation issuance: IDs and fence equal the request and the real retained stage. */
export function assertInvocationAgainstStage(
  stage: RetainedStage,
  invocationId: string,
  request: InvocationRequestFields,
): void {
  if (request.invocationId !== invocationId) {
    refuse('conflict');
  }
  if (!Number.isInteger(request.expectedFence) || request.expectedFence !== stage.fence) {
    refuse('conflict');
  }
}

export type InvocationRecord = Readonly<{
  missionId: string;
  logicalPosition: number;
  stageId: string;
  expectedFence: number;
  mutationDigest: string;
  scopeCanonical: string;
}>;

/** Replay compares every immutable field (including logical position). */
export function assertInvocationRecordExact(existing: InvocationRecord, expected: InvocationRecord): void {
  if (
    existing.missionId !== expected.missionId ||
    existing.logicalPosition !== expected.logicalPosition ||
    existing.stageId !== expected.stageId ||
    existing.expectedFence !== expected.expectedFence ||
    existing.mutationDigest !== expected.mutationDigest ||
    existing.scopeCanonical !== expected.scopeCanonical
  ) {
    refuse('conflict');
  }
}

export function assertPositiveLogicalPosition(position: number): void {
  if (!Number.isInteger(position) || position < 0) {
    refuse('conflict');
  }
}

function sha256Utf8(text: string): Sha256 {
  return createHash('sha256').update(new TextEncoder().encode(text)).digest('hex') as Sha256;
}

/**
 * Derive a consultation record ONLY from actual public read output (ReadResult plus the exact
 * consultation ID). The slice digest is recomputed from the slice text, never accepted from
 * the caller; the range must be positive and inside the document.
 */
export function consultationFromReadOutput(
  scope: MissionScope,
  consultationId: UUID,
  read: ReadResult,
): ConsultationRecord {
  const slice = read.slice;
  if (
    read.scope.ownerId !== scope.ownerId ||
    read.scope.campaignId !== scope.campaignId ||
    read.scope.operationId !== scope.operationId ||
    read.scope.missionId !== scope.missionId
  ) {
    refuse('conflict');
  }
  if (
    !Number.isInteger(slice.offset) ||
    !Number.isInteger(slice.actualLength) ||
    slice.offset < 0 ||
    slice.actualLength <= 0 ||
    slice.offset + slice.actualLength > slice.totalLength
  ) {
    refuse('limit-exceeded');
  }
  if (sha256Utf8(slice.text) !== read.sliceSha256) {
    refuse('conflict');
  }
  return {
    consultationId,
    scope: read.scope,
    handle: read.descriptor.handle,
    projectionId: slice.projectionId,
    offset: slice.offset,
    actualLength: slice.actualLength,
    sliceSha256: read.sliceSha256,
    capturedGrantTuples: read.capturedGrantTuples as readonly GrantTuple[],
  };
}

export type ConsultationRowFields = Readonly<{
  scopeCanonical: string;
  handleCanonical: string;
  projectionId: string;
  offset: number;
  actualLength: number;
  sliceSha256: string;
  grantsCanonical: string;
}>;

export function assertConsultationRowExact(existing: ConsultationRowFields, expected: ConsultationRowFields): void {
  if (
    existing.scopeCanonical !== expected.scopeCanonical ||
    existing.handleCanonical !== expected.handleCanonical ||
    existing.projectionId !== expected.projectionId ||
    existing.offset !== expected.offset ||
    existing.actualLength !== expected.actualLength ||
    existing.sliceSha256 !== expected.sliceSha256 ||
    existing.grantsCanonical !== expected.grantsCanonical
  ) {
    refuse('conflict');
  }
}

export type SealEvidenceRow = Readonly<{
  stageId: string;
  id: string;
  digest: string;
  fence: number;
  bodyRefId: string;
  bodyDigest: string;
}>;

/**
 * Result storage requires real seal evidence: the persisted seal row for the operation's stage
 * must carry the exact seal ID/digest and bind the exact retained body ID/digest.
 */
export function assertResultSealEvidence(
  seal: SealEvidenceRow | null,
  expected: Readonly<{
    stageId: string;
    fence: number;
    sealId: string;
    sealDigest: string;
    bodyId: string;
    bodyDigest: string;
  }>,
): void {
  if (seal === null) {
    refuse('not-eligible');
  }
  if (
    seal.stageId !== expected.stageId ||
    seal.id !== expected.sealId ||
    seal.digest !== expected.sealDigest ||
    seal.fence !== expected.fence ||
    seal.bodyRefId !== expected.bodyId ||
    seal.bodyDigest !== expected.bodyDigest
  ) {
    refuse('conflict');
  }
}

/** Phase gates: no arbitrary phase setter; only these transitions exist. */
const ALLOWED_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  admitting: ['running', 'terminated'],
  running: ['result-ready', 'terminated'],
  'result-ready': ['published', 'terminated'],
  published: [],
  terminated: [],
};

export function assertPhaseTransition(from: string, to: string): void {
  if (!(ALLOWED_TRANSITIONS[from] ?? []).includes(to)) {
    refuse('not-eligible');
  }
}

/** Publication replay: the committed scene row must carry the exact result and prepared refs. */
export function assertSceneReplayExact(
  scene: Readonly<{ resultRef: string; resultDigest: string; preparedRef: string; preparedDigest: string }>,
  request: Readonly<{ resultId: string; resultDigest: string; preparedId: string; preparedDigest: string }>,
): void {
  if (
    scene.resultRef !== request.resultId ||
    scene.resultDigest !== request.resultDigest ||
    scene.preparedRef !== request.preparedId ||
    scene.preparedDigest !== request.preparedDigest
  ) {
    refuse('conflict');
  }
}
