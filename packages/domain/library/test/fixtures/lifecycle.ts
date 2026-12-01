import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  AccountId,
  KnowledgeView,
  MissionScope,
  UUID,
} from '@offscreen/library/contracts';
import { parseMissionScope } from '@offscreen/library/contracts';
import type { AuthorityPort, createLibraryService } from '@offscreen/library/server';
import { LibraryError } from '@offscreen/library/server';
import {
  assertOperationBoundToIntent,
  insertAdmittingOperation,
  assertFixtureUpdateFits,
  loadFixtureIntentForUpdate,
  loadFixtureOperationForUpdate,
  lockFixtureAllocationGate,
  lockFixtureOwnerForShare,
  mapOperationRow,
  OPERATION_COLUMNS_SQL,
  parseJsonCapture,
  type ContinuationSourceCapture,
  type FixtureOperationRow,
  type OpeningSourceCapture,
} from './admission.js';
import type { FixtureIntentRow } from './admission.js';
import { assertFixtureRowFits } from './row-accounting.js';
import { canonicalKnowledgeViewText } from './canonical.js';
import {
  assertAdmissionReplayExact,
  assertContinuationViewEquality,
  assertNoOtherActiveOperation,
  assertPhaseTransition,
  assertReplayableAdmittedPhase,
  assertRetainedStageForScope,
  type RetainedStage,
} from './lifecycle-checks.js';

type SqlRow = Record<string, unknown>;
export type FixtureLibraryService = ReturnType<typeof createLibraryService>;
type PreparedOpening = Parameters<FixtureLibraryService['publication']['verifyOpening']>[2];
type PreparedReference = Parameters<FixtureLibraryService['reference']['admitReference']>[2];

function fail(code: 'not-found' | 'conflict' | 'not-eligible' | 'corrupt'): never {
  throw new LibraryError(code);
}

async function queryOne(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow | null> {
  const result = await tx.execute(statement as never);
  return (result.rows as SqlRow[])[0] ?? null;
}

async function exec(tx: Transaction, statement: ReturnType<typeof sql>): Promise<void> {
  await tx.execute(statement as never);
}

/** The actual retained stage written by the real service.publication.reserveCapacity. */
export async function readRetainedStage(tx: Transaction, operationId: UUID): Promise<RetainedStage | null> {
  const row = await queryOne(
    tx,
    sql`SELECT id, operation_id, mission_id, fence, state FROM library_stage WHERE operation_id = ${operationId}`,
  );
  if (row === null) {
    return null;
  }
  return {
    id: String(row.id),
    operationId: String(row.operation_id),
    missionId: String(row.mission_id),
    fence: Number(row.fence),
    state: String(row.state),
  };
}

export type FixtureAdmissionReceipt = Readonly<{
  operation: FixtureOperationRow;
  stage: RetainedStage;
  replay: boolean;
}>;

function identityOf(row: FixtureOperationRow): Parameters<typeof assertAdmissionReplayExact>[0] {
  return {
    id: row.id,
    campaignId: row.campaignId,
    ownerId: row.ownerId,
    sceneId: row.sceneId,
    reservedMissionId: row.reservedMissionId,
    budgetId: row.budgetId,
    intentId: row.intentId,
    baseViewCanonical: row.baseViewCanonical,
    grantVector: row.grantVector,
  };
}

async function activateRunning(
  tx: Transaction,
  operation: FixtureOperationRow,
  intent: FixtureIntentRow,
): Promise<void> {
  assertPhaseTransition('admitting', 'running');
  await assertFixtureUpdateFits(tx, 'fixture_operation', { id: operation.id }, { phase: 'running' });
  await exec(tx, sql`UPDATE fixture_operation SET phase = 'running' WHERE id = ${operation.id} AND phase = 'admitting'`);
  await assertFixtureUpdateFits(tx, 'fixture_intent', { id: intent.id }, { state: 'admitted' });
  await exec(tx, sql`UPDATE fixture_intent SET state = 'admitted' WHERE id = ${intent.id}`);
}

async function replayReceipt(
  tx: Transaction,
  existing: FixtureOperationRow,
  expected: FixtureOperationRow,
  intent: FixtureIntentRow,
  scope: MissionScope,
): Promise<FixtureAdmissionReceipt> {
  assertAdmissionReplayExact(identityOf(existing), identityOf(expected));
  assertOperationBoundToIntent(existing, intent);
  assertReplayableAdmittedPhase(existing.phase, intent.state);
  const stage = assertRetainedStageForScopeAnyState(await readRetainedStage(tx, existing.id), scope);
  return { operation: existing, stage, replay: true };
}

/** Replay returns the existing stage whatever its later state (no stage/fence reset). */
function assertRetainedStageForScopeAnyState(stage: RetainedStage | null, scope: MissionScope): RetainedStage {
  if (stage === null) {
    return fail('not-found');
  }
  if (stage.operationId !== scope.operationId || stage.missionId !== scope.missionId) {
    fail('corrupt');
  }
  return stage;
}

function expectedRow(
  op: Readonly<{
    scope: MissionScope;
    sceneId: UUID;
    budgetId: UUID;
    intentId: UUID;
    viewCanonical: string;
    grantVector: string;
  }>,
): FixtureOperationRow {
  return {
    id: op.scope.operationId,
    campaignId: op.scope.campaignId,
    ownerId: op.scope.ownerId,
    sceneId: op.sceneId,
    reservedMissionId: op.scope.missionId,
    baseViewCanonical: op.viewCanonical,
    grantVector: op.grantVector,
    budgetId: op.budgetId,
    intentId: op.intentId,
  } as FixtureOperationRow;
}

export type AdmitFixtureOpeningInput = Readonly<{
  ownerId: AccountId;
  intentId: UUID;
  prepared: PreparedOpening;
}>;

/**
 * Opening admission in ONE managed caller transaction. Order: allocation gate, owner, intent,
 * then the real service.publication.verifyOpening (which takes issuer authority) BEFORE any
 * insert; campaign and operation use the returned verified view and the original reserved
 * identities; candidate active slot and admitting operation are written, the real
 * service.publication.reserveCapacity runs in the same tx, then the operation becomes running
 * and the intent admitted. The caller commits; invocation issuance is a later transaction.
 */
export async function admitFixtureOpening(
  tx: Transaction,
  service: FixtureLibraryService,
  input: AdmitFixtureOpeningInput,
): Promise<FixtureAdmissionReceipt> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const intent = await loadFixtureIntentForUpdate(tx, input.intentId);
  if (intent.ownerId !== input.ownerId || intent.kind !== 'opening') {
    fail('not-found');
  }
  if (intent.state === 'terminated') {
    fail('not-eligible');
  }
  if (intent.reservedOperationId === null || intent.reservedCampaignId === null) {
    fail('corrupt');
  }
  const capture = parseJsonCapture<OpeningSourceCapture>(intent.sourceCapture);
  const reservation = capture.reservation;
  if (reservation.base.kind !== 'opening') {
    fail('corrupt');
  }
  const scope = parseMissionScope(reservation.scope);
  if (
    scope.ownerId !== input.ownerId ||
    scope.operationId !== intent.reservedOperationId ||
    scope.campaignId !== intent.reservedCampaignId
  ) {
    fail('corrupt');
  }
  const grantVector = JSON.stringify(reservation.base.grants);

  // Real verification (authority lockOpening, exact original charged opening) in this tx.
  const view = await service.publication.verifyOpening(tx, input.intentId, input.prepared);
  const viewCanonical = canonicalKnowledgeViewText(view);
  const expected = expectedRow({
    scope,
    sceneId: reservation.sceneId,
    budgetId: reservation.budgetId,
    intentId: intent.id,
    viewCanonical,
    grantVector,
  });

  const existingRow = await queryOne(
    tx,
    sql`SELECT ${OPERATION_COLUMNS_SQL} FROM fixture_operation WHERE id = ${scope.operationId} FOR UPDATE`,
  );
  if (existingRow !== null) {
    return replayReceipt(tx, mapOperationRow(existingRow), expected, intent, scope);
  }
  if (intent.state !== 'reserved') {
    fail('conflict');
  }

  assertFixtureRowFits('fixture_campaign', {
    id: scope.campaignId, ownerId: scope.ownerId, genesisView: viewCanonical, currentView: viewCanonical,
    publishedSceneId: null, activeOperationId: null,
  });
  await exec(tx, sql`
    INSERT INTO fixture_campaign (id, owner_id, genesis_view, current_view, active_operation_id)
    VALUES (${scope.campaignId}, ${scope.ownerId}, ${viewCanonical}, ${viewCanonical}, NULL)
  `);
  const operation = await insertAdmittingOperation(tx, {
    operationId: scope.operationId,
    campaignId: scope.campaignId,
    ownerId: scope.ownerId,
    sceneId: reservation.sceneId,
    missionId: scope.missionId,
    baseViewCanonical: viewCanonical,
    grantVectorCanonical: grantVector,
    budgetId: reservation.budgetId,
    intentId: intent.id,
  });
  assertOperationBoundToIntent(operation, intent);
  await assertFixtureUpdateFits(
    tx, 'fixture_campaign', { id: scope.campaignId, ownerId: scope.ownerId }, { activeOperationId: scope.operationId },
  );
  await exec(tx, sql`
    UPDATE fixture_campaign SET active_operation_id = ${scope.operationId}
    WHERE id = ${scope.campaignId} AND owner_id = ${scope.ownerId} AND active_operation_id IS NULL
  `);
  await service.publication.reserveCapacity(tx, scope, view);
  await activateRunning(tx, operation, intent);
  const stage = assertRetainedStageForScope(await readRetainedStage(tx, scope.operationId), scope);
  return { operation: { ...operation, phase: 'running' }, stage, replay: false };
}

export type AdmitFixtureContinuationInput = Readonly<{
  ownerId: AccountId;
  campaignId: UUID;
  intentId: UUID;
}>;

/**
 * Continuation admission. The campaign current_view is only compared, never written, here: the
 * actual committed current view must equal the original reserved continuation view.
 */
export async function admitFixtureContinuation(
  tx: Transaction,
  service: FixtureLibraryService,
  input: AdmitFixtureContinuationInput,
): Promise<FixtureAdmissionReceipt> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const campaign = await queryOne(
    tx,
    sql`SELECT id, owner_id, current_view, active_operation_id FROM fixture_campaign
        WHERE id = ${input.campaignId} AND owner_id = ${input.ownerId} FOR UPDATE`,
  );
  if (campaign === null) {
    fail('not-found');
  }
  const intent = await loadFixtureIntentForUpdate(tx, input.intentId);
  if (intent.ownerId !== input.ownerId || intent.kind !== 'continuation' || intent.state === 'terminated') {
    fail('not-found');
  }
  if (intent.reservedOperationId === null) {
    fail('corrupt');
  }
  const capture = parseJsonCapture<ContinuationSourceCapture>(intent.sourceCapture);
  const reservation = capture.reservation;
  if (reservation.base.kind !== 'continuation') {
    fail('corrupt');
  }
  const scope = parseMissionScope(reservation.scope);
  if (
    scope.ownerId !== input.ownerId ||
    scope.campaignId !== input.campaignId ||
    scope.operationId !== intent.reservedOperationId
  ) {
    fail('corrupt');
  }
  const view: KnowledgeView = reservation.base.view;
  const viewCanonical = canonicalKnowledgeViewText(view);
  const grantVector = JSON.stringify(capture.grants ?? reservation.base.grants);
  const expected = expectedRow({
    scope,
    sceneId: reservation.sceneId,
    budgetId: reservation.budgetId,
    intentId: intent.id,
    viewCanonical,
    grantVector,
  });
  const existingRow = await queryOne(
    tx,
    sql`SELECT ${OPERATION_COLUMNS_SQL} FROM fixture_operation WHERE id = ${scope.operationId} FOR UPDATE`,
  );
  if (existingRow !== null) {
    return replayReceipt(tx, mapOperationRow(existingRow), expected, intent, scope);
  }
  if (intent.state !== 'reserved') {
    fail('conflict');
  }
  assertNoOtherActiveOperation((campaign.active_operation_id as string | null) ?? null, scope.operationId);
  if (campaign.active_operation_id !== null) {
    fail('not-eligible');
  }
  assertContinuationViewEquality(String(campaign.current_view), viewCanonical);

  const operation = await insertAdmittingOperation(tx, {
    operationId: scope.operationId,
    campaignId: scope.campaignId,
    ownerId: scope.ownerId,
    sceneId: reservation.sceneId,
    missionId: scope.missionId,
    baseViewCanonical: viewCanonical,
    grantVectorCanonical: grantVector,
    budgetId: reservation.budgetId,
    intentId: intent.id,
  });
  assertOperationBoundToIntent(operation, intent);
  await assertFixtureUpdateFits(
    tx, 'fixture_campaign', { id: scope.campaignId, ownerId: scope.ownerId }, { activeOperationId: scope.operationId },
  );
  await exec(tx, sql`
    UPDATE fixture_campaign SET active_operation_id = ${scope.operationId}
    WHERE id = ${scope.campaignId} AND owner_id = ${scope.ownerId} AND active_operation_id IS NULL
  `);
  await service.publication.reserveCapacity(tx, scope, view);
  await activateRunning(tx, operation, intent);
  const stage = assertRetainedStageForScope(await readRetainedStage(tx, scope.operationId), scope);
  return { operation: { ...operation, phase: 'running' }, stage, replay: false };
}

export type AdmitFixtureReferenceInput = Readonly<{
  ownerId: AccountId;
  intentId: UUID;
  prepared: PreparedReference;
}>;

/**
 * Reference admission through the real service.reference.admitReference in one caller tx. The
 * fixture intent is marked admitted only after that call succeeds; the stored author permission
 * and release binding in the intent capture are never modified.
 */
export async function admitFixtureReference(
  tx: Transaction,
  service: FixtureLibraryService,
  input: AdmitFixtureReferenceInput,
): Promise<Awaited<ReturnType<FixtureLibraryService['reference']['admitReference']>>> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  if (!owner.enabled) {
    fail('not-eligible');
  }
  const intent = await loadFixtureIntentForUpdate(tx, input.intentId);
  if (intent.ownerId !== input.ownerId || intent.kind !== 'reference' || intent.state === 'terminated') {
    fail('not-found');
  }
  const admitted = await service.reference.admitReference(tx, input.intentId, input.prepared);
  if (intent.state === 'reserved') {
    await assertFixtureUpdateFits(tx, 'fixture_intent', { id: intent.id }, { state: 'admitted' });
    await exec(tx, sql`UPDATE fixture_intent SET state = 'admitted' WHERE id = ${intent.id} AND state = 'reserved'`);
  }
  return admitted;
}

/**
 * Explicit terminated transition under the same ordered authority locks (owner, campaign,
 * operation via authority.lockCustody). Releases the matching active slot only; it never
 * restores private stage visibility or eligibility. Replay on an already terminated scope is a no-op.
 */
export async function terminateFixtureOperation(
  tx: Transaction,
  authority: AuthorityPort,
  scope: MissionScope,
): Promise<void> {
  await lockFixtureAllocationGate(tx);
  const custody = await authority.lockCustody(tx, scope);
  if (custody.phase === 'terminated') {
    return;
  }
  const operation = await loadFixtureOperationForUpdate(tx, scope.operationId);
  assertPhaseTransition(operation.phase, 'terminated');
  await assertFixtureUpdateFits(tx, 'fixture_operation', { id: scope.operationId }, { phase: 'terminated' });
  await exec(tx, sql`UPDATE fixture_operation SET phase = 'terminated' WHERE id = ${scope.operationId}`);
  await assertFixtureUpdateFits(
    tx, 'fixture_campaign', { id: scope.campaignId, ownerId: scope.ownerId }, { activeOperationId: null },
  );
  await exec(tx, sql`
    UPDATE fixture_campaign SET active_operation_id = NULL
    WHERE id = ${scope.campaignId} AND owner_id = ${scope.ownerId} AND active_operation_id = ${scope.operationId}
  `);
}
