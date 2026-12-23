import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { hex64, ts } from './columns.table.js';
import { storytellerProfileRevision } from './profiles.table.js';

/** One immutable published skill version; `digest` is its identity. */
export const skillVersion = pgTable(
  'skill_version',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    version: integer('version').notNull(),
    digest: text('digest').notNull(),
    tree: jsonb('tree').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('skill_version_digest_key').on(t.digest),
    unique('skill_version_name_version_key').on(t.name, t.version),
    check('skill_version_digest_check', hex64('digest')),
    check('skill_version_version_check', sql`${t.version} > 0`),
    check(
      'skill_version_name_check',
      sql`char_length(${t.name}) between 1 and 64`,
    ),
  ],
);

/** Content-addressed file bytes (Mastra `StorageBlobEntry`), keyed by SHA-256. */
export const skillBlob = pgTable(
  'skill_blob',
  {
    hash: text('hash').primaryKey(),
    content: text('content').notNull(),
    size: integer('size').notNull(),
    mimeType: text('mime_type'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    check('skill_blob_hash_check', hex64('hash')),
    check('skill_blob_size_check', sql`${t.size} >= 0`),
  ],
);

/** The skill versions a profile revision selects. Written once with the revision. */
export const storytellerProfileRevisionSkill = pgTable(
  'storyteller_profile_revision_skill',
  {
    profileRevisionId: uuid('profile_revision_id').notNull(),
    skillVersionId: uuid('skill_version_id').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'storyteller_profile_revision_skill_pkey',
      columns: [t.profileRevisionId, t.skillVersionId],
    }),
    foreignKey({
      name: 'storyteller_profile_revision_skill_profile_revision_id_fkey',
      columns: [t.profileRevisionId],
      foreignColumns: [storytellerProfileRevision.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'storyteller_profile_revision_skill_skill_version_id_fkey',
      columns: [t.skillVersionId],
      foreignColumns: [skillVersion.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('storyteller_profile_revision_skill_skill_version_id_idx').on(
      t.skillVersionId,
    ),
  ],
);
