import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  unique,
  foreignKey,
  check,
  primaryKey,
} from 'drizzle-orm/pg-core';

/** 64 MiB fixture metadata envelope (PROOF §1.1). */
export const FIXTURE_MAX_BYTES = 67_108_864n;

/** Prospective reservation bytes (PROOF §1.1). */
export const FIXTURE_RESERVE_OWNER_BYTES = 16 * 1024;
export const FIXTURE_RESERVE_PERMISSION_BYTES = 16 * 1024;
export const FIXTURE_RESERVE_INTENT_BYTES = 2 * 1024 * 1024;
export const FIXTURE_RESERVE_CAMPAIGN_BYTES = 64 * 1024;
/** operation 64 + invocations 128 + consultations 1024 + body 512 + result 32 + scene 16 KiB */
export const FIXTURE_RESERVE_OPERATION_GROUP_BYTES = 1776 * 1024;
export const FIXTURE_RESERVE_SINGLETON_BYTES = 4 * 1024;
export const FIXTURE_CONSERVATIVE_ENVELOPE_KIB = 64_708;
export const FIXTURE_MAX_BYTES_KIB = 65_536;

/** Global retained row count caps (PROOF §1 / §1.1). */
export const FIXTURE_MAX_OWNERS = 8;
export const FIXTURE_MAX_PERMISSIONS_PER_OWNER = 16;
export const FIXTURE_MAX_OPENINGS = 4;
export const FIXTURE_MAX_REFERENCES = 4;
export const FIXTURE_MAX_OPERATIONS = 12;
export const FIXTURE_MAX_CAMPAIGNS = 4;
export const FIXTURE_MAX_INVOCATIONS_PER_OPERATION = 32;
export const FIXTURE_MAX_CONSULTATIONS_PER_OPERATION = 64;

/** Per-row UTF-8 byte caps for canonical text payloads (PROOF §1). */
export const FIXTURE_OWNER_ROW_CAP = 16 * 1024;
export const FIXTURE_PERMISSION_ROW_CAP = 16 * 1024;
export const FIXTURE_INTENT_ROW_CAP = 2 * 1024 * 1024;
export const FIXTURE_CAMPAIGN_ROW_CAP = 64 * 1024;
export const FIXTURE_OPERATION_ROW_CAP = 64 * 1024;
export const FIXTURE_INVOCATION_ROW_CAP = 4 * 1024;
export const FIXTURE_CONSULTATION_ROW_CAP = 16 * 1024;
export const FIXTURE_BODY_ROW_CAP = 512 * 1024;
export const FIXTURE_RESULT_ROW_CAP = 32 * 1024;
export const FIXTURE_SCENE_ROW_CAP = 16 * 1024;
export const FIXTURE_ALLOCATION_ROW_CAP = 4 * 1024;

export const FIXTURE_SINGLETON_USED_BYTES = 4096n;

/**
 * Global fixture allocation gate (PROOF §1.1).
 * Lock order: allocating callers take fixture_allocation id=1 FOR UPDATE before
 * owner, intent, campaign, operation, issuer, D02, or budget row locks.
 */
export const fixtureAllocation = pgTable(
  'fixture_allocation',
  {
    id: integer('id').primaryKey(),
    maxBytes: bigint('max_bytes', { mode: 'bigint' })
      .notNull()
      .default(FIXTURE_MAX_BYTES),
    usedBytes: bigint('used_bytes', { mode: 'bigint' }).notNull(),
    ownerReservedCount: integer('owner_reserved_count').notNull().default(0),
    openingReservedCount: integer('opening_reserved_count').notNull().default(0),
    referenceReservedCount: integer('reference_reserved_count')
      .notNull()
      .default(0),
    operationReservedCount: integer('operation_reserved_count')
      .notNull()
      .default(0),
    campaignReservedCount: integer('campaign_reserved_count')
      .notNull()
      .default(0),
  },
  (t) => [
    check('fixture_allocation_id_singleton', sql`${t.id} = 1`),
    check(
      'fixture_allocation_max_bytes_positive',
      sql`${t.maxBytes} > 0 AND ${t.maxBytes} <= ${FIXTURE_MAX_BYTES}`,
    ),
    check('fixture_allocation_used_bytes_nonneg', sql`${t.usedBytes} >= 0`),
    check(
      'fixture_allocation_used_within_max',
      sql`${t.usedBytes} <= ${t.maxBytes}`,
    ),
    check(
      'fixture_allocation_owner_reserved',
      sql`${t.ownerReservedCount} >= 0 AND ${t.ownerReservedCount} <= ${FIXTURE_MAX_OWNERS}`,
    ),
    check(
      'fixture_allocation_opening_reserved',
      sql`${t.openingReservedCount} >= 0 AND ${t.openingReservedCount} <= ${FIXTURE_MAX_OPENINGS}`,
    ),
    check(
      'fixture_allocation_reference_reserved',
      sql`${t.referenceReservedCount} >= 0 AND ${t.referenceReservedCount} <= ${FIXTURE_MAX_REFERENCES}`,
    ),
    check(
      'fixture_allocation_operation_reserved',
      sql`${t.operationReservedCount} >= 0 AND ${t.operationReservedCount} <= ${FIXTURE_MAX_OPERATIONS}`,
    ),
    check(
      'fixture_allocation_campaign_reserved',
      sql`${t.campaignReservedCount} >= 0 AND ${t.campaignReservedCount} <= ${FIXTURE_MAX_CAMPAIGNS}`,
    ),
  ],
);

export const fixtureOwner = pgTable(
  'fixture_owner',
  {
    id: text('id').primaryKey(),
    enabled: boolean('enabled').notNull().default(true),
    epoch: integer('epoch').notNull().default(0),
  },
  (t) => [
    check('fixture_owner_epoch_nonneg', sql`${t.epoch} >= 0`),
    check(
      'fixture_owner_row_logical_cap',
      sql`octet_length(${t.id}) + 1 + 4 <= ${FIXTURE_OWNER_ROW_CAP}`,
    ),
  ],
);

export const fixturePublisherPermission = pgTable(
  'fixture_publisher_permission',
  {
    id: uuid('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    /** Exact permission operation: author (reference authoring) or attach (opening attachment). */
    permissionKind: text('permission_kind').notNull(),
    /** Reference purpose, separate from the operation kind. */
    purpose: text('purpose').notNull(),
    /** Exact source collection ID. */
    collectionId: uuid('collection_id').notNull(),
    /** Attach only: exact release ID. NULL for author. */
    releaseId: uuid('release_id'),
    /** Attach only: exact reserved Story collection ID. NULL for author. */
    reservedCollectionId: uuid('reserved_collection_id'),
    enabled: boolean('enabled').notNull().default(true),
    /** Starts at 1; advances monotonically under this row's own lock. */
    epoch: integer('epoch').notNull().default(1),
  },
  (t) => [
    unique('fixture_publisher_permission_identity')
      .on(
        t.ownerId,
        t.permissionKind,
        t.purpose,
        t.collectionId,
        t.releaseId,
        t.reservedCollectionId,
      )
      .nullsNotDistinct(),
    check(
      'fixture_publisher_permission_kind',
      sql`${t.permissionKind} IN ('author', 'attach')`,
    ),
    check(
      'fixture_publisher_permission_purpose',
      sql`${t.purpose} IN ('world', 'rules')`,
    ),
    check(
      'fixture_publisher_permission_kind_shape',
      sql`(${t.permissionKind} = 'author' AND ${t.releaseId} IS NULL AND ${t.reservedCollectionId} IS NULL) OR (${t.permissionKind} = 'attach' AND ${t.releaseId} IS NOT NULL AND ${t.reservedCollectionId} IS NOT NULL)`,
    ),
    check('fixture_publisher_permission_epoch_positive', sql`${t.epoch} >= 1`),
    foreignKey({
      name: 'fixture_publisher_permission_owner_id_fk',
      columns: [t.ownerId],
      foreignColumns: [fixtureOwner.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureIntent = pgTable(
  'fixture_intent',
  {
    id: uuid('id').primaryKey(),
    ownerId: text('owner_id').notNull(),
    clientKey: text('client_key').notNull(),
    kind: text('kind').notNull(),
    state: text('state').notNull(),
    originalRequest: text('original_request').notNull(),
    requestDigest: text('request_digest').notNull(),
    reservedOperationId: uuid('reserved_operation_id'),
    reservedCampaignId: uuid('reserved_campaign_id'),
    /** Reference intents: exact reserved release ID for release-control lookup; NULL otherwise. */
    reservedReferenceReleaseId: uuid('reserved_reference_release_id'),
    sourceCapture: text('source_capture').notNull(),
    issuerCapture: text('issuer_capture').notNull(),
    authorClientKey: text('author_client_key'),
    expectedPredecessorDigest: text('expected_predecessor_digest'),
    originalOperationGroupBytes: bigint('original_operation_group_bytes', {
      mode: 'bigint',
    }),
  },
  (t) => [
    unique('fixture_intent_owner_client_key').on(t.ownerId, t.clientKey),
    check(
      'fixture_intent_kind',
      sql`${t.kind} IN ('opening', 'reference', 'author', 'continuation')`,
    ),
    check(
      'fixture_intent_state',
      sql`${t.state} IN ('reserved', 'admitted', 'terminated')`,
    ),
    check(
      'fixture_intent_reference_release_by_kind',
      sql`(${t.kind} = 'reference' AND ${t.reservedReferenceReleaseId} IS NOT NULL) OR (${t.kind} <> 'reference' AND ${t.reservedReferenceReleaseId} IS NULL)`,
    ),
    check(
      'fixture_intent_request_digest_hex',
      sql`${t.requestDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_intent_original_request_cap',
      sql`octet_length(${t.originalRequest}) <= ${FIXTURE_INTENT_ROW_CAP}`,
    ),
    check(
      'fixture_intent_row_logical_cap',
      sql`octet_length(${t.originalRequest}) + octet_length(${t.sourceCapture}) + octet_length(${t.issuerCapture}) <= ${FIXTURE_INTENT_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_intent_owner_id_fk',
      columns: [t.ownerId],
      foreignColumns: [fixtureOwner.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureCampaign = pgTable(
  'fixture_campaign',
  {
    id: uuid('id').notNull(),
    ownerId: text('owner_id').notNull(),
    genesisView: text('genesis_view').notNull(),
    currentView: text('current_view').notNull(),
    publishedSceneId: uuid('published_scene_id'),
    activeOperationId: uuid('active_operation_id'),
  },
  (t) => [
    primaryKey({
      name: 'fixture_campaign_pkey',
      columns: [t.id, t.ownerId],
    }),
    unique('fixture_campaign_id').on(t.id),
    check(
      'fixture_campaign_genesis_view_cap',
      sql`octet_length(${t.genesisView}) <= ${FIXTURE_CAMPAIGN_ROW_CAP}`,
    ),
    check(
      'fixture_campaign_current_view_cap',
      sql`octet_length(${t.currentView}) <= ${FIXTURE_CAMPAIGN_ROW_CAP}`,
    ),
    check(
      'fixture_campaign_row_logical_cap',
      sql`octet_length(${t.genesisView}) + octet_length(${t.currentView}) <= ${FIXTURE_CAMPAIGN_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_campaign_owner_id_fk',
      columns: [t.ownerId],
      foreignColumns: [fixtureOwner.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureOperation = pgTable(
  'fixture_operation',
  {
    id: uuid('id').primaryKey(),
    campaignId: uuid('campaign_id').notNull(),
    ownerId: text('owner_id').notNull(),
    sceneId: uuid('scene_id').notNull(),
    /** Exact reserved mission identity (unique). */
    reservedMissionId: uuid('reserved_mission_id').notNull(),
    /** Canonical immutable KnowledgeView (not OperationReservation JSON). */
    baseView: text('base_view').notNull(),
    baseViewDigest: text('base_view_digest').notNull(),
    grantVector: text('grant_vector').notNull(),
    grantVectorDigest: text('grant_vector_digest').notNull(),
    budgetId: uuid('budget_id').notNull(),
    phase: text('phase').notNull(),
    resultBindingDigest: text('result_binding_digest'),
    intentId: uuid('intent_id').notNull(),
  },
  (t) => [
    unique('fixture_operation_scene_id').on(t.sceneId),
    unique('fixture_operation_reserved_mission_id').on(t.reservedMissionId),
    check(
      'fixture_operation_base_view_digest_hex',
      sql`${t.baseViewDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_operation_grant_vector_digest_hex',
      sql`${t.grantVectorDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_operation_phase',
      sql`${t.phase} IN ('admitting', 'running', 'result-ready', 'published', 'terminated')`,
    ),
    check(
      'fixture_operation_result_binding_hex',
      sql`${t.resultBindingDigest} IS NULL OR ${t.resultBindingDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_operation_base_view_cap',
      sql`octet_length(${t.baseView}) <= ${FIXTURE_OPERATION_ROW_CAP}`,
    ),
    check(
      'fixture_operation_grant_vector_cap',
      sql`octet_length(${t.grantVector}) <= ${FIXTURE_OPERATION_ROW_CAP}`,
    ),
    check(
      'fixture_operation_row_logical_cap',
      sql`octet_length(${t.baseView}) + octet_length(${t.grantVector}) <= ${FIXTURE_OPERATION_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_operation_owner_id_fk',
      columns: [t.ownerId],
      foreignColumns: [fixtureOwner.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fixture_operation_campaign_owner_fk',
      columns: [t.campaignId, t.ownerId],
      foreignColumns: [fixtureCampaign.id, fixtureCampaign.ownerId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fixture_operation_intent_id_fk',
      columns: [t.intentId],
      foreignColumns: [fixtureIntent.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureInvocation = pgTable(
  'fixture_invocation',
  {
    operationId: uuid('operation_id').notNull(),
    invocationId: uuid('invocation_id').notNull(),
    missionId: uuid('mission_id').notNull(),
    logicalPosition: integer('logical_position').notNull(),
    stageId: uuid('stage_id').notNull(),
    expectedFence: integer('expected_fence').notNull(),
    mutationDigest: text('mutation_digest').notNull(),
    scopeCanonical: text('scope_canonical').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'fixture_invocation_pkey',
      columns: [t.operationId, t.invocationId],
    }),
    check(
      'fixture_invocation_mutation_digest_hex',
      sql`${t.mutationDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_invocation_row_logical_cap',
      sql`octet_length(${t.scopeCanonical}) + octet_length(${t.mutationDigest}) <= ${FIXTURE_INVOCATION_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_invocation_operation_id_fk',
      columns: [t.operationId],
      foreignColumns: [fixtureOperation.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureConsultation = pgTable(
  'fixture_consultation',
  {
    operationId: uuid('operation_id').notNull(),
    consultationId: uuid('consultation_id').notNull(),
    scopeCanonical: text('scope_canonical').notNull(),
    handleCanonical: text('handle_canonical').notNull(),
    projectionId: text('projection_id').notNull(),
    byteOffset: integer('byte_offset').notNull(),
    actualLength: integer('actual_length').notNull(),
    sliceSha256: text('slice_sha256').notNull(),
    grantsCanonical: text('grants_canonical').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'fixture_consultation_pkey',
      columns: [t.operationId, t.consultationId],
    }),
    check(
      'fixture_consultation_projection_id',
      sql`${t.projectionId} IN ('markdown.v1', 'passage-text.v1')`,
    ),
    check('fixture_consultation_byte_offset', sql`${t.byteOffset} >= 0`),
    check('fixture_consultation_actual_length', sql`${t.actualLength} > 0`),
    check(
      'fixture_consultation_slice_sha256_hex',
      sql`${t.sliceSha256} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_consultation_row_logical_cap',
      sql`octet_length(${t.scopeCanonical}) + octet_length(${t.handleCanonical}) + octet_length(${t.projectionId}) + octet_length(${t.sliceSha256}) + octet_length(${t.grantsCanonical}) <= ${FIXTURE_CONSULTATION_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_consultation_operation_id_fk',
      columns: [t.operationId],
      foreignColumns: [fixtureOperation.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureBody = pgTable(
  'fixture_body',
  {
    operationId: uuid('operation_id').primaryKey(),
    bodyDigest: text('body_digest').notNull(),
    canonicalOriginal: text('canonical_original').notNull(),
  },
  (t) => [
    check(
      'fixture_body_digest_hex',
      sql`${t.bodyDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_body_canonical_cap',
      sql`octet_length(${t.canonicalOriginal}) <= ${FIXTURE_BODY_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_body_operation_id_fk',
      columns: [t.operationId],
      foreignColumns: [fixtureOperation.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureResult = pgTable(
  'fixture_result',
  {
    operationId: uuid('operation_id').primaryKey(),
    resultDigest: text('result_digest').notNull(),
    canonicalOriginal: text('canonical_original').notNull(),
  },
  (t) => [
    check(
      'fixture_result_digest_hex',
      sql`${t.resultDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_result_canonical_cap',
      sql`octet_length(${t.canonicalOriginal}) <= ${FIXTURE_RESULT_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_result_operation_id_fk',
      columns: [t.operationId],
      foreignColumns: [fixtureOperation.id],
    }).onDelete('restrict'),
  ],
);

export const fixtureScene = pgTable(
  'fixture_scene',
  {
    id: uuid('id').primaryKey(),
    campaignId: uuid('campaign_id').notNull(),
    ownerId: text('owner_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    sequence: integer('sequence').notNull(),
    postView: text('post_view').notNull(),
    resultRef: uuid('result_ref').notNull(),
    resultDigest: text('result_digest').notNull(),
    preparedRef: uuid('prepared_ref').notNull(),
    preparedDigest: text('prepared_digest').notNull(),
    passageHandle: text('passage_handle').notNull(),
    adoptionRefs: text('adoption_refs').notNull(),
  },
  (t) => [
    unique('fixture_scene_campaign_sequence').on(t.campaignId, t.sequence),
    unique('fixture_scene_operation_id').on(t.operationId),
    check('fixture_scene_sequence_nonneg', sql`${t.sequence} >= 0`),
    check(
      'fixture_scene_result_digest_hex',
      sql`${t.resultDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_scene_prepared_digest_hex',
      sql`${t.preparedDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'fixture_scene_post_view_cap',
      sql`octet_length(${t.postView}) <= ${FIXTURE_SCENE_ROW_CAP}`,
    ),
    check(
      'fixture_scene_row_logical_cap',
      sql`octet_length(${t.postView}) + octet_length(${t.passageHandle}) + octet_length(${t.adoptionRefs}) <= ${FIXTURE_SCENE_ROW_CAP}`,
    ),
    foreignKey({
      name: 'fixture_scene_campaign_owner_fk',
      columns: [t.campaignId, t.ownerId],
      foreignColumns: [fixtureCampaign.id, fixtureCampaign.ownerId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fixture_scene_operation_id_fk',
      columns: [t.operationId],
      foreignColumns: [fixtureOperation.id],
    }).onDelete('restrict'),
  ],
);

export type FixtureDbExecutor = {
  query: (
    text: string,
    values?: readonly unknown[],
  ) => Promise<{ rowCount: number | null }>;
};

/** Ordered DDL for disposable fixture schema creation (explicit setup, not import-time). */
export function fixtureSchemaCreateStatements(): readonly string[] {
  const maxBytes = FIXTURE_MAX_BYTES.toString();
  return [
    `CREATE TABLE IF NOT EXISTS fixture_owner (
      id text PRIMARY KEY,
      enabled boolean NOT NULL DEFAULT true,
      epoch integer NOT NULL DEFAULT 0,
      CONSTRAINT fixture_owner_epoch_nonneg CHECK (epoch >= 0),
      CONSTRAINT fixture_owner_row_logical_cap CHECK (octet_length(id) + 1 + 4 <= ${FIXTURE_OWNER_ROW_CAP})
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_allocation (
      id integer PRIMARY KEY,
      max_bytes bigint NOT NULL DEFAULT ${maxBytes},
      used_bytes bigint NOT NULL,
      owner_reserved_count integer NOT NULL DEFAULT 0,
      opening_reserved_count integer NOT NULL DEFAULT 0,
      reference_reserved_count integer NOT NULL DEFAULT 0,
      operation_reserved_count integer NOT NULL DEFAULT 0,
      campaign_reserved_count integer NOT NULL DEFAULT 0,
      CONSTRAINT fixture_allocation_id_singleton CHECK (id = 1),
      CONSTRAINT fixture_allocation_max_bytes_positive CHECK (max_bytes > 0 AND max_bytes <= ${maxBytes}),
      CONSTRAINT fixture_allocation_used_bytes_nonneg CHECK (used_bytes >= 0),
      CONSTRAINT fixture_allocation_used_within_max CHECK (used_bytes <= max_bytes),
      CONSTRAINT fixture_allocation_owner_reserved CHECK (owner_reserved_count >= 0 AND owner_reserved_count <= ${FIXTURE_MAX_OWNERS}),
      CONSTRAINT fixture_allocation_opening_reserved CHECK (opening_reserved_count >= 0 AND opening_reserved_count <= ${FIXTURE_MAX_OPENINGS}),
      CONSTRAINT fixture_allocation_reference_reserved CHECK (reference_reserved_count >= 0 AND reference_reserved_count <= ${FIXTURE_MAX_REFERENCES}),
      CONSTRAINT fixture_allocation_operation_reserved CHECK (operation_reserved_count >= 0 AND operation_reserved_count <= ${FIXTURE_MAX_OPERATIONS}),
      CONSTRAINT fixture_allocation_campaign_reserved CHECK (campaign_reserved_count >= 0 AND campaign_reserved_count <= ${FIXTURE_MAX_CAMPAIGNS})
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_publisher_permission (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      permission_kind text NOT NULL,
      purpose text NOT NULL,
      collection_id uuid NOT NULL,
      release_id uuid,
      reserved_collection_id uuid,
      enabled boolean NOT NULL DEFAULT true,
      epoch integer NOT NULL DEFAULT 1,
      CONSTRAINT fixture_publisher_permission_identity UNIQUE NULLS NOT DISTINCT (owner_id, permission_kind, purpose, collection_id, release_id, reserved_collection_id),
      CONSTRAINT fixture_publisher_permission_kind CHECK (permission_kind IN ('author', 'attach')),
      CONSTRAINT fixture_publisher_permission_purpose CHECK (purpose IN ('world', 'rules')),
      CONSTRAINT fixture_publisher_permission_kind_shape CHECK ((permission_kind = 'author' AND release_id IS NULL AND reserved_collection_id IS NULL) OR (permission_kind = 'attach' AND release_id IS NOT NULL AND reserved_collection_id IS NOT NULL)),
      CONSTRAINT fixture_publisher_permission_epoch_positive CHECK (epoch >= 1),
      CONSTRAINT fixture_publisher_permission_owner_id_fk FOREIGN KEY (owner_id) REFERENCES fixture_owner(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_intent (
      id uuid PRIMARY KEY,
      owner_id text NOT NULL,
      client_key text NOT NULL,
      kind text NOT NULL,
      state text NOT NULL,
      original_request text NOT NULL,
      request_digest text NOT NULL,
      reserved_operation_id uuid,
      reserved_campaign_id uuid,
      reserved_reference_release_id uuid,
      source_capture text NOT NULL,
      issuer_capture text NOT NULL,
      author_client_key text,
      expected_predecessor_digest text,
      original_operation_group_bytes bigint,
      CONSTRAINT fixture_intent_owner_client_key UNIQUE (owner_id, client_key),
      CONSTRAINT fixture_intent_kind CHECK (kind IN ('opening', 'reference', 'author', 'continuation')),
      CONSTRAINT fixture_intent_state CHECK (state IN ('reserved', 'admitted', 'terminated')),
      CONSTRAINT fixture_intent_reference_release_by_kind CHECK ((kind = 'reference' AND reserved_reference_release_id IS NOT NULL) OR (kind <> 'reference' AND reserved_reference_release_id IS NULL)),
      CONSTRAINT fixture_intent_request_digest_hex CHECK (request_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_intent_original_request_cap CHECK (octet_length(original_request) <= ${FIXTURE_INTENT_ROW_CAP}),
      CONSTRAINT fixture_intent_row_logical_cap CHECK (octet_length(original_request) + octet_length(source_capture) + octet_length(issuer_capture) <= ${FIXTURE_INTENT_ROW_CAP}),
      CONSTRAINT fixture_intent_owner_id_fk FOREIGN KEY (owner_id) REFERENCES fixture_owner(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_campaign (
      id uuid NOT NULL,
      owner_id text NOT NULL,
      genesis_view text NOT NULL,
      current_view text NOT NULL,
      published_scene_id uuid,
      active_operation_id uuid,
      CONSTRAINT fixture_campaign_pkey PRIMARY KEY (id, owner_id),
      CONSTRAINT fixture_campaign_id UNIQUE (id),
      CONSTRAINT fixture_campaign_genesis_view_cap CHECK (octet_length(genesis_view) <= ${FIXTURE_CAMPAIGN_ROW_CAP}),
      CONSTRAINT fixture_campaign_current_view_cap CHECK (octet_length(current_view) <= ${FIXTURE_CAMPAIGN_ROW_CAP}),
      CONSTRAINT fixture_campaign_row_logical_cap CHECK (octet_length(genesis_view) + octet_length(current_view) <= ${FIXTURE_CAMPAIGN_ROW_CAP}),
      CONSTRAINT fixture_campaign_owner_id_fk FOREIGN KEY (owner_id) REFERENCES fixture_owner(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_operation (
      id uuid PRIMARY KEY,
      campaign_id uuid NOT NULL,
      owner_id text NOT NULL,
      scene_id uuid NOT NULL,
      reserved_mission_id uuid NOT NULL,
      base_view text NOT NULL,
      base_view_digest text NOT NULL,
      grant_vector text NOT NULL,
      grant_vector_digest text NOT NULL,
      budget_id uuid NOT NULL,
      phase text NOT NULL,
      result_binding_digest text,
      intent_id uuid NOT NULL,
      CONSTRAINT fixture_operation_scene_id UNIQUE (scene_id),
      CONSTRAINT fixture_operation_reserved_mission_id UNIQUE (reserved_mission_id),
      CONSTRAINT fixture_operation_base_view_digest_hex CHECK (base_view_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_operation_grant_vector_digest_hex CHECK (grant_vector_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_operation_phase CHECK (phase IN ('admitting', 'running', 'result-ready', 'published', 'terminated')),
      CONSTRAINT fixture_operation_result_binding_hex CHECK (result_binding_digest IS NULL OR result_binding_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_operation_base_view_cap CHECK (octet_length(base_view) <= ${FIXTURE_OPERATION_ROW_CAP}),
      CONSTRAINT fixture_operation_grant_vector_cap CHECK (octet_length(grant_vector) <= ${FIXTURE_OPERATION_ROW_CAP}),
      CONSTRAINT fixture_operation_row_logical_cap CHECK (octet_length(base_view) + octet_length(grant_vector) <= ${FIXTURE_OPERATION_ROW_CAP}),
      CONSTRAINT fixture_operation_owner_id_fk FOREIGN KEY (owner_id) REFERENCES fixture_owner(id) ON DELETE RESTRICT,
      CONSTRAINT fixture_operation_campaign_owner_fk FOREIGN KEY (campaign_id, owner_id) REFERENCES fixture_campaign(id, owner_id) ON DELETE RESTRICT,
      CONSTRAINT fixture_operation_intent_id_fk FOREIGN KEY (intent_id) REFERENCES fixture_intent(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_invocation (
      operation_id uuid NOT NULL,
      invocation_id uuid NOT NULL,
      mission_id uuid NOT NULL,
      logical_position integer NOT NULL,
      stage_id uuid NOT NULL,
      expected_fence integer NOT NULL,
      mutation_digest text NOT NULL,
      scope_canonical text NOT NULL,
      CONSTRAINT fixture_invocation_pkey PRIMARY KEY (operation_id, invocation_id),
      CONSTRAINT fixture_invocation_mutation_digest_hex CHECK (mutation_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_invocation_row_logical_cap CHECK (octet_length(scope_canonical) + octet_length(mutation_digest) <= ${FIXTURE_INVOCATION_ROW_CAP}),
      CONSTRAINT fixture_invocation_operation_id_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_consultation (
      operation_id uuid NOT NULL,
      consultation_id uuid NOT NULL,
      scope_canonical text NOT NULL,
      handle_canonical text NOT NULL,
      projection_id text NOT NULL,
      byte_offset integer NOT NULL,
      actual_length integer NOT NULL,
      slice_sha256 text NOT NULL,
      grants_canonical text NOT NULL,
      CONSTRAINT fixture_consultation_pkey PRIMARY KEY (operation_id, consultation_id),
      CONSTRAINT fixture_consultation_projection_id CHECK (projection_id IN ('markdown.v1', 'passage-text.v1')),
      CONSTRAINT fixture_consultation_byte_offset CHECK (byte_offset >= 0),
      CONSTRAINT fixture_consultation_actual_length CHECK (actual_length > 0),
      CONSTRAINT fixture_consultation_slice_sha256_hex CHECK (slice_sha256 ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_consultation_row_logical_cap CHECK (octet_length(scope_canonical) + octet_length(handle_canonical) + octet_length(projection_id) + octet_length(slice_sha256) + octet_length(grants_canonical) <= ${FIXTURE_CONSULTATION_ROW_CAP}),
      CONSTRAINT fixture_consultation_operation_id_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_body (
      operation_id uuid PRIMARY KEY,
      body_digest text NOT NULL,
      canonical_original text NOT NULL,
      CONSTRAINT fixture_body_digest_hex CHECK (body_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_body_canonical_cap CHECK (octet_length(canonical_original) <= ${FIXTURE_BODY_ROW_CAP}),
      CONSTRAINT fixture_body_operation_id_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_result (
      operation_id uuid PRIMARY KEY,
      result_digest text NOT NULL,
      canonical_original text NOT NULL,
      CONSTRAINT fixture_result_digest_hex CHECK (result_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_result_canonical_cap CHECK (octet_length(canonical_original) <= ${FIXTURE_RESULT_ROW_CAP}),
      CONSTRAINT fixture_result_operation_id_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation(id) ON DELETE RESTRICT
    )`,
    `CREATE TABLE IF NOT EXISTS fixture_scene (
      id uuid PRIMARY KEY,
      campaign_id uuid NOT NULL,
      owner_id text NOT NULL,
      operation_id uuid NOT NULL,
      sequence integer NOT NULL,
      post_view text NOT NULL,
      result_ref uuid NOT NULL,
      result_digest text NOT NULL,
      prepared_ref uuid NOT NULL,
      prepared_digest text NOT NULL,
      passage_handle text NOT NULL,
      adoption_refs text NOT NULL,
      CONSTRAINT fixture_scene_campaign_sequence UNIQUE (campaign_id, sequence),
      CONSTRAINT fixture_scene_operation_id UNIQUE (operation_id),
      CONSTRAINT fixture_scene_sequence_nonneg CHECK (sequence >= 0),
      CONSTRAINT fixture_scene_result_digest_hex CHECK (result_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_scene_prepared_digest_hex CHECK (prepared_digest ~ '^[0-9a-f]{64}$'),
      CONSTRAINT fixture_scene_post_view_cap CHECK (octet_length(post_view) <= ${FIXTURE_SCENE_ROW_CAP}),
      CONSTRAINT fixture_scene_row_logical_cap CHECK (octet_length(post_view) + octet_length(passage_handle) + octet_length(adoption_refs) <= ${FIXTURE_SCENE_ROW_CAP}),
      CONSTRAINT fixture_scene_campaign_owner_fk FOREIGN KEY (campaign_id, owner_id) REFERENCES fixture_campaign(id, owner_id) ON DELETE RESTRICT,
      CONSTRAINT fixture_scene_operation_id_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation(id) ON DELETE RESTRICT
    )`,
  ] as const;
}

export function fixtureAllocationSingletonInsertSql(
  maxBytes: bigint | number = FIXTURE_MAX_BYTES,
): string {
  const cap = typeof maxBytes === 'bigint' ? maxBytes.toString() : String(maxBytes);
  return `INSERT INTO fixture_allocation (id, max_bytes, used_bytes, owner_reserved_count, opening_reserved_count, reference_reserved_count, operation_reserved_count, campaign_reserved_count)
VALUES (1, ${cap}, ${FIXTURE_SINGLETON_USED_BYTES.toString()}, 0, 0, 0, 0, 0)
ON CONFLICT (id) DO NOTHING`;
}

/**
 * Create fixture tables and singleton allocation row on an already-open executor.
 * Not invoked at module import time.
 */
export async function setupFixtureSchema(
  executor: FixtureDbExecutor,
  options?: { maxBytes?: bigint | number },
): Promise<void> {
  for (const statement of fixtureSchemaCreateStatements()) {
    await executor.query(statement);
  }
  await executor.query(
    fixtureAllocationSingletonInsertSql(options?.maxBytes ?? FIXTURE_MAX_BYTES),
  );
}