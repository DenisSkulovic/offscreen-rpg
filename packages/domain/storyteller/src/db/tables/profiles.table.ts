import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { hex64, ts } from './columns.table.js';

export type ProfileKind = 'custom' | 'builtin';
export type MemberRole = 'OWNER' | 'EDITOR' | 'READER';

export const storytellerProfile = pgTable(
  'storyteller_profile',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').$type<ProfileKind>().notNull(),
    builtinKey: text('builtin_key'),
    isPublic: boolean('is_public').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('storyteller_profile_builtin_key_key').on(t.builtinKey),
    check(
      'storyteller_profile_kind_check',
      sql`${t.kind} in ('custom', 'builtin')`,
    ),
    check(
      'storyteller_profile_builtin_key_check',
      sql`(${t.kind} = 'builtin') = (${t.builtinKey} is not null)`,
    ),
  ],
);

export const storytellerProfileRevision = pgTable(
  'storyteller_profile_revision',
  {
    id: uuid('id').primaryKey(),
    profileId: uuid('profile_id').notNull(),
    revision: integer('revision').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    bodySha256: text('body_sha256').notNull(),
    presentation: jsonb('presentation').notNull().default({}),
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('storyteller_profile_revision_profile_id_revision_key').on(
      t.profileId,
      t.revision,
    ),
    // Target of Stories' composite FK (profile_id, profile_revision_id), so a
    // configuration can only pin a revision of the profile it names.
    unique('storyteller_profile_revision_profile_id_id_key').on(
      t.profileId,
      t.id,
    ),
    foreignKey({
      name: 'storyteller_profile_revision_profile_id_fkey',
      columns: [t.profileId],
      foreignColumns: [storytellerProfile.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'storyteller_profile_revision_revision_check',
      sql`${t.revision} > 0`,
    ),
    check(
      'storyteller_profile_revision_body_sha256_check',
      hex64('body_sha256'),
    ),
    check(
      'storyteller_profile_revision_name_check',
      sql`char_length(${t.name}) between 1 and 120 and btrim(${t.name}) <> ''`,
    ),
    check(
      'storyteller_profile_revision_description_check',
      sql`char_length(${t.description}) <= 512`,
    ),
    check(
      'storyteller_profile_revision_body_check',
      sql`octet_length(${t.body}) between 1 and 8192 and btrim(${t.body}) <> ''`,
    ),
    check(
      'storyteller_profile_revision_created_by_check',
      sql`char_length(${t.createdBy}) between 1 and 256`,
    ),
  ],
);

export const storytellerProfileMember = pgTable(
  'storyteller_profile_member',
  {
    profileId: uuid('profile_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').$type<MemberRole>().notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'storyteller_profile_member_pkey',
      columns: [t.profileId, t.userId],
    }),
    foreignKey({
      name: 'storyteller_profile_member_profile_id_fkey',
      columns: [t.profileId],
      foreignColumns: [storytellerProfile.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('storyteller_profile_member_user_id_idx').on(t.userId),
    check(
      'storyteller_profile_member_role_check',
      sql`${t.role} in ('OWNER', 'EDITOR', 'READER')`,
    ),
    check(
      'storyteller_profile_member_user_id_check',
      sql`char_length(${t.userId}) between 1 and 256`,
    ),
  ],
);

/**
 * Mutation identity only (not a relationship or permission). `profile_id` is the
 * locked scope of a mutation of an existing profile; it is null for create and
 * clone, which are keyed by actor, action and key alone.
 */
export const storytellerProfileReceipt = pgTable(
  'storyteller_profile_receipt',
  {
    id: uuid('id').primaryKey(),
    actorId: text('actor_id').notNull(),
    profileId: uuid('profile_id'),
    action: text('action').notNull(),
    requestKey: text('request_key').notNull(),
    requestDigest: text('request_digest').notNull(),
    resultProfileId: uuid('result_profile_id').notNull(),
    resultRevisionId: uuid('result_revision_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('storyteller_profile_receipt_unscoped_key')
      .on(t.actorId, t.action, t.requestKey)
      .where(sql`${t.profileId} is null`),
    uniqueIndex('storyteller_profile_receipt_scoped_key')
      .on(t.actorId, t.profileId, t.action, t.requestKey)
      .where(sql`${t.profileId} is not null`),
    // An erasure deletes by the three keys of a receipt, and so does each foreign-key check.
    index('storyteller_profile_receipt_profile_id_idx').on(t.profileId),
    index('storyteller_profile_receipt_result_profile_id_idx').on(
      t.resultProfileId,
    ),
    index('storyteller_profile_receipt_result_revision_id_idx').on(
      t.resultRevisionId,
    ),
    foreignKey({
      name: 'storyteller_profile_receipt_profile_id_fkey',
      columns: [t.profileId],
      foreignColumns: [storytellerProfile.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'storyteller_profile_receipt_result_profile_id_fkey',
      columns: [t.resultProfileId],
      foreignColumns: [storytellerProfile.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'storyteller_profile_receipt_result_revision_id_fkey',
      columns: [t.resultRevisionId],
      foreignColumns: [storytellerProfileRevision.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check(
      'storyteller_profile_receipt_request_digest_check',
      hex64('request_digest'),
    ),
    check(
      'storyteller_profile_receipt_request_key_check',
      sql`char_length(${t.requestKey}) between 1 and 128`,
    ),
    check(
      'storyteller_profile_receipt_actor_id_check',
      sql`char_length(${t.actorId}) between 1 and 256`,
    ),
  ],
);

/** Immutable built-in profile release keyed by monotonic source sequence per root. */
export const storytellerBuiltinRelease = pgTable(
  'storyteller_builtin_release',
  {
    profileId: uuid('profile_id').notNull(),
    sourceSequence: integer('source_sequence').notNull(),
    manifestDigest: text('manifest_digest').notNull(),
    revisionId: uuid('revision_id').notNull(),
    operator: text('operator').notNull(),
    sourceRef: text('source_ref'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'storyteller_builtin_release_pkey',
      columns: [t.profileId, t.sourceSequence],
    }),
    foreignKey({
      name: 'storyteller_builtin_release_profile_id_fkey',
      columns: [t.profileId],
      foreignColumns: [storytellerProfile.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'storyteller_builtin_release_profile_revision_fkey',
      columns: [t.profileId, t.revisionId],
      foreignColumns: [
        storytellerProfileRevision.profileId,
        storytellerProfileRevision.id,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('storyteller_builtin_release_profile_id_revision_id_idx').on(
      t.profileId,
      t.revisionId,
    ),
    check(
      'storyteller_builtin_release_source_sequence_check',
      sql`${t.sourceSequence} between 1 and 2147483646`,
    ),
    check(
      'storyteller_builtin_release_manifest_digest_check',
      hex64('manifest_digest'),
    ),
    check(
      'storyteller_builtin_release_operator_check',
      sql`char_length(${t.operator}) between 1 and 256`,
    ),
    check(
      'storyteller_builtin_release_source_ref_check',
      sql`${t.sourceRef} is null or char_length(${t.sourceRef}) between 1 and 256`,
    ),
  ],
);
