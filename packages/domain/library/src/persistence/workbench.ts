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
  primaryKey,
} from 'drizzle-orm/pg-core';
import {
  libraryScope,
  libraryCollection,
  libraryRoot,
  libraryMemberVersion,
} from './collections.js';
import { libraryAttachmentSet } from './attachments.js';
import { INT31_MAX, GENERATION_MAX, cText } from './schema-primitives.js';

export const libraryStage = pgTable(
  'library_stage',
  {
    id: uuid('id').primaryKey(),
    missionId: uuid('mission_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    campaignId: uuid('campaign_id').notNull(),
    ownerId: text('owner_id').notNull(),
    storyLibraryId: uuid('story_library_id').notNull(),
    storyOrdinal: integer('story_ordinal').notNull(),
    storyRootId: uuid('story_root_id').notNull(),
    attachmentSetId: uuid('attachment_set_id').notNull(),
    storyScopeId: uuid('story_scope_id').notNull(),
    capturedGrantTuples: jsonb('captured_grant_tuples').notNull().$type<unknown>(),
    fence: integer('fence').notNull(),
    state: text('state').notNull(),
    pendingInvocationId: uuid('pending_invocation_id'),
  },
  (t) => [
    unique('library_stage_mission_id').on(t.missionId),
    unique('library_stage_operation_id').on(t.operationId),
    unique('library_stage_id_mission_id').on(t.id, t.missionId),
    unique('library_stage_id_story_scope_id').on(t.id, t.storyScopeId),
    check(
      'library_stage_fence',
      sql`${t.fence} >= 0 AND ${t.fence} <= ${INT31_MAX}`,
    ),
    check(
      'library_stage_state',
      sql`${t.state} IN ('open', 'sealed', 'adopted', 'abandoned')`,
    ),
    foreignKey({
      name: 'library_stage_story_root_triple_fk',
      columns: [t.storyLibraryId, t.storyOrdinal, t.storyRootId],
      foreignColumns: [
        libraryRoot.libraryId,
        libraryRoot.ordinal,
        libraryRoot.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_stage_attachment_set_story_pair_fk',
      columns: [t.attachmentSetId, t.storyLibraryId],
      foreignColumns: [
        libraryAttachmentSet.id,
        libraryAttachmentSet.storyLibraryId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_stage_collection_scope_pair_fk',
      columns: [t.storyLibraryId, t.storyScopeId],
      foreignColumns: [libraryCollection.id, libraryCollection.scopeId],
    }).onDelete('restrict'),
  ],
);

export const libraryMutation = pgTable(
  'library_mutation',
  {
    stageId: uuid('stage_id').notNull(),
    invocationId: uuid('invocation_id').notNull(),
    requestDigest: text('request_digest').notNull(),
    requestCanonical: text('request_canonical').notNull(),
    scopeId: uuid('scope_id').notNull(),
    namespaceDigest: text('namespace_digest').notNull(),
    expectedFence: integer('expected_fence').notNull(),
    reservedArtifactId: uuid('reserved_artifact_id'),
    reservedDocumentId: uuid('reserved_document_id'),
    reservedArtifactVersionId: uuid('reserved_artifact_version_id'),
    baseArtifactId: uuid('base_artifact_id'),
    baseArtifactVersionId: uuid('base_artifact_version_id'),
    baseLibraryId: uuid('base_library_id'),
    baseSlotId: uuid('base_slot_id'),
    baseMemberVersionId: uuid('base_member_version_id'),
    status: text('status').notNull(),
    settledFence: integer('settled_fence'),
    settledDigest: text('settled_digest'),
    outcomeCode: text('outcome_code'),
    attemptCount: integer('attempt_count').notNull(),
    permitState: jsonb('permit_state').notNull().$type<unknown>(),
  },
  (t) => [
    primaryKey({
      name: 'library_mutation_pkey',
      columns: [t.stageId, t.invocationId],
    }),
    uniqueIndex('library_mutation_stage_pending')
      .on(t.stageId)
      .where(sql`${t.status} = 'pending'`),
    uniqueIndex('library_mutation_reserved_artifact_version_id')
      .on(t.reservedArtifactVersionId)
      .where(sql`${t.reservedArtifactVersionId} IS NOT NULL`),
    check(
      'library_mutation_request_digest_hex',
      sql`${t.requestDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_mutation_namespace_digest_hex',
      sql`${t.namespaceDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_mutation_expected_fence',
      sql`${t.expectedFence} >= 0 AND ${t.expectedFence} <= ${INT31_MAX}`,
    ),
    check(
      'library_mutation_settled_fence',
      sql`${t.settledFence} IS NULL OR (${t.settledFence} >= 0 AND ${t.settledFence} <= ${INT31_MAX})`,
    ),
    check(
      'library_mutation_settled_digest_hex',
      sql`${t.settledDigest} IS NULL OR ${t.settledDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_mutation_attempt_count',
      sql`${t.attemptCount} >= 0 AND ${t.attemptCount} <= 2`,
    ),
    check(
      'library_mutation_status',
      sql`${t.status} IN ('pending', 'applied', 'discarded', 'refused', 'quarantined')`,
    ),
    check(
      'library_mutation_base_artifact_all_or_none',
      sql`(${t.baseArtifactId} IS NULL AND ${t.baseArtifactVersionId} IS NULL) OR (${t.baseArtifactId} IS NOT NULL AND ${t.baseArtifactVersionId} IS NOT NULL)`,
    ),
    check(
      'library_mutation_base_member_all_or_none',
      sql`(${t.baseLibraryId} IS NULL AND ${t.baseSlotId} IS NULL AND ${t.baseMemberVersionId} IS NULL) OR (${t.baseLibraryId} IS NOT NULL AND ${t.baseSlotId} IS NOT NULL AND ${t.baseMemberVersionId} IS NOT NULL)`,
    ),
    foreignKey({
      name: 'library_mutation_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_mutation_stage_scope_pair_fk',
      columns: [t.stageId, t.scopeId],
      foreignColumns: [libraryStage.id, libraryStage.storyScopeId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_mutation_scope_digest_pair_fk',
      columns: [t.scopeId, t.namespaceDigest],
      foreignColumns: [libraryScope.id, libraryScope.namespaceDigest],
    }).onDelete('restrict'),
  ],
);

export const libraryArtifactVersion = pgTable(
  'library_artifact_version',
  {
    stageId: uuid('stage_id').notNull(),
    artifactId: uuid('artifact_id').notNull(),
    versionId: uuid('version_id').notNull(),
    kind: text('kind').notNull(),
    scopeId: uuid('scope_id').notNull(),
    documentId: uuid('document_id').notNull(),
    revisionId: text('revision_id').notNull(),
    generation: bigint('generation', { mode: 'bigint' }).notNull(),
    targetPath: cText('target_path'),
    targetSlotId: uuid('target_slot_id'),
    targetBaseLibraryId: uuid('target_base_library_id'),
    targetBaseSlotId: uuid('target_base_slot_id'),
    targetBaseVersionId: uuid('target_base_version_id'),
    baseRootLibraryId: uuid('base_root_library_id'),
    baseRootOrdinal: integer('base_root_ordinal'),
    baseRootId: uuid('base_root_id'),
    metadata: jsonb('metadata').notNull().$type<unknown>(),
    creatingInvocationId: uuid('creating_invocation_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'library_artifact_version_pkey',
      columns: [t.stageId, t.artifactId, t.versionId],
    }),
    unique('library_artifact_version_version_id').on(t.versionId),
    check(
      'library_artifact_version_revision_id_sha256',
      sql`${t.revisionId} ~ '^[0-9a-f]{64}$'`,
    ),
    check('library_artifact_version_kind', sql`${t.kind} IN ('scratch', 'candidate')`),
    check(
      'library_artifact_version_generation',
      sql`${t.generation} >= 1 AND ${t.generation} <= ${GENERATION_MAX}`,
    ),
    check(
      'library_artifact_version_base_root_all_or_none',
      sql`(${t.baseRootLibraryId} IS NULL AND ${t.baseRootOrdinal} IS NULL AND ${t.baseRootId} IS NULL) OR (${t.baseRootLibraryId} IS NOT NULL AND ${t.baseRootOrdinal} IS NOT NULL AND ${t.baseRootId} IS NOT NULL)`,
    ),
    check(
      'library_artifact_version_target_base_all_or_none',
      sql`(${t.targetBaseLibraryId} IS NULL AND ${t.targetBaseSlotId} IS NULL AND ${t.targetBaseVersionId} IS NULL) OR (${t.targetBaseLibraryId} IS NOT NULL AND ${t.targetBaseSlotId} IS NOT NULL AND ${t.targetBaseVersionId} IS NOT NULL)`,
    ),
    foreignKey({
      name: 'library_artifact_version_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_artifact_version_stage_scope_pair_fk',
      columns: [t.stageId, t.scopeId],
      foreignColumns: [libraryStage.id, libraryStage.storyScopeId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_artifact_version_creating_invocation_fk',
      columns: [t.stageId, t.creatingInvocationId],
      foreignColumns: [libraryMutation.stageId, libraryMutation.invocationId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_artifact_version_base_root_triple_fk',
      columns: [t.baseRootLibraryId, t.baseRootOrdinal, t.baseRootId],
      foreignColumns: [
        libraryRoot.libraryId,
        libraryRoot.ordinal,
        libraryRoot.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_artifact_version_target_base_version_fk',
      columns: [
        t.targetBaseLibraryId,
        t.targetBaseSlotId,
        t.targetBaseVersionId,
      ],
      foreignColumns: [
        libraryMemberVersion.libraryId,
        libraryMemberVersion.slotId,
        libraryMemberVersion.id,
      ],
    }).onDelete('restrict'),
  ],
);

export const libraryActiveArtifact = pgTable(
  'library_active_artifact',
  {
    stageId: uuid('stage_id').notNull(),
    artifactId: uuid('artifact_id').notNull(),
    versionId: uuid('version_id').notNull(),
    targetPath: cText('target_path'),
    targetSlotId: uuid('target_slot_id'),
  },
  (t) => [
    primaryKey({
      name: 'library_active_artifact_pkey',
      columns: [t.stageId, t.artifactId],
    }),
    uniqueIndex('library_active_artifact_stage_target_path')
      .on(t.stageId, t.targetPath)
      .where(sql`${t.targetPath} IS NOT NULL`),
    uniqueIndex('library_active_artifact_stage_target_slot_id')
      .on(t.stageId, t.targetSlotId)
      .where(sql`${t.targetSlotId} IS NOT NULL`),
    foreignKey({
      name: 'library_active_artifact_stage_id_fk',
      columns: [t.stageId],
      foreignColumns: [libraryStage.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_active_artifact_version_triple_fk',
      columns: [t.stageId, t.artifactId, t.versionId],
      foreignColumns: [
        libraryArtifactVersion.stageId,
        libraryArtifactVersion.artifactId,
        libraryArtifactVersion.versionId,
      ],
    }).onDelete('restrict'),
  ],
);
