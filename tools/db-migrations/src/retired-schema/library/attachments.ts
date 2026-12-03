import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  integer,
  unique,
  primaryKey,
  foreignKey,
  check,
} from 'drizzle-orm/pg-core';
import { libraryCollection, libraryRelease } from './collections.js';
import { INT31_MAX } from './schema-primitives.js';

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
