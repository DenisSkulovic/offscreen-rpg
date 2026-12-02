import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  jsonb,
  unique,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { libraryScope, libraryRoot, libraryMemberVersion } from './collections.js';
import { libraryStage } from './workbench.js';
import { INT31_MAX } from './schema-primitives.js';

export const librarySeal = pgTable(
  'library_seal',
  {
    stageId: uuid('stage_id').primaryKey(),
    id: uuid('id').notNull(),
    digest: text('digest').notNull(),
    fence: integer('fence').notNull(),
    bodyRefId: uuid('body_ref_id').notNull(),
    bodyDigest: text('body_digest').notNull(),
    selectedArtifactVersions: jsonb('selected_artifact_versions')
      .notNull()
      .$type<unknown>(),
    capturedGrantTuples: jsonb('captured_grant_tuples').notNull().$type<unknown>(),
    evidence: jsonb('evidence').notNull().$type<unknown>(),
  },
  (t) => [
    unique('library_seal_id').on(t.id),
    unique('library_seal_digest').on(t.digest),
    unique('library_seal_stage_id_id').on(t.stageId, t.id),
    check(
      'library_seal_digest_hex',
      sql`${t.digest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_seal_body_digest_hex',
      sql`${t.bodyDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_seal_fence',
      sql`${t.fence} >= 0 AND ${t.fence} <= ${INT31_MAX}`,
    ),
    foreignKey({
      name: 'library_seal_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
  ],
);

export const libraryPreparation = pgTable(
  'library_preparation',
  {
    stageId: uuid('stage_id').primaryKey(),
    id: uuid('id').notNull(),
    sealId: uuid('seal_id').notNull(),
    scopeId: uuid('scope_id').notNull(),
    namespaceDigest: text('namespace_digest').notNull(),
    requestCanonical: text('request_canonical').notNull(),
    requestDigest: text('request_digest').notNull(),
    resultRefId: uuid('result_ref_id').notNull(),
    resultDigest: text('result_digest').notNull(),
    bodyRefId: uuid('body_ref_id').notNull(),
    bodyDigest: text('body_digest').notNull(),
    reservedRootId: uuid('reserved_root_id').notNull(),
    reservedPassageSlotId: uuid('reserved_passage_slot_id').notNull(),
    reservedPassageMemberVersionId: uuid('reserved_passage_member_version_id')
      .notNull(),
    sparseDelta: jsonb('sparse_delta').notNull().$type<unknown>(),
    status: text('status').notNull(),
    verifiedReceiptDigest: text('verified_receipt_digest'),
    attemptCount: integer('attempt_count').notNull(),
    permitState: jsonb('permit_state').notNull().$type<unknown>(),
  },
  (t) => [
    unique('library_preparation_id').on(t.id),
    unique('library_preparation_stage_id_id').on(t.stageId, t.id),
    check(
      'library_preparation_namespace_digest_hex',
      sql`${t.namespaceDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_preparation_request_digest_hex',
      sql`${t.requestDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_preparation_result_digest_hex',
      sql`${t.resultDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_preparation_body_digest_hex',
      sql`${t.bodyDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_preparation_verified_receipt_digest_hex',
      sql`${t.verifiedReceiptDigest} IS NULL OR ${t.verifiedReceiptDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_preparation_attempt_count',
      sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= 2`,
    ),
    check(
      'library_preparation_status',
      sql`${t.status} IN ('reserved', 'verified', 'quarantined')`,
    ),
    foreignKey({
      name: 'library_preparation_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_preparation_seal_stage_id_pair_fk',
      columns: [t.stageId, t.sealId],
      foreignColumns: [librarySeal.stageId, librarySeal.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_preparation_scope_digest_pair_fk',
      columns: [t.scopeId, t.namespaceDigest],
      foreignColumns: [libraryScope.id, libraryScope.namespaceDigest],
    }).onDelete('restrict'),
  ],
);

export const libraryAdoption = pgTable(
  'library_adoption',
  {
    stageId: uuid('stage_id').primaryKey(),
    receiptId: uuid('receipt_id').notNull(),
    receiptDigest: text('receipt_digest').notNull(),
    preparationId: uuid('preparation_id').notNull(),
    admittedLibraryId: uuid('admitted_library_id').notNull(),
    admittedOrdinal: integer('admitted_ordinal').notNull(),
    admittedRootId: uuid('admitted_root_id').notNull(),
    passageLibraryId: uuid('passage_library_id').notNull(),
    passageSlotId: uuid('passage_slot_id').notNull(),
    passageMemberVersionId: uuid('passage_member_version_id').notNull(),
  },
  (t) => [
    unique('library_adoption_receipt_id').on(t.receiptId),
    unique('library_adoption_receipt_digest').on(t.receiptDigest),
    check(
      'library_adoption_receipt_digest_hex',
      sql`${t.receiptDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_adoption_admitted_ordinal',
      sql`${t.admittedOrdinal} >= 0 AND ${t.admittedOrdinal} <= ${INT31_MAX}`,
    ),
    foreignKey({
      name: 'library_adoption_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_adoption_preparation_stage_id_pair_fk',
      columns: [t.stageId, t.preparationId],
      foreignColumns: [libraryPreparation.stageId, libraryPreparation.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_adoption_admitted_root_triple_fk',
      columns: [t.admittedLibraryId, t.admittedOrdinal, t.admittedRootId],
      foreignColumns: [
        libraryRoot.libraryId,
        libraryRoot.ordinal,
        libraryRoot.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_adoption_passage_member_version_fk',
      columns: [
        t.passageLibraryId,
        t.passageSlotId,
        t.passageMemberVersionId,
      ],
      foreignColumns: [
        libraryMemberVersion.libraryId,
        libraryMemberVersion.slotId,
        libraryMemberVersion.id,
      ],
    }).onDelete('restrict'),
  ],
);
