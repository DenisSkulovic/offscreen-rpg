import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  unique,
  uniqueIndex,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { libraryScope, libraryCollection, libraryRoot } from './collections.js';
import { INT31_MAX } from './schema-primitives.js';

export const libraryFixtureBudget = pgTable(
  'library_fixture_budget',
  {
    id: uuid('id').primaryKey(),
    maxOpeningIntents: integer('max_opening_intents').notNull(),
    maxOperationKeys: integer('max_operation_keys').notNull(),
    maxReferenceIntents: integer('max_reference_intents').notNull(),
    maxWriteUnits: integer('max_write_units').notNull(),
    maxLogicalBytes: bigint('max_logical_bytes', { mode: 'bigint' }).notNull(),
    openingCount: integer('opening_count').notNull(),
    operationCount: integer('operation_count').notNull(),
    referenceCount: integer('reference_count').notNull(),
    writeUnitsCharged: integer('write_units_charged').notNull(),
    logicalBytesCharged: bigint('logical_bytes_charged', { mode: 'bigint' }).notNull(),
  },
  (t) => [
    check(
      'library_fixture_budget_max_opening_intents',
      sql`${t.maxOpeningIntents} >= 0 AND ${t.maxOpeningIntents} <= ${INT31_MAX}`,
    ),
    check(
      'library_fixture_budget_max_operation_keys',
      sql`${t.maxOperationKeys} >= 0 AND ${t.maxOperationKeys} <= ${INT31_MAX}`,
    ),
    check(
      'library_fixture_budget_max_reference_intents',
      sql`${t.maxReferenceIntents} >= 0 AND ${t.maxReferenceIntents} <= ${INT31_MAX}`,
    ),
    check(
      'library_fixture_budget_max_write_units',
      sql`${t.maxWriteUnits} >= 0 AND ${t.maxWriteUnits} <= ${INT31_MAX}`,
    ),
    check(
      'library_fixture_budget_max_logical_bytes',
      sql`${t.maxLogicalBytes} >= 0`,
    ),
    check(
      'library_fixture_budget_opening_count',
      sql`${t.openingCount} >= 0 AND ${t.openingCount} <= ${t.maxOpeningIntents}`,
    ),
    check(
      'library_fixture_budget_operation_count',
      sql`${t.operationCount} >= 0 AND ${t.operationCount} <= ${t.maxOperationKeys}`,
    ),
    check(
      'library_fixture_budget_reference_count',
      sql`${t.referenceCount} >= 0 AND ${t.referenceCount} <= ${t.maxReferenceIntents}`,
    ),
    check(
      'library_fixture_budget_write_units_charged',
      sql`${t.writeUnitsCharged} >= 0 AND ${t.writeUnitsCharged} <= ${t.maxWriteUnits}`,
    ),
    check(
      'library_fixture_budget_logical_bytes_charged',
      sql`${t.logicalBytesCharged} >= 0 AND ${t.logicalBytesCharged} <= ${t.maxLogicalBytes}`,
    ),
  ],
);

export const libraryOpeningPreparation = pgTable(
  'library_opening_preparation',
  {
    id: uuid('id').primaryKey(),
    reservedCampaignId: uuid('reserved_campaign_id').notNull(),
    ownerId: text('owner_id').notNull(),
    clientKey: text('client_key').notNull(),
    requestDigest: text('request_digest').notNull(),
    requestCanonical: text('request_canonical').notNull(),
    reservedOperationId: uuid('reserved_operation_id').notNull(),
    reservedMissionId: uuid('reserved_mission_id').notNull(),
    reservedSceneId: uuid('reserved_scene_id').notNull(),
    reservedLibraryId: uuid('reserved_library_id').notNull(),
    reservedGenesisRootId: uuid('reserved_genesis_root_id').notNull(),
    reservedAttachmentSetId: uuid('reserved_attachment_set_id').notNull(),
    reservedStoryAttachmentId: uuid('reserved_story_attachment_id').notNull(),
    scopeId: uuid('scope_id').notNull(),
    namespaceDigest: text('namespace_digest').notNull(),
    budgetId: uuid('budget_id').notNull(),
    sourceGrantSelection: jsonb('source_grant_selection').notNull().$type<unknown>(),
    status: text('status').notNull(),
    verifiedPreparationDigest: text('verified_preparation_digest'),
    attemptCount: integer('attempt_count').notNull(),
    permitState: jsonb('permit_state').notNull().$type<unknown>(),
  },
  (t) => [
    unique('library_opening_preparation_reserved_campaign_id').on(
      t.reservedCampaignId,
    ),
    unique('library_opening_preparation_owner_client_key').on(
      t.ownerId,
      t.clientKey,
    ),
    check(
      'library_opening_preparation_request_digest_hex',
      sql`${t.requestDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_opening_preparation_namespace_digest_hex',
      sql`${t.namespaceDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_opening_preparation_verified_preparation_digest_hex',
      sql`${t.verifiedPreparationDigest} IS NULL OR ${t.verifiedPreparationDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_opening_preparation_attempt_count',
      sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= 2`,
    ),
    check(
      'library_opening_preparation_status',
      sql`${t.status} IN ('reserved', 'verified', 'admitted', 'refused', 'quarantined')`,
    ),
    foreignKey({
      name: 'library_opening_preparation_scope_digest_pair_fk',
      columns: [t.scopeId, t.namespaceDigest],
      foreignColumns: [libraryScope.id, libraryScope.namespaceDigest],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_opening_preparation_budget_id_fk',
      columns: [t.budgetId],
      foreignColumns: [libraryFixtureBudget.id],
    }).onDelete('restrict'),
  ],
);

export const libraryReferencePreparation = pgTable(
  'library_reference_preparation',
  {
    id: uuid('id').primaryKey(),
    authorId: text('author_id').notNull(),
    clientKey: text('client_key').notNull(),
    libraryId: uuid('library_id').notNull(),
    referencePurpose: text('reference_purpose').notNull(),
    scopeId: uuid('scope_id').notNull(),
    namespaceDigest: text('namespace_digest').notNull(),
    parentLibraryId: uuid('parent_library_id'),
    parentOrdinal: integer('parent_ordinal'),
    parentRootId: uuid('parent_root_id'),
    reservedRootId: uuid('reserved_root_id').notNull(),
    reservedReleaseId: uuid('reserved_release_id').notNull(),
    releaseLabel: text('release_label').notNull(),
    requestCanonical: text('request_canonical').notNull(),
    requestDigest: text('request_digest').notNull(),
    expectedAuthorBinding: jsonb('expected_author_binding').notNull().$type<unknown>(),
    budgetId: uuid('budget_id').notNull(),
    status: text('status').notNull(),
    verifiedReceiptDigest: text('verified_receipt_digest'),
    attemptCount: integer('attempt_count').notNull(),
    permitState: jsonb('permit_state').notNull().$type<unknown>(),
  },
  (t) => [
    unique('library_reference_preparation_reserved_root_id').on(t.reservedRootId),
    unique('library_reference_preparation_reserved_release_id').on(
      t.reservedReleaseId,
    ),
    uniqueIndex('library_reference_preparation_unresolved_lane')
      .on(t.libraryId)
      .where(
        sql`${t.status} IN ('reserved', 'verified', 'quarantined')`,
      ),
    check(
      'library_reference_preparation_reference_purpose',
      sql`${t.referencePurpose} IN ('world', 'rules')`,
    ),
    check(
      'library_reference_preparation_namespace_digest_hex',
      sql`${t.namespaceDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_reference_preparation_request_digest_hex',
      sql`${t.requestDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_reference_preparation_verified_receipt_digest_hex',
      sql`${t.verifiedReceiptDigest} IS NULL OR ${t.verifiedReceiptDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_reference_preparation_parent_all_or_none',
      sql`(${t.parentLibraryId} IS NULL AND ${t.parentOrdinal} IS NULL AND ${t.parentRootId} IS NULL) OR (${t.parentLibraryId} IS NOT NULL AND ${t.parentOrdinal} IS NOT NULL AND ${t.parentRootId} IS NOT NULL)`,
    ),
    check(
      'library_reference_preparation_parent_ordinal',
      sql`${t.parentOrdinal} IS NULL OR (${t.parentOrdinal} >= 0 AND ${t.parentOrdinal} <= ${INT31_MAX})`,
    ),
    check(
      'library_reference_preparation_attempt_count',
      sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= 2`,
    ),
    check(
      'library_reference_preparation_status',
      sql`${t.status} IN ('reserved', 'verified', 'admitted', 'quarantined')`,
    ),
    foreignKey({
      name: 'library_reference_preparation_scope_digest_pair_fk',
      columns: [t.scopeId, t.namespaceDigest],
      foreignColumns: [libraryScope.id, libraryScope.namespaceDigest],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_reference_preparation_collection_scope_pair_fk',
      columns: [t.libraryId, t.scopeId],
      foreignColumns: [libraryCollection.id, libraryCollection.scopeId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_reference_preparation_budget_id_fk',
      columns: [t.budgetId],
      foreignColumns: [libraryFixtureBudget.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_reference_preparation_parent_root_triple_fk',
      columns: [t.parentLibraryId, t.parentOrdinal, t.parentRootId],
      foreignColumns: [
        libraryRoot.libraryId,
        libraryRoot.ordinal,
        libraryRoot.id,
      ],
    }).onDelete('restrict'),
  ],
);

export const libraryBudgetCharge = pgTable(
  'library_budget_charge',
  {
    id: uuid('id').primaryKey(),
    budgetId: uuid('budget_id').notNull(),
    chargeKind: text('charge_kind').notNull(),
    logicalKey: uuid('logical_key').notNull(),
    bindingCanonical: text('binding_canonical').notNull(),
    bindingDigest: text('binding_digest').notNull(),
    units: integer('units').notNull(),
    chargedBytes: bigint('charged_bytes', { mode: 'bigint' }).notNull(),
  },
  (t) => [
    unique('library_budget_charge_budget_kind_logical_key').on(
      t.budgetId,
      t.chargeKind,
      t.logicalKey,
    ),
    check(
      'library_budget_charge_binding_digest_hex',
      sql`${t.bindingDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_budget_charge_kind',
      sql`${t.chargeKind} IN ('opening', 'reference', 'operation')`,
    ),
    check(
      'library_budget_charge_units',
      sql`${t.units} >= 0 AND ${t.units} <= 33`,
    ),
    check(
      'library_budget_charge_charged_bytes',
      sql`${t.chargedBytes} >= 0`,
    ),
    foreignKey({
      name: 'library_budget_charge_budget_id_fk',
      columns: [t.budgetId],
      foreignColumns: [libraryFixtureBudget.id],
    }).onDelete('restrict'),
  ],
);