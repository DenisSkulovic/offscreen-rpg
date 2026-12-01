import { sql } from 'drizzle-orm';
import {
  FIXTURE_COLUMNS,
  assertFixtureProspectiveRowFits,
  assertFixtureRowFits,
} from './row-accounting.js';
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
import { parseGrantTuple, parseMissionScope, parseUuid } from '@offscreen/library/contracts';
import {
  assertFixturePermissionShape,
  assertStoredTextDigest,
  canonicalKnowledgeViewText,
  fixtureSha256Hex,
  readStoredKnowledgeView,
} from './canonical.js';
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
  reservedReferenceReleaseId: UUID | null;
  sourceCapture: string;
  issuerCapture: string;
  originalOperationGroupBytes: bigint | null;
}>;

export type FixtureOperationRow = Readonly<{
  id: UUID;
  campaignId: UUID;
  ownerId: AccountId;
  sceneId: UUID;
  reservedMissionId: UUID;
  /** Actual immutable KnowledgeView, strictly parsed; never OperationReservation JSON. */
  baseView: KnowledgeView;
  baseViewCanonical: string;
  baseViewDigest: Sha256;
  grantVector: string;
  grantVectorDigest: Sha256;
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

/**
 * Reads the ACTUAL current row (by registered key columns) and validates current + changes
 * against the fixture row cap BEFORE the caller's UPDATE. Runs inside the caller's lock scope.
 */
export async function assertFixtureUpdateFits(
  tx: Transaction,
  table: string,
  key: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): Promise<void> {
  const cols = FIXTURE_COLUMNS[table];
  if (cols === undefined) fail('corrupt');
  const byKey = new Map(cols.map((c) => [c[0], c]));
  const conds = Object.entries(key).map(([k, v]) => {
    const spec = byKey.get(k);
    if (spec === undefined) fail('corrupt');
    return sql`${sql.raw(spec[1])} = ${v as never}`;
  });
  const row = await queryOne(
    tx,
    sql`SELECT ${sql.raw(cols.map((c) => c[1]).join(', '))} FROM ${sql.raw(table)} WHERE ${sql.join(conds, sql` AND `)}`,
  );
  if (row === null) fail('not-found');
  const current: Record<string, unknown> = {};
  for (const [k, n] of cols.map((c) => [c[0], c[1]] as const)) current[k] = row[n];
  assertFixtureProspectiveRowFits(table, current, changes);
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

export type AllocationDeltas = Readonly<{
  owner?: number;
  opening?: number;
  reference?: number;
  operation?: number;
  campaign?: number;
}>;

export type AllocationCharge = Readonly<{ bytes: number; deltas: AllocationDeltas }>;

/** Exact prospective charge per allocating kind (PROOF 1.1). Fixed 1776 KiB operation group; no caller size. */
export const FIXTURE_ALLOCATION_CHARGES = {
  owner: { bytes: FIXTURE_RESERVE_OWNER_BYTES, deltas: { owner: 1 } },
  permission: { bytes: FIXTURE_RESERVE_PERMISSION_BYTES, deltas: {} },
  opening: {
    bytes: FIXTURE_RESERVE_INTENT_BYTES + FIXTURE_RESERVE_CAMPAIGN_BYTES + FIXTURE_RESERVE_OPERATION_GROUP_BYTES,
    deltas: { opening: 1, campaign: 1, operation: 1 },
  },
  continuation: {
    bytes: FIXTURE_RESERVE_INTENT_BYTES + FIXTURE_RESERVE_OPERATION_GROUP_BYTES,
    deltas: { operation: 1 },
  },
  reference: { bytes: FIXTURE_RESERVE_INTENT_BYTES, deltas: { reference: 1 } },
} as const satisfies Record<string, AllocationCharge>;

/**
 * Pure monotonic accounting: returns the next counters or throws limit-exceeded. There is no refund
 * path; a failed or losing key keeps its retained charge.
 */
export function chargeAllocation(gate: AllocationCounters, charge: AllocationCharge): AllocationCounters {
  const d = charge.deltas;
  const next: AllocationCounters = {
    ownerReservedCount: gate.ownerReservedCount + (d.owner ?? 0),
    openingReservedCount: gate.openingReservedCount + (d.opening ?? 0),
    referenceReservedCount: gate.referenceReservedCount + (d.reference ?? 0),
    operationReservedCount: gate.operationReservedCount + (d.operation ?? 0),
    campaignReservedCount: gate.campaignReservedCount + (d.campaign ?? 0),
    usedBytes: gate.usedBytes + BigInt(charge.bytes),
    maxBytes: gate.maxBytes,
  };
  if (
    next.usedBytes > next.maxBytes ||
    next.ownerReservedCount > FIXTURE_MAX_OWNERS ||
    next.openingReservedCount > FIXTURE_MAX_OPENINGS ||
    next.referenceReservedCount > FIXTURE_MAX_REFERENCES ||
    next.operationReservedCount > FIXTURE_MAX_OPERATIONS ||
    next.campaignReservedCount > FIXTURE_MAX_CAMPAIGNS
  ) {
    fail('limit-exceeded');
  }
  return next;
}

async function applyAllocationCharge(tx: Transaction, charge: AllocationCharge): Promise<void> {
  const gate = await lockFixtureAllocationGate(tx);
  const next = chargeAllocation(gate, charge);
  const nextUsed = next.usedBytes;
  const owner = next.ownerReservedCount;
  const opening = next.openingReservedCount;
  const reference = next.referenceReservedCount;
  const operation = next.operationReservedCount;
  const campaign = next.campaignReservedCount;
  assertFixtureProspectiveRowFits('fixture_allocation', { id: 1, ...gate }, { ...next });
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
  await applyAllocationCharge(tx, FIXTURE_ALLOCATION_CHARGES.owner);
  assertFixtureRowFits('fixture_owner', { id: ownerId, enabled: true, epoch: 0 });
  await exec(tx, sql`
    INSERT INTO fixture_owner (id, enabled, epoch) VALUES (${ownerId}, true, 0)
  `);
  return { id: ownerId, enabled: true, epoch: 0 };
}

export type CreatePublisherPermissionInput = Readonly<{
  permissionId: UUID;
  ownerId: AccountId;
  /** Exact permission operation. */
  permissionKind: 'author' | 'attach';
  /** Reference purpose, separate from the operation. */
  purpose: 'world' | 'rules';
  /** Exact source collection ID. */
  collectionId: UUID;
  /** Attach only. */
  releaseId?: UUID;
  /** Attach only: exact reserved Story collection ID. */
  reservedCollectionId?: UUID;
  /** Positive; defaults to 1. */
  epoch?: number;
}>;

/** Pure replay comparison of every immutable permission field (epoch/enabled are mutable lifecycle). */
export function assertPermissionReplay(
  row: SqlRow,
  input: CreatePublisherPermissionInput,
  _epoch: number,
): ReferenceBinding['permission'] {
  if (
    row.owner_id !== input.ownerId ||
    row.permission_kind !== input.permissionKind ||
    row.purpose !== input.purpose ||
    row.collection_id !== input.collectionId ||
    (row.release_id ?? null) !== (input.releaseId ?? null) ||
    (row.reserved_collection_id ?? null) !== (input.reservedCollectionId ?? null)
  ) {
    fail('conflict');
  }
  return {
    permissionId: input.permissionId,
    epoch: Number(row.epoch),
    ownerId: input.ownerId,
    libraryId: input.collectionId,
    purpose: input.purpose,
  };
}

export async function createFixturePublisherPermission(
  tx: Transaction,
  input: CreatePublisherPermissionInput,
): Promise<ReferenceBinding['permission']> {
  assertFixturePermissionShape(input);
  const epoch = input.epoch ?? 1;
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const prior = await queryOne(
    tx,
    sql`SELECT id, owner_id, permission_kind, purpose, collection_id, release_id, reserved_collection_id, epoch
        FROM fixture_publisher_permission WHERE id = ${input.permissionId}`,
  );
  if (prior !== null) {
    // Exact-key replay precedes count and charge; no increment.
    return assertPermissionReplay(prior, input, epoch);
  }
  const countRow = await queryOne(
    tx,
    sql`SELECT count(*)::int AS count FROM fixture_publisher_permission WHERE owner_id = ${input.ownerId}`,
  );
  const count = Number(countRow?.count ?? 0);
  if (count >= FIXTURE_MAX_PERMISSIONS_PER_OWNER) {
    fail('limit-exceeded');
  }
  await applyAllocationCharge(tx, FIXTURE_ALLOCATION_CHARGES.permission);
  assertFixtureRowFits('fixture_publisher_permission', {
    id: input.permissionId,
    ownerId: input.ownerId,
    permissionKind: input.permissionKind,
    purpose: input.purpose,
    collectionId: input.collectionId,
    releaseId: input.releaseId ?? null,
    reservedCollectionId: input.reservedCollectionId ?? null,
    enabled: true,
    epoch,
  });
  await exec(tx, sql`
    INSERT INTO fixture_publisher_permission (
      id, owner_id, permission_kind, purpose, collection_id, release_id,
      reserved_collection_id, enabled, epoch
    ) VALUES (
      ${input.permissionId},
      ${input.ownerId},
      ${input.permissionKind},
      ${input.purpose},
      ${input.collectionId},
      ${input.releaseId ?? null},
      ${input.reservedCollectionId ?? null},
      true,
      ${epoch}
    )
  `);
  return {
    permissionId: input.permissionId,
    epoch,
    ownerId: input.ownerId,
    libraryId: input.collectionId,
    purpose: input.purpose,
  };
}

/**
 * Advance one permission epoch by exactly one under that permission row's own lock.
 * Callers must already hold earlier-ranked locks (allocation gate/owner) per the fixture order.
 */
export async function advanceFixturePermissionEpoch(
  tx: Transaction,
  permissionId: UUID,
  expectedEpoch: number,
): Promise<{ permissionId: UUID; epoch: number }> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, permission_kind, purpose, collection_id, release_id, reserved_collection_id, enabled, epoch FROM fixture_publisher_permission WHERE id = ${permissionId} FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  if (Number(row.epoch) !== expectedEpoch) {
    fail('conflict');
  }
  assertFixtureProspectiveRowFits(
    'fixture_publisher_permission',
    {
      id: row.id,
      ownerId: row.owner_id,
      permissionKind: row.permission_kind,
      purpose: row.purpose,
      collectionId: row.collection_id,
      releaseId: row.release_id,
      reservedCollectionId: row.reserved_collection_id,
      enabled: Boolean(row.enabled),
      epoch: Number(row.epoch),
    },
    { epoch: expectedEpoch + 1 },
  );
  await exec(tx, sql`
    UPDATE fixture_publisher_permission SET epoch = ${expectedEpoch + 1} WHERE id = ${permissionId}
  `);
  return { permissionId, epoch: expectedEpoch + 1 };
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
  assertFixtureProspectiveRowFits('fixture_owner', owner, { enabled: false, epoch: expectedEpoch + 1 });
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
               reserved_operation_id, reserved_campaign_id, reserved_reference_release_id,
               source_capture, issuer_capture, original_operation_group_bytes
        FROM fixture_intent
        WHERE owner_id = ${ownerId} AND client_key = ${clientKey}
        FOR UPDATE`,
  );
  if (row === null) {
    return null;
  }
  return mapIntentRow(row);
}

export function mapIntentRow(row: SqlRow): FixtureIntentRow {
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
    reservedReferenceReleaseId: (row.reserved_reference_release_id as UUID | null) ?? null,
    sourceCapture: String(row.source_capture),
    issuerCapture: String(row.issuer_capture),
    originalOperationGroupBytes:
      row.original_operation_group_bytes === null || row.original_operation_group_bytes === undefined
        ? null
        : BigInt(String(row.original_operation_group_bytes)),
  };
}

/** Compares every immutable original intent field; any changed input conflicts. */
export function assertIntentReplay(existing: FixtureIntentRow, expected: FixtureIntentRow): void {
  if (
    existing.id !== expected.id ||
    existing.ownerId !== expected.ownerId ||
    existing.clientKey !== expected.clientKey ||
    existing.kind !== expected.kind ||
    existing.originalRequest !== expected.originalRequest ||
    existing.requestDigest !== expected.requestDigest ||
    existing.reservedOperationId !== expected.reservedOperationId ||
    existing.reservedCampaignId !== expected.reservedCampaignId ||
    existing.reservedReferenceReleaseId !== expected.reservedReferenceReleaseId ||
    existing.sourceCapture !== expected.sourceCapture ||
    existing.issuerCapture !== expected.issuerCapture ||
    existing.originalOperationGroupBytes !== expected.originalOperationGroupBytes
  ) {
    fail('conflict');
  }
}

const FIXED_GROUP_BYTES = BigInt(FIXTURE_RESERVE_OPERATION_GROUP_BYTES);

function expectedIntent(
  input: IntentReserveCommon,
  kind: 'opening' | 'reference' | 'continuation',
  extra: Partial<FixtureIntentRow>,
): FixtureIntentRow {
  return {
    id: input.intentId,
    ownerId: input.ownerId,
    clientKey: input.clientKey,
    kind,
    state: 'reserved',
    originalRequest: input.requestCanonical,
    requestDigest: input.requestDigest,
    reservedOperationId: null,
    reservedCampaignId: null,
    reservedReferenceReleaseId: null,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: null,
    ...extra,
  };
}

function replayExisting(existing: FixtureIntentRow, expected: FixtureIntentRow): FixtureIntentRow {
  assertIntentReplay(existing, expected);
  return existing;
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
  }>;

export async function reserveOpeningIntent(
  tx: Transaction,
  input: ReserveOpeningIntentInput,
): Promise<FixtureIntentRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const existing = await loadIntentByOwnerKey(tx, input.ownerId, input.clientKey);
  const expected = expectedIntent(input, 'opening', {
    reservedOperationId: input.reservedOperationId,
    reservedCampaignId: input.reservedCampaignId,
    originalOperationGroupBytes: FIXED_GROUP_BYTES,
  });
  if (existing !== null) {
    return replayExisting(existing, expected);
  }
  const groupBytes = FIXED_GROUP_BYTES;
  await applyAllocationCharge(tx, FIXTURE_ALLOCATION_CHARGES.opening);
  assertFixtureRowFits('fixture_intent', {
    id: input.intentId, ownerId: input.ownerId, clientKey: input.clientKey, kind: 'opening', state: 'reserved',
    originalRequest: input.requestCanonical, requestDigest: input.requestDigest,
    reservedOperationId: input.reservedOperationId, reservedCampaignId: input.reservedCampaignId,
    reservedReferenceReleaseId: null, sourceCapture: input.sourceCapture, issuerCapture: input.issuerCapture,
    authorClientKey: null, expectedPredecessorDigest: null, originalOperationGroupBytes: groupBytes,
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
    reservedReferenceReleaseId: null,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: groupBytes,
  };
}

export type ReserveReferenceIntentInput = IntentReserveCommon &
  Readonly<{
    /** Exact reserved reference release ID for later release-control lookup. */
    reservedReferenceReleaseId: UUID;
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
  const expected = expectedIntent(input, 'reference', {
    reservedReferenceReleaseId: input.reservedReferenceReleaseId,
  });
  if (existing !== null) {
    return replayExisting(existing, expected);
  }
  await applyAllocationCharge(tx, FIXTURE_ALLOCATION_CHARGES.reference);
  assertFixtureRowFits('fixture_intent', {
    id: input.intentId, ownerId: input.ownerId, clientKey: input.clientKey, kind: 'reference', state: 'reserved',
    originalRequest: input.requestCanonical, requestDigest: input.requestDigest,
    reservedOperationId: null, reservedCampaignId: null,
    reservedReferenceReleaseId: input.reservedReferenceReleaseId,
    sourceCapture: input.sourceCapture, issuerCapture: input.issuerCapture,
    authorClientKey: input.authorClientKey ?? null,
    expectedPredecessorDigest: input.expectedPredecessorDigest ?? null, originalOperationGroupBytes: null,
  });
  await exec(tx, sql`
    INSERT INTO fixture_intent (
      id, owner_id, client_key, kind, state, original_request, request_digest,
      reserved_reference_release_id,
      source_capture, issuer_capture, author_client_key, expected_predecessor_digest
    ) VALUES (
      ${input.intentId},
      ${input.ownerId},
      ${input.clientKey},
      'reference',
      'reserved',
      ${input.requestCanonical},
      ${input.requestDigest},
      ${input.reservedReferenceReleaseId},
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
    reservedReferenceReleaseId: input.reservedReferenceReleaseId,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: null,
  };
}

export type ReserveContinuationIntentInput = IntentReserveCommon &
  Readonly<{
    reservedOperationId: UUID;
  }>;

export async function reserveContinuationIntent(
  tx: Transaction,
  input: ReserveContinuationIntentInput,
): Promise<FixtureIntentRow> {
  await lockFixtureAllocationGate(tx);
  const owner = await lockFixtureOwnerForShare(tx, input.ownerId);
  assertOwnerEnabled(owner);
  const existing = await loadIntentByOwnerKey(tx, input.ownerId, input.clientKey);
  const expected = expectedIntent(input, 'continuation', {
    reservedOperationId: input.reservedOperationId,
    originalOperationGroupBytes: FIXED_GROUP_BYTES,
  });
  if (existing !== null) {
    return replayExisting(existing, expected);
  }
  const groupBytes = FIXED_GROUP_BYTES;
  await applyAllocationCharge(tx, FIXTURE_ALLOCATION_CHARGES.continuation);
  assertFixtureRowFits('fixture_intent', {
    id: input.intentId, ownerId: input.ownerId, clientKey: input.clientKey, kind: 'continuation', state: 'reserved',
    originalRequest: input.requestCanonical, requestDigest: input.requestDigest,
    reservedOperationId: input.reservedOperationId, reservedCampaignId: null,
    reservedReferenceReleaseId: null, sourceCapture: input.sourceCapture, issuerCapture: input.issuerCapture,
    authorClientKey: null, expectedPredecessorDigest: null, originalOperationGroupBytes: groupBytes,
  });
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
    reservedReferenceReleaseId: null,
    sourceCapture: input.sourceCapture,
    issuerCapture: input.issuerCapture,
    originalOperationGroupBytes: groupBytes,
  };
}

export const OPERATION_COLUMNS_SQL = sql`id, campaign_id, owner_id, scene_id, reserved_mission_id, base_view,
               base_view_digest, grant_vector, grant_vector_digest, budget_id, phase,
               result_binding_digest, intent_id`;

/**
 * Compare a stored operation row against the original reserved identities captured in the
 * exact intent source capture. Throws corrupt on any divergence.
 */
export function assertOperationBoundToIntent(
  operation: FixtureOperationRow,
  intent: FixtureIntentRow,
): void {
  if (intent.id !== operation.intentId || intent.ownerId !== operation.ownerId) {
    fail('corrupt');
  }
  if (intent.reservedOperationId !== operation.id) {
    fail('corrupt');
  }
  // Materialization is never charged; it must belong to the original retained fixed reservation.
  if (
    (intent.kind === 'opening' || intent.kind === 'continuation') &&
    intent.originalOperationGroupBytes !== BigInt(FIXTURE_RESERVE_OPERATION_GROUP_BYTES)
  ) {
    fail('corrupt');
  }
  if (intent.kind === 'opening' && intent.reservedCampaignId !== operation.campaignId) {
    fail('corrupt');
  }
  let capture: unknown;
  try {
    capture = JSON.parse(intent.sourceCapture);
  } catch {
    return fail('corrupt');
  }
  const reservation = (capture as { reservation?: Record<string, unknown> } | null)?.reservation;
  if (reservation === undefined || reservation === null || typeof reservation !== 'object') {
    fail('corrupt');
  }
  try {
    const scope = parseMissionScope(reservation.scope);
    if (
      scope.ownerId !== operation.ownerId ||
      scope.campaignId !== operation.campaignId ||
      scope.operationId !== operation.id ||
      scope.missionId !== operation.reservedMissionId ||
      parseUuid(reservation.sceneId) !== operation.sceneId ||
      parseUuid(reservation.budgetId) !== operation.budgetId
    ) {
      fail('corrupt');
    }
    const grants = (capture as { grants?: unknown }).grants;
    if (grants !== undefined) {
      if (!Array.isArray(grants)) {
        fail('corrupt');
      }
      grants.forEach((grant) => parseGrantTuple(grant));
      if (JSON.stringify(grants) !== operation.grantVector) {
        fail('corrupt');
      }
    }
  } catch (error) {
    if (error instanceof LibraryError) {
      throw error;
    }
    fail('corrupt');
  }
}

export async function insertAdmittingOperation(
  tx: Transaction,
  input: Readonly<{
    operationId: UUID;
    campaignId: UUID;
    ownerId: AccountId;
    sceneId: UUID;
    missionId: UUID;
    baseViewCanonical: string;
    grantVectorCanonical: string;
    budgetId: UUID;
    intentId: UUID;
  }>,
): Promise<FixtureOperationRow> {
  const baseViewDigest = fixtureSha256Hex(input.baseViewCanonical);
  const grantVectorDigest = fixtureSha256Hex(input.grantVectorCanonical);
  assertFixtureRowFits('fixture_operation', {
    id: input.operationId, campaignId: input.campaignId, ownerId: input.ownerId, sceneId: input.sceneId,
    reservedMissionId: input.missionId, baseView: input.baseViewCanonical, baseViewDigest,
    grantVector: input.grantVectorCanonical, grantVectorDigest, budgetId: input.budgetId,
    phase: 'admitting', resultBindingDigest: null, intentId: input.intentId,
  });
  await exec(tx, sql`
    INSERT INTO fixture_operation (
      id, campaign_id, owner_id, scene_id, reserved_mission_id, base_view, base_view_digest,
      grant_vector, grant_vector_digest, budget_id, phase, intent_id
    ) VALUES (
      ${input.operationId},
      ${input.campaignId},
      ${input.ownerId},
      ${input.sceneId},
      ${input.missionId},
      ${input.baseViewCanonical},
      ${baseViewDigest},
      ${input.grantVectorCanonical},
      ${grantVectorDigest},
      ${input.budgetId},
      'admitting',
      ${input.intentId}
    )
  `);
  return {
    id: input.operationId,
    campaignId: input.campaignId,
    ownerId: input.ownerId,
    sceneId: input.sceneId,
    reservedMissionId: input.missionId,
    baseView: readStoredKnowledgeView(input.baseViewCanonical, baseViewDigest),
    baseViewCanonical: input.baseViewCanonical,
    baseViewDigest,
    grantVector: input.grantVectorCanonical,
    grantVectorDigest,
    budgetId: input.budgetId,
    phase: 'admitting',
    resultBindingDigest: null,
    intentId: input.intentId,
  };
}

/** Strict operation reader: validates stored base view bytes+digest and grant vector digest. */
export function mapOperationRow(row: SqlRow): FixtureOperationRow {
  const baseViewCanonical = String(row.base_view);
  const baseViewDigest = String(row.base_view_digest);
  const grantVector = String(row.grant_vector);
  const grantVectorDigest = String(row.grant_vector_digest);
  const baseView = readStoredKnowledgeView(baseViewCanonical, baseViewDigest);
  assertStoredTextDigest(grantVector, grantVectorDigest);
  return {
    id: parseUuid(row.id),
    campaignId: parseUuid(row.campaign_id),
    ownerId: row.owner_id as AccountId,
    sceneId: parseUuid(row.scene_id),
    reservedMissionId: parseUuid(row.reserved_mission_id),
    baseView,
    baseViewCanonical,
    baseViewDigest: baseViewDigest as Sha256,
    grantVector,
    grantVectorDigest: grantVectorDigest as Sha256,
    budgetId: parseUuid(row.budget_id),
    phase: row.phase as FixtureOperationRow['phase'],
    resultBindingDigest: (row.result_binding_digest as Sha256 | null) ?? null,
    intentId: parseUuid(row.intent_id),
  };
}

const INTENT_COLUMNS_SQL = sql`id, owner_id, client_key, kind, state, original_request, request_digest,
               reserved_operation_id, reserved_campaign_id, reserved_reference_release_id,
               source_capture, issuer_capture, original_operation_group_bytes`;

/** Ordinary SELECT (no row lock): immutable original intent capture or read-only snapshot use. */
export async function loadFixtureIntentPlain(tx: Transaction, intentId: UUID): Promise<FixtureIntentRow> {
  const row = await queryOne(tx, sql`SELECT ${INTENT_COLUMNS_SQL} FROM fixture_intent WHERE id = ${intentId}`);
  if (row === null) {
    fail('not-found');
  }
  return mapIntentRow(row);
}

/** Ordinary SELECT (no row lock). Returns null when absent. */
export async function loadFixtureIntentPlainOrNull(
  tx: Transaction,
  intentId: UUID,
): Promise<FixtureIntentRow | null> {
  const row = await queryOne(tx, sql`SELECT ${INTENT_COLUMNS_SQL} FROM fixture_intent WHERE id = ${intentId}`);
  return row === null ? null : mapIntentRow(row);
}

/** Lock a known intent row after its owner is already locked. */
export async function lockFixtureIntentRow(tx: Transaction, intentId: UUID): Promise<FixtureIntentRow> {
  const row = await queryOne(
    tx,
    sql`SELECT ${INTENT_COLUMNS_SQL} FROM fixture_intent WHERE id = ${intentId} FOR UPDATE`,
  );
  if (row === null) {
    fail('not-found');
  }
  return mapIntentRow(row);
}

/** Ordinary SELECT (no row lock). */
export async function loadFixtureOperationPlain(tx: Transaction, operationId: UUID): Promise<FixtureOperationRow> {
  const row = await queryOne(tx, sql`SELECT ${OPERATION_COLUMNS_SQL} FROM fixture_operation WHERE id = ${operationId}`);
  if (row === null) {
    fail('not-found');
  }
  return mapOperationRow(row);
}

function mapCampaignRow(row: SqlRow): FixtureCampaignRow {
  return {
    id: row.id as UUID,
    ownerId: row.owner_id as AccountId,
    genesisView: String(row.genesis_view),
    currentView: String(row.current_view),
    publishedSceneId: (row.published_scene_id as UUID | null) ?? null,
    activeOperationId: (row.active_operation_id as UUID | null) ?? null,
  };
}

/** Ordinary SELECT (no row lock). */
export async function loadFixtureCampaignPlain(
  tx: Transaction,
  campaignId: UUID,
  ownerId: AccountId,
): Promise<FixtureCampaignRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, genesis_view, current_view, published_scene_id, active_operation_id
        FROM fixture_campaign WHERE id = ${campaignId} AND owner_id = ${ownerId}`,
  );
  if (row === null) {
    fail('not-found');
  }
  return mapCampaignRow(row);
}

/** Ordinary SELECT (no row lock). */
export async function loadFixtureOwnerPlain(tx: Transaction, ownerId: AccountId): Promise<FixtureOwnerRow> {
  const row = await queryOne(tx, sql`SELECT id, enabled, epoch FROM fixture_owner WHERE id = ${ownerId}`);
  if (row === null) {
    fail('not-found');
  }
  return { id: row.id as AccountId, enabled: Boolean(row.enabled), epoch: Number(row.epoch) };
}

export async function loadFixtureIntentForUpdate(
  tx: Transaction,
  intentId: UUID,
): Promise<FixtureIntentRow> {
  const row = await queryOne(
    tx,
    sql`SELECT id, owner_id, client_key, kind, state, original_request, request_digest,
               reserved_operation_id, reserved_campaign_id, reserved_reference_release_id,
               source_capture, issuer_capture, original_operation_group_bytes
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
    sql`SELECT ${OPERATION_COLUMNS_SQL} FROM fixture_operation WHERE id = ${operationId} FOR UPDATE`,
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