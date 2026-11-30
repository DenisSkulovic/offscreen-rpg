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
  customType,
} from 'drizzle-orm/pg-core';

const INT31_MAX = 2_147_483_647;
const GENERATION_MAX = 9_007_199_254_740_991;

const cText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text COLLATE "C"',
});

export const libraryScope = pgTable(
  'library_scope',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').notNull(),
    reservationIntentId: uuid('reservation_intent_id').notNull(),
    namespaceDescriptor: text('namespace_descriptor').notNull(),
    namespaceDigest: text('namespace_digest').notNull(),
    deploymentId: uuid('deployment_id').notNull(),
    bucket: text('bucket').notNull(),
  },
  (t) => [
    unique('library_scope_namespace_digest').on(t.namespaceDigest),
    unique('library_scope_reservation_intent_id').on(t.reservationIntentId),
    unique('library_scope_id_namespace_digest').on(t.id, t.namespaceDigest),
    unique('library_scope_deployment_id_bucket').on(t.deploymentId, t.bucket),
    check('library_scope_kind', sql`${t.kind} IN ('story', 'reference')`),
    check(
      'library_scope_namespace_digest_hex',
      sql`${t.namespaceDigest} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

export const libraryCollection = pgTable(
  'library_collection',
  {
    id: uuid('id').primaryKey(),
    scopeId: uuid('scope_id').notNull(),
    kind: text('kind').notNull(),
    campaignId: uuid('campaign_id'),
    ownerId: text('owner_id'),
    referencePurpose: text('reference_purpose'),
  },
  (t) => [
    unique('library_collection_scope_id').on(t.scopeId),
    unique('library_collection_id_scope_id').on(t.id, t.scopeId),
    unique('library_collection_campaign_id').on(t.campaignId),
    check('library_collection_kind', sql`${t.kind} IN ('story', 'reference')`),
    check(
      'library_collection_kind_binding',
      sql`(${t.kind} = 'story' AND ${t.campaignId} IS NOT NULL AND ${t.referencePurpose} IS NULL AND ${t.ownerId} IS NULL) OR (${t.kind} = 'reference' AND ${t.campaignId} IS NULL AND ${t.referencePurpose} IS NOT NULL AND ${t.ownerId} IS NOT NULL)`,
    ),
    check(
      'library_collection_reference_purpose',
      sql`${t.referencePurpose} IS NULL OR ${t.referencePurpose} IN ('world', 'rules')`,
    ),
    foreignKey({
      name: 'library_collection_scope_id_fk',
      columns: [t.scopeId],
      foreignColumns: [libraryScope.id],
    }).onDelete('restrict'),
  ],
);

export const libraryRoot = pgTable(
  'library_root',
  {
    libraryId: uuid('library_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    id: uuid('id').notNull(),
    digest: text('digest').notNull(),
    format: text('format').notNull(),
    parentOrdinal: integer('parent_ordinal'),
    parentId: uuid('parent_id'),
    memberCount: integer('member_count').notNull(),
    deltaMetadata: jsonb('delta_metadata').notNull().$type<unknown>(),
  },
  (t) => [
    primaryKey({
      name: 'library_root_pkey',
      columns: [t.libraryId, t.ordinal],
    }),
    unique('library_root_id').on(t.id),
    unique('library_root_library_id_ordinal_id').on(t.libraryId, t.ordinal, t.id),
    check(
      'library_root_digest_hex',
      sql`${t.digest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_root_ordinal',
      sql`${t.ordinal} >= 0 AND ${t.ordinal} <= ${INT31_MAX}`,
    ),
    check(
      'library_root_member_count',
      sql`${t.memberCount} >= 0 AND ${t.memberCount} <= ${INT31_MAX}`,
    ),
    check(
      'library_root_parent_all_or_none',
      sql`(${t.parentOrdinal} IS NULL AND ${t.parentId} IS NULL) OR (${t.parentOrdinal} IS NOT NULL AND ${t.parentId} IS NOT NULL)`,
    ),
    check(
      'library_root_predecessor',
      sql`(${t.ordinal} = 0 AND ${t.parentOrdinal} IS NULL AND ${t.parentId} IS NULL) OR (${t.ordinal} > 0 AND ${t.parentOrdinal} IS NOT NULL AND ${t.parentId} IS NOT NULL AND ${t.parentOrdinal} = ${t.ordinal} - 1)`,
    ),
    foreignKey({
      name: 'library_root_library_id_fk',
      columns: [t.libraryId],
      foreignColumns: [libraryCollection.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_root_predecessor_fk',
      columns: [t.libraryId, t.parentOrdinal, t.parentId],
      foreignColumns: [t.libraryId, t.ordinal, t.id],
    }).onDelete('restrict'),
  ],
);

export const libraryMemberSlot = pgTable(
  'library_member_slot',
  {
    libraryId: uuid('library_id').notNull(),
    id: uuid('id').notNull(),
    scopeId: uuid('scope_id').notNull(),
    documentId: uuid('document_id').notNull(),
    path: cText('path').notNull(),
    bornOrdinal: integer('born_ordinal').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'library_member_slot_pkey',
      columns: [t.libraryId, t.id],
    }),
    unique('library_member_slot_library_id_path').on(t.libraryId, t.path),
    unique('library_member_slot_library_id_scope_id_document_id').on(
      t.libraryId,
      t.scopeId,
      t.documentId,
    ),
    unique('library_member_slot_library_id_id_scope_id_document_id').on(
      t.libraryId,
      t.id,
      t.scopeId,
      t.documentId,
    ),
    check(
      'library_member_slot_born_ordinal',
      sql`${t.bornOrdinal} >= 0 AND ${t.bornOrdinal} <= ${INT31_MAX}`,
    ),
    foreignKey({
      name: 'library_member_slot_collection_scope_fk',
      columns: [t.libraryId, t.scopeId],
      foreignColumns: [libraryCollection.id, libraryCollection.scopeId],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_member_slot_born_root_fk',
      columns: [t.libraryId, t.bornOrdinal],
      foreignColumns: [libraryRoot.libraryId, libraryRoot.ordinal],
    }).onDelete('restrict'),
  ],
);

export const libraryMemberVersion = pgTable(
  'library_member_version',
  {
    libraryId: uuid('library_id').notNull(),
    slotId: uuid('slot_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    id: uuid('id').notNull(),
    scopeId: uuid('scope_id').notNull(),
    documentId: uuid('document_id').notNull(),
    revisionId: text('revision_id').notNull(),
    generation: bigint('generation', { mode: 'bigint' }).notNull(),
    title: text('title').notNull(),
    role: text('role').notNull(),
    authority: text('authority').notNull(),
    visibility: text('visibility').notNull(),
    provenance: jsonb('provenance').notNull().$type<unknown>(),
  },
  (t) => [
    primaryKey({
      name: 'library_member_version_pkey',
      columns: [t.libraryId, t.slotId, t.ordinal],
    }),
    unique('library_member_version_id').on(t.id),
    unique('library_member_version_library_id_slot_id_id').on(
      t.libraryId,
      t.slotId,
      t.id,
    ),
    check(
      'library_member_version_revision_id_sha256',
      sql`${t.revisionId} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'library_member_version_ordinal',
      sql`${t.ordinal} >= 0 AND ${t.ordinal} <= ${INT31_MAX}`,
    ),
    check(
      'library_member_version_generation',
      sql`${t.generation} >= 1 AND ${t.generation} <= ${GENERATION_MAX}`,
    ),
    foreignKey({
      name: 'library_member_version_slot_quadruple_fk',
      columns: [t.libraryId, t.slotId, t.scopeId, t.documentId],
      foreignColumns: [
        libraryMemberSlot.libraryId,
        libraryMemberSlot.id,
        libraryMemberSlot.scopeId,
        libraryMemberSlot.documentId,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_member_version_admitted_root_fk',
      columns: [t.libraryId, t.ordinal],
      foreignColumns: [libraryRoot.libraryId, libraryRoot.ordinal],
    }).onDelete('restrict'),
  ],
);

export const libraryRelease = pgTable(
  'library_release',
  {
    id: uuid('id').primaryKey(),
    libraryId: uuid('library_id').notNull(),
    ordinal: integer('ordinal').notNull(),
    rootId: uuid('root_id').notNull(),
    label: text('label').notNull(),
    eligibility: text('eligibility').notNull(),
    epoch: integer('epoch').notNull(),
  },
  (t) => [
    unique('library_release_library_id_ordinal').on(t.libraryId, t.ordinal),
    check(
      'library_release_ordinal',
      sql`${t.ordinal} >= 0 AND ${t.ordinal} <= ${INT31_MAX}`,
    ),
    check(
      'library_release_eligibility',
      sql`${t.eligibility} IN ('active', 'withdrawn')`,
    ),
    check(
      'library_release_epoch',
      sql`${t.epoch} >= 1 AND ${t.epoch} <= ${INT31_MAX}`,
    ),
    foreignKey({
      name: 'library_release_root_triple_fk',
      columns: [t.libraryId, t.ordinal, t.rootId],
      foreignColumns: [
        libraryRoot.libraryId,
        libraryRoot.ordinal,
        libraryRoot.id,
      ],
    }).onDelete('restrict'),
  ],
);

export const libraryAttachmentSet = pgTable(
  'library_attachment_set',
  {
    id: uuid('id').primaryKey(),
    storyLibraryId: uuid('story_library_id').notNull(),
    digest: text('digest').notNull(),
    format: text('format').notNull(),
    storyAttachmentId: uuid('story_attachment_id').notNull(),
  },
  (t) => [
    unique('library_attachment_set_story_library_id').on(t.storyLibraryId),
    unique('library_attachment_set_id_story_library_id').on(
      t.id,
      t.storyLibraryId,
    ),
    check(
      'library_attachment_set_digest_hex',
      sql`${t.digest} ~ '^[0-9a-f]{64}$'`,
    ),
    foreignKey({
      name: 'library_attachment_set_story_library_id_fk',
      columns: [t.storyLibraryId],
      foreignColumns: [libraryCollection.id],
    }).onDelete('restrict'),
  ],
);

export const libraryAttachment = pgTable(
  'library_attachment',
  {
    setId: uuid('set_id').notNull(),
    id: uuid('id').notNull(),
    alias: text('alias').notNull(),
    purpose: text('purpose').notNull(),
    releaseId: uuid('release_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'library_attachment_pkey',
      columns: [t.setId, t.id],
    }),
    unique('library_attachment_set_id_alias').on(t.setId, t.alias),
    check('library_attachment_purpose', sql`${t.purpose} IN ('world', 'rules')`),
    foreignKey({
      name: 'library_attachment_set_id_fk',
      columns: [t.setId],
      foreignColumns: [libraryAttachmentSet.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'library_attachment_release_id_fk',
      columns: [t.releaseId],
      foreignColumns: [libraryRelease.id],
    }).onDelete('restrict'),
  ],
);

export const libraryAttachmentGrant = pgTable(
  'library_attachment_grant',
  {
    setId: uuid('set_id').notNull(),
    attachmentId: uuid('attachment_id').notNull(),
    grantId: uuid('grant_id').notNull(),
    state: text('state').notNull(),
    epoch: integer('epoch').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'library_attachment_grant_pkey',
      columns: [t.setId, t.attachmentId],
    }),
    unique('library_attachment_grant_grant_id').on(t.grantId),
    check(
      'library_attachment_grant_state',
      sql`${t.state} IN ('active', 'revoked')`,
    ),
    check(
      'library_attachment_grant_epoch',
      sql`${t.epoch} >= 1 AND ${t.epoch} <= ${INT31_MAX}`,
    ),
    foreignKey({
      name: 'library_attachment_grant_attachment_pair_fk',
      columns: [t.setId, t.attachmentId],
      foreignColumns: [libraryAttachment.setId, libraryAttachment.id],
    }).onDelete('restrict'),
  ],
);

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