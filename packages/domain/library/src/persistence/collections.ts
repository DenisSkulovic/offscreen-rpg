import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  unique,
  foreignKey,
  check,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { INT31_MAX, GENERATION_MAX, cText } from './schema-primitives.js';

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
