import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type {
  AccountId,
  ClientKey,
  GrantTuple,
  KnowledgeView,
  MissionScope,
  Sha256,
  UUID,
} from '@offscreen/library/contracts';
import type {
  OpeningBinding,
  OperationReservation,
  ReferenceBinding,
} from '@offscreen/library/server';
import { LibraryError } from '@offscreen/library/server';
import {
  FIXTURE_MAX_CAMPAIGNS,
  FIXTURE_MAX_CONSULTATIONS_PER_OPERATION,
  FIXTURE_MAX_INVOCATIONS_PER_OPERATION,
  FIXTURE_MAX_OPENINGS,
  FIXTURE_MAX_OPERATIONS,
  FIXTURE_MAX_OWNERS,
  FIXTURE_MAX_PERMISSIONS_PER_OWNER,
  FIXTURE_MAX_REFERENCES,
  FIXTURE_RESERVE_CAMPAIGN_BYTES,
  FIXTURE_RESERVE_INTENT_BYTES,
  FIXTURE_RESERVE_OPERATION_GROUP_BYTES,
  FIXTURE_RESERVE_OWNER_BYTES,
  FIXTURE_RESERVE_PERMISSION_BYTES,
} from './schema.js';

type SqlRow = Record<string, unknown>;

type AllocationCounters = Readonly<{
  ownerReservedCount: number;
  openingReservedCount: number;
  referenceReservedCount: number;
  operationReservedCount: number;
  campaignReservedCount: number;
  usedBytes: bigint;
  maxBytes: bigint;
}>;

export type FixtureOwnerRow = Readonly<{
  id: AccountId;
  enabled: boolean;
  epoch: number;
}>;

export type FixtureIntentRow = Readonly<{
  id: UUID;
  ownerId: AccountId;
  clientKey: ClientKey;
  kind: 'opening' | 'reference' | 'author' | 'continuation';
  state: 'reserved' | 'admitted' | 'terminated';
  originalRequest: string;
  requestDigest: Sha256;
  reservedOperationId: UUID | null;
  reservedCampaignId: UUID | null;
  sourceCapture: string;
  issuerCapture: string;
  originalOperationGroupBytes: bigint | null;
}>;

export type FixtureOperationRow = Readonly<{
  id: UUID;
  campaignId: UUID;
  ownerId: AccountId;
  sceneId: UUID;
  baseView: string;
  grantVector: string;
  budgetId: UUID;
  phase: 'admitting' | 'running' | 'result-ready' | 'published' | 'terminated';
  resultBindingDigest: Sha256 | null;
  intentId: UUID;
}>;

export type FixtureCampaignRow = Readonly<{
  id: UUID;
  ownerId: AccountId;
  genesisView: string;
  currentView: string;
  publishedSceneId: UUID | null;
  activeOperationId: UUID | null;
}>;

async function queryRows(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow[]> {
  const result = await tx.execute(statement as never);
  return result.rows as SqlRow[];
}

async function queryOne(tx: Transaction, statement: ReturnType<typeof sql>): Promise<SqlRow | null> {
  const rows = await queryRows(tx, statement);
  return rows[0] ?? null;
}

async function exec(tx: Transaction, statement: ReturnType<typeof sql>): Promise<void> {
  await tx.execute(statement as never);
}

function fail(code: 'not-found' | 'conflict' | 'not-eligible' | 'limit-exceeded' | 'corrupt'): never {
  throw new LibraryError(code);
}

export async function lockFixtureAllocationGate(tx: Transaction): Promise<AllocationCounters> {
  const row = await queryOne(
    tx,
    sql`SELECT id, max_bytes, used_bytes, owner_reserved_count, opening_reserved_count,
               reference_reserved_count, operation_reserved_count, campaign_reserved_count
        FROM fixture_allocation WHERE id = 1 FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return {
    ownerReservedCount: Number(row.owner_reserved_count),
    openingReservedCount: Number(row.opening_reserved_count),
    referenceReservedCount: Number(row.reference_reserved_count),
    operationReservedCount: Number(row.operation_reserved_count),
    campaignReservedCount: Number(row.campaign_reserved_count),
    usedBytes: BigInt(String(row.used_bytes)),
    maxBytes: BigInt(String(row.max_bytes)),
  };
}

async function applyAllocationCharge(
  tx: Transaction,
  prospectiveBytes: number,
  deltas: Readonly<{
    owner?: number;
    opening?: number;
    reference?: number;
    operation?: number;
    campaign?: number;
  }>,
): Promise<void> {
  const gate = await lockFixtureAllocationGate(tx);
  const nextUsed = gate.usedBytes + BigInt(prospectiveBytes);
  if (nextUsed > gate.maxBytes) {
    fail('limit-exceeded');
  }
  const owner = gate.ownerReservedCount + (deltas.owner ?? 0);
  const opening = gate.openingReservedCount + (deltas.opening ?? 0);
  const reference = gate.referenceReservedCount + (deltas.reference ?? 0);
  const operation = gate.operationReservedCount + (deltas.operation ?? 0);
  const campaign = gate.campaignReservedCount + (deltas.campaign ?? 0);
  if (owner > FIXTURE_MAX_OWNERS) {
    fail('limit-exceeded');
  }
  if (opening > FIXTURE_MAX_OPENINGS) {
    fail('limit-exceeded');
  }
  if (reference > FIXTURE_MAX_REFERENCES) {
    fail('limit-exceeded');
  }
  if (operation > FIXTURE_MAX_OPERATIONS) {
    fail('limit-exceeded');
  }
  if (campaign > FIXTURE_MAX_CAMPAIGNS) {
    fail('limit-exceeded');
  }
  await exec(tx, sql`
    UPDATE fixture_allocation
    SET used_bytes = ${nextUsed.toString()}::bigint,
        owner_reserved_count = ${owner},
        opening_reserved_count = ${opening},
        reference_reserved_count = ${reference},
        operation_reserved_count = ${operation},
        campaign_reserved_count = ${campaign}
    WHERE id = 1
  `);
}

export async function lockFixtureOwnerForShare(tx: Transaction, ownerId: AccountId): Promise<FixtureOwnerRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, enabled, epoch FROM fixture_owner WHERE id = ${ownerId} FOR SHARE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return {
    id: row.id as AccountId,
    enabled: Boolean(row.enabled),
    epoch: Number(row.epoch),
  };
}

export async function lockFixtureOwnerForUpdate(tx: Transaction, ownerId: AccountId): Promise<FixtureOwnerRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, enabled, epoch FROM fixture_owner WHERE id = ${ownerId} FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return {
    id: row.id as AccountId,
    enabled: Boolean(row.enabled),
    epoch: Number(row.epoch),
  };
}

function assertOwnerEnabled(owner: FixtureOwnerRow): void {
  if (!owner.enabled) {
    fail('not-eligible');
  }
}

export async function createFixtureOwner(tx: Transaction, ownerId: AccountId): Promise<FixtureOwnerRow> {
  await lockFixtureAllocationGate(tx);
  const existing = await queryOne(tx, sql`SELECT id, enabled, epoch FROM fixture_owner WHERE id = ${ownerId}`);
  if (existing !== null) {
    return {
      id: existing.id as AccountId,
      enabled: Boolean(existing.enabled),
      epoch: Number(existing.epoch),
    };
  }
  await applyAllocationCharge(tx, FIXTURE_RESERVE_OWNER_BYTES, { owner: 1 });
  await exec(tx, sql`
    INSERT INTO fixture_owner (id, enabled, epoch) VALUES (${ownerId}, true, 0)
  `);
  return { id: ownerId, enabled: true, epoch: 0 };
}

export type CreatePublisherPermissionInput = Readonly<{
  permissionId: UUID;
  ownerId: AccountId;
  collectionId: UUID;
  reservedCollectionId?: UUID;
  purpose: 'author' | 'attach';
  epoch?: number;
}>;

export async function createFixturePublisherPermission(
  tx: Transaction,
  input: CreatePublisherPermissionInput,
): Promise<ReferenceBinding['permission']> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const countRow = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_publisher_permission WHERE owner_id = ${input.ownerId}`,
  );
  const count = Number(countRow?.count ?? 0);
  if (count >= FIXTURE_MAX_PERMISSIONS_PER_OWNER) {
    fail('limit-exceeded');
  }
  await applyAllocationCharge(tx, FIXTURE_RESERVE_PERMISSION_BYTES, {});
  await exec(tx, sql`
    INSERT INTO fixture_publisher_permission (id, owner_id, collection_id, reserved_collection_id, purpose, epoch)
    VALUES (
      ${input.permissionId},
      ${input.ownerId},
      ${input.collectionId},
      ${input.reservedCollectionId ?? null},
      ${input.purpose},
      ${input.epoch ?? 0}
    )
  `);
  return {
    permissionId: input.permissionId,
    epoch: input.epoch ?? 0,
    ownerId: input.ownerId,
    libraryId: input.collectionId,
    purpose: 'world',
  };
}

export async function disableFixtureOwner(
  tx: Transaction,
  ownerId: AccountId,
  expectedEpoch: number,
): Promise<{ ownerId: AccountId; epoch: number; enabled: false }> {
  const owner = await lockFixtureOwnerForUpdate(tx, ownerId);
  if (owner.epoch !== expectedEpoch) {
    fail('conflict');
  }
  await exec(tx, sql`
    UPDATE fixture_owner SET enabled = false, epoch = ${expectedEpoch + 1} WHERE id = ${ownerId}
  `);
  return { ownerId, epoch: expectedEpoch + 1, enabled: false };
}

async function loadIntentByOwnerKey(
  tx: Transaction,
  ownerId: AccountId,
  clientKey: ClientKey,
): Promise<FixtureIntentRow | null> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, client_key, kind, state, original_request, request_digest,
               reserved_operation_id, reserved_campaign_id, source_capture, issuer_capture,
               original_operation_group_bytes
        FROM fixture_intent
        WHERE owner_id = ${ownerId} AND client_key = ${clientKey}
        FOR UPDATE`,
  );
  if (row === null) {
    return null;
  }
  return mapIntentRow(row);
}

function mapIntentRow(row: SqlRow): FixtureIntentRow {
  return {
    id: row.id as UUID,
    ownerId: row.owner_id as AccountId,
    clientKey: row.client_key as ClientKey,
    kind: row.kind as FixtureIntentRow['kind'],
    state: row.state as FixtureIntentRow['state'],
    originalRequest: String(row.original_request),
    requestDigest: row.request_digest as Sha256,
    reservedOperationId: (row.reserved_operation_id as UUID | null) ?? null,
    reservedCampaignId: (row.reserved_campaign_id as UUID | null) ?? null,
    sourceCapture: String(row.source_capture),
    issuerCapture: String(row.issuer_capture),
    originalOperationGroupBytes:
      row.original_operation_group_bytes === null || row.original_operation_group_bytes === undefined
        ? null
        : BigInt(String(row.original_operation_group_bytes)),
  };
}

function assertIntentReplay(existing: FixtureIntentRow, requestCanonical: string, requestDigest: Sha256): void {
  if (existing.originalRequest !== requestCanonical || existing.requestDigest !== requestDigest) {
    fail('conflict');
  }
}

type IntentReserveCommon = Readonly<{
  ownerId: AccountId;
  clientKey: ClientKey;
  intentId: UUID;
  requestCanonical: string;
  requestDigest: Sha256;
  sourceCapture: string;
  issuerCapture: string;
}>;

export type ReserveOpeningIntentInput = IntentReserveCommon &
  Readonly<{
    reservedCampaignId: UUID;
    reservedOperationId: UUID;
    operationGroupBytes?: bigint;
  }>;

export async function reserveOpeningIntent(
  tx: Transaction,
  input: ReserveOpeningIntentInput,
): Promise<FixtureIntentRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const existing = await loadIntentByOwnerKey(tx, input.ownerId, input.clientKey);
  if (existing !== null) {
    assertIntentReplay(existing, input.requestCanonical, input.requestDigest);
    return existing;
  }
  const groupBytes = input.operationGroupBytes ?? BigInt(FIXTURE_RESERVE_OPERATION_GROUP_BYTES);
  const prospective =
    FIXTURE_RESERVE_INTENT_BYTES + FIXTURE_RESERVE_CAMPAIGN_BYTES + FIXTURE_RESERVE_OPERATION_GROUP_BYTES;
  await applyAllocationCharge(tx, prospective, {
    opening: 1,
    campaign: 1,
    operation: 1,
  });
  await exec(tx, sql`
    INSERT INTO fixture_intent (
      id, owner_id, client_key, kind, state, original_request, request_digest,
      reserved_operation_id, reserved_campaign_id, source_capture, issuer_capture,
      original_operation_group_bytes
    ) VALUES (
      ${input.intentId},
      ${input.ownerId},
      ${input.clientKey},
      'opening',
      'reserved',
      ${input.requestCanonical},
      ${input.requestDigest},
      ${input.reservedOperationId},
      ${input.reservedCampaignId},
      ${input.sourceCapture},
      ${input.issuerCapture},
      ${groupBytes.toString()}::bigint
    )
  `);
  return {
    id: input.intentId,
    ownerId: input.ownerId,
    clientKey: input.clientKey,
    kind: 'opening',
    state: 'reserved',
    originalRequest: input.requestCanonical,
    requestDigest: input.requestDigest,
    reservedOperationId: input.reservedOperationId,
    reservedCampaignId: input.reservedCampaignId,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: groupBytes,
  };
}

export type ReserveReferenceIntentInput = IntentReserveCommon &
  Readonly<{
    authorClientKey?: ClientKey;
    expectedPredecessorDigest?: Sha256 | null;
  }>;

export async function reserveReferenceIntent(
  tx: Transaction,
  input: ReserveReferenceIntentInput,
): Promise<FixtureIntentRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const existing = await loadIntentByOwnerKey(tx, input.ownerId, input.clientKey);
  if (existing !== null) {
    assertIntentReplay(existing, input.requestCanonical, input.requestDigest);
    return existing;
  }
  await applyAllocationCharge(tx, FIXTURE_RESERVE_INTENT_BYTES, {
    reference: 1,
  });
  await exec(tx, sql`
    INSERT INTO fixture_intent (
      id, owner_id, client_key, kind, state, original_request, request_digest,
      source_capture, issuer_capture, author_client_key, expected_predecessor_digest
    ) VALUES (
      ${input.intentId},
      ${input.ownerId},
      ${input.clientKey},
      'reference',
      'reserved',
      ${input.requestCanonical},
      ${input.requestDigest},
      ${input.sourceCapture},
      ${input.issuerCapture},
      ${input.authorClientKey ?? null},
      ${input.expectedPredecessorDigest ?? null}
    )
  `);
  return {
    id: input.intentId,
    ownerId: input.ownerId,
    clientKey: input.clientKey,
    kind: 'reference',
    state: 'reserved',
    originalRequest: input.requestCanonical,
    requestDigest: input.requestDigest,
    reservedOperationId: null,
    reservedCampaignId: null,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: null,
  };
}

export type ReserveContinuationIntentInput = IntentReserveCommon &
  Readonly<{
    reservedOperationId: UUID;
    operationGroupBytes?: bigint;
  }>;

export async function reserveContinuationIntent(
  tx: Transaction,
  input: ReserveContinuationIntentInput,
): Promise<FixtureIntentRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const existing = await loadIntentByOwnerKey(tx, input.ownerId, input.clientKey);
  if (existing !== null) {
    assertIntentReplay(existing, input.requestCanonical, input.requestDigest);
    return existing;
  }
  const groupBytes = input.operationGroupBytes ?? BigInt(FIXTURE_RESERVE_OPERATION_GROUP_BYTES);
  await applyAllocationCharge(tx, FIXTURE_RESERVE_OPERATION_GROUP_BYTES, { operation: 1 });
  await exec(tx, sql`
    INSERT INTO fixture_intent (
      id, owner_id, client_key, kind, state, original_request, request_digest,
      reserved_operation_id, source_capture, issuer_capture, original_operation_group_bytes
    ) VALUES (
      ${input.intentId},
      ${input.ownerId},
      ${input.clientKey},
      'continuation',
      'reserved',
      ${input.requestCanonical},
      ${input.requestDigest},
      ${input.reservedOperationId},
      ${input.sourceCapture},
      ${input.issuerCapture},
      ${groupBytes.toString()}::bigint
    )
  `);
  return {
    id: input.intentId,
    ownerId: input.ownerId,
    clientKey: input.clientKey,
    kind: 'continuation',
    state: 'reserved',
    originalRequest: input.requestCanonical,
    requestDigest: input.requestDigest,
    reservedOperationId: input.reservedOperationId,
    reservedCampaignId: null,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: groupBytes,
  };
}

export type AdmitOpeningOperationInput = Readonly<{
  ownerId: AccountId;
  intentId: UUID;
  campaignId: UUID;
  operationId: UUID;
  sceneId: UUID;
  missionId: UUID;
  budgetId: UUID;
  operationReservationCanonical: string;
  grantVectorCanonical: string;
  genesisViewCanonical: string;
  currentViewCanonical: string;
}>;

export async function admitOpeningOperation(
  tx: Transaction,
  input: AdmitOpeningOperationInput,
): Promise<FixtureOperationRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const intent = await queryOne(
    tx,
    sql`SELECT id, owner_id, reserved_campaign_id, original_operation_group_bytes, state
        FROM fixture_intent WHERE id = ${input.intentId} FOR UPDATE`,
  );
  if (intent === null || intent.owner_id !== input.ownerId) {
    fail('not-found');
  }
  if (String(intent.state) !== 'reserved' && String(intent.state) !== 'admitted') {
    fail('not-eligible');
  }
  const existingOp = await queryOne(
    tx,
    sql`SELECT id, phase, base_view, grant_vector, budget_id, scene_id, campaign_id, owner_id,
               intent_id, result_binding_digest
        FROM fixture_operation WHERE id = ${input.operationId} FOR UPDATE`,
  );
  if (existingOp !== null) {
    if (
      String(existingOp.base_view) !== input.operationReservationCanonical ||
      String(existingOp.grant_vector) !== input.grantVectorCanonical
    ) {
      fail('conflict');
    }
    return mapOperationRow(existingOp);
  }
  await exec(tx, sql`
    INSERT INTO fixture_campaign (id, owner_id, genesis_view, current_view, active_operation_id)
    VALUES (
      ${input.campaignId},
      ${input.ownerId},
      ${input.genesisViewCanonical},
      ${input.currentViewCanonical},
      ${input.operationId}
    )
    ON CONFLICT (id) DO NOTHING
  `);
  await exec(tx, sql`
    INSERT INTO fixture_operation (
      id, campaign_id, owner_id, scene_id, base_view, grant_vector, budget_id, phase, intent_id
    ) VALUES (
      ${input.operationId},
      ${input.campaignId},
      ${input.ownerId},
      ${input.sceneId},
      ${input.operationReservationCanonical},
      ${input.grantVectorCanonical},
      ${input.budgetId},
      'admitting',
      ${input.intentId}
    )
  `);
  await exec(tx, sql`
    UPDATE fixture_intent SET state = 'admitted' WHERE id = ${input.intentId}
  `);
  await exec(tx, sql`
    UPDATE fixture_campaign SET active_operation_id = ${input.operationId}
    WHERE id = ${input.campaignId} AND owner_id = ${input.ownerId}
  `);
  return {
    id: input.operationId,
    campaignId: input.campaignId,
    ownerId: input.ownerId,
    sceneId: input.sceneId,
    baseView: input.operationReservationCanonical,
    grantVector: input.grantVectorCanonical,
    budgetId: input.budgetId,
    phase: 'admitting',
    resultBindingDigest: null,
    intentId: input.intentId,
  };
}

export type AdmitContinuationOperationInput = Readonly<{
  ownerId: AccountId;
  campaignId: UUID;
  intentId: UUID;
  operationId: UUID;
  sceneId: UUID;
  budgetId: UUID;
  operationReservationCanonical: string;
  grantVectorCanonical: string;
  baseViewCanonical: string;
}>;

export async function admitContinuationOperation(
  tx: Transaction,
  input: AdmitContinuationOperationInput,
): Promise<FixtureOperationRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  await queryOne(
    tx,
    sql`SELECT id FROM fixture_campaign WHERE id = ${input.campaignId} AND owner_id = ${input.ownerId} FOR UPDATE`,
  ) ?? fail('not-found');
  const intent = await queryOne(
    tx,
    sql`SELECT id, owner_id, kind, original_operation_group_bytes, state FROM fixture_intent
        WHERE id = ${input.intentId} FOR UPDATE`,
  );
  if (intent === null || intent.owner_id !== input.ownerId || String(intent.kind) !== 'continuation') {
    fail('not-found');
  }
  const existingOp = await queryOne(
    tx,
    sql`SELECT id, phase, base_view, grant_vector, budget_id, scene_id, campaign_id, owner_id,
               result_binding_digest, intent_id
        FROM fixture_operation WHERE id = ${input.operationId} FOR UPDATE`,
  );
  if (existingOp !== null) {
    if (
      String(existingOp.base_view) !== input.operationReservationCanonical ||
      String(existingOp.grant_vector) !== input.grantVectorCanonical
    ) {
      fail('conflict');
    }
    return mapOperationRow(existingOp);
  }
  await exec(tx, sql`
    INSERT INTO fixture_operation (
      id, campaign_id, owner_id, scene_id, base_view, grant_vector, budget_id, phase, intent_id
    ) VALUES (
      ${input.operationId},
      ${input.campaignId},
      ${input.ownerId},
      ${input.sceneId},
      ${input.operationReservationCanonical},
      ${input.grantVectorCanonical},
      ${input.budgetId},
      'admitting',
      ${input.intentId}
    )
  `);
  await exec(tx, sql`
    UPDATE fixture_campaign
    SET active_operation_id = ${input.operationId}, current_view = ${input.baseViewCanonical}
    WHERE id = ${input.campaignId} AND owner_id = ${input.ownerId}
  `);
  await exec(tx, sql`
    UPDATE fixture_intent SET state = 'admitted' WHERE id = ${input.intentId}
  `);
  return {
    id: input.operationId,
    campaignId: input.campaignId,
    ownerId: input.ownerId,
    sceneId: input.sceneId,
    baseView: input.operationReservationCanonical,
    grantVector: input.grantVectorCanonical,
    budgetId: input.budgetId,
    phase: 'admitting',
    resultBindingDigest: null,
    intentId: input.intentId,
  };
}

function mapOperationRow(row: SqlRow): FixtureOperationRow {
  return {
    id: row.id as UUID,
    campaignId: row.campaign_id as UUID,
    ownerId: row.owner_id as AccountId,
    sceneId: row.scene_id as UUID,
    baseView: String(row.base_view),
    grantVector: String(row.grant_vector),
    budgetId: row.budget_id as UUID,
    phase: row.phase as FixtureOperationRow['phase'],
    resultBindingDigest: (row.result_binding_digest as Sha256 | null) ?? null,
    intentId: row.intent_id as UUID,
  };
}

export async function loadFixtureIntentForUpdate(
  tx: Transaction,
  intentId: UUID,
): Promise<FixtureIntentRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, client_key, kind, state, original_request, request_digest,
               reserved_operation_id, reserved_campaign_id, source_capture, issuer_capture,
               original_operation_group_bytes
        FROM fixture_intent WHERE id = ${intentId} FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return mapIntentRow(row);
}

export async function loadFixtureOperationForUpdate(
  tx: Transaction,
  operationId: UUID,
): Promise<FixtureOperationRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, campaign_id, owner_id, scene_id, base_view, grant_vector, budget_id, phase,
               result_binding_digest, intent_id
        FROM fixture_operation WHERE id = ${operationId} FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return mapOperationRow(row);
}

export async function loadFixtureCampaignForShare(
  tx: Transaction,
  campaignId: UUID,
  ownerId: AccountId,
): Promise<FixtureCampaignRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, genesis_view, current_view, published_scene_id, active_operation_id
        FROM fixture_campaign WHERE id = ${campaignId} AND owner_id = ${ownerId} FOR SHARE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return {
    id: row.id as UUID,
    ownerId: row.owner_id as AccountId,
    genesisView: String(row.genesis_view),
    currentView: String(row.current_view),
    publishedSceneId: (row.published_scene_id as UUID | null) ?? null,
    activeOperationId: (row.active_operation_id as UUID | null) ?? null,
  };
}

export async function assertFixtureInvocationCapacity(tx: Transaction, operationId: UUID): Promise<void> {
  await lockFixtureAllocationGate(tx);
  const row = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_invocation WHERE operation_id = ${operationId}`,
  );
  const count = Number(row?.count ?? 0);
  if (count >= FIXTURE_MAX_INVOCATIONS_PER_OPERATION) {
    fail('limit-exceeded');
  }
}

export async function assertFixtureConsultationCapacity(tx: Transaction, operationId: UUID): Promise<void> {
  await lockFixtureAllocationGate(tx);
  const row = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_consultation WHERE operation_id = ${operationId}`,
  );
  const count = Number(row?.count ?? 0);
  if (count >= FIXTURE_MAX_CONSULTATIONS_PER_OPERATION) {
    fail('limit-exceeded');
  }
}

export type OpeningSourceCapture = Readonly<{
  reservation: OperationReservation;
  entries: OpeningBinding['entries'];
  attachments: OpeningBinding['attachments'];
}>;

export type ReferenceSourceCapture = Readonly<{
  reservation: Readonly<{
    budgetId: UUID;
    libraryId: UUID;
    namespace: ReferenceBinding['namespace'];
    purpose: ReferenceBinding['purpose'];
    predecessor: ReferenceBinding['predecessor'];
    rootId: UUID;
    releaseId: UUID;
    label: string;
    permission: ReferenceBinding['permission'];
  }>;
  entries: ReferenceBinding['entries'];
}>;

export type ContinuationSourceCapture = Readonly<{
  reservation: OperationReservation;
  view: KnowledgeView;
  grants: readonly GrantTuple[];
  scope: MissionScope;
}>;

export function parseJsonCapture<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    fail('corrupt');
  }
}

/** Negative discriminator: missing-row refusal uses fail('not-found'); replay uses assertIntentReplay without counter change. */
export const fixtureAdmissionNegative = {
  missingRow: 'not-found' as const,
  replayMismatch: 'conflict' as const,
};