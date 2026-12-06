import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  collectionEdition,
  documentCollection,
} from '@offscreen/document-collections/db';
import { storytellerProfileRevision } from '@offscreen/storyteller/db';

/*
 * Stories persistence (five relations, WVW-04 / CAM E1 §6, §9.2). Every foreign
 * key is RESTRICT; nothing is deleted. Cross-package keys target only the other
 * packages' public `./db` exports.
 *
 * `story.current_configuration_revision` deliberately has NO foreign key to
 * story_configuration: the story row is inserted before its first configuration
 * in one transaction, and a deferrable cycle is avoided. The value is read under
 * the story root lock; the owning operation keeps it pointing at an existing
 * revision. The maximum of four references per configuration is enforced by the
 * operation, not the database. `direction` is bounded here in code points
 * (4000); the operation enforces the exact UTF-16 bound.
 */

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const hex64 = (column: string) => sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

export const STORY_LIFECYCLES = ['active', 'archived', 'finished'] as const;
export const RECEIPT_ACTIONS = ['create-story', 'save-configuration'] as const;
export const MAX_DIRECTION_CHARS = 4000;
export type StoryLifecycle = (typeof STORY_LIFECYCLES)[number];
export type ReceiptAction = (typeof RECEIPT_ACTIONS)[number];

export const story = pgTable(
  'story',
  {
    id: uuid('id').primaryKey(),
    title: text('title').notNull(),
    lifecycle: text('lifecycle').$type<StoryLifecycle>().notNull(),
    managedCollectionId: uuid('managed_collection_id').notNull(),
    currentConfigurationRevision: integer(
      'current_configuration_revision',
    ).notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('story_managed_collection_id_key').on(t.managedCollectionId),
    foreignKey({
      name: 'story_managed_collection_id_fkey',
      columns: [t.managedCollectionId],
      foreignColumns: [documentCollection.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    check('story_lifecycle_check', inList('lifecycle', STORY_LIFECYCLES)),
    check('story_title_check', sql`char_length(title) between 1 and 200`),
    check(
      'story_current_configuration_revision_check',
      sql`current_configuration_revision >= 1`,
    ),
  ],
);

export const storyMember = pgTable(
  'story_member',
  {
    id: uuid('id').primaryKey(),
    storyId: uuid('story_id').notNull(),
    userId: text('user_id').notNull(),
    canAdmin: boolean('can_admin').notNull(),
    canRead: boolean('can_read').notNull(),
    canPlay: boolean('can_play').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('story_member_story_id_user_id_key').on(t.storyId, t.userId),
    foreignKey({
      name: 'story_member_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('story_member_user_id_story_id_idx').on(t.userId, t.storyId),
    check(
      'story_member_user_id_check',
      sql`char_length(user_id) between 1 and 256`,
    ),
  ],
);

export const storyConfiguration = pgTable(
  'story_configuration',
  {
    storyId: uuid('story_id').notNull(),
    revision: integer('revision').notNull(),
    profileId: uuid('profile_id').notNull(),
    profileRevisionId: uuid('profile_revision_id').notNull(),
    direction: text('direction').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_configuration_pkey',
      columns: [t.storyId, t.revision],
    }),
    foreignKey({
      name: 'story_configuration_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'story_configuration_profile_revision_fkey',
      columns: [t.profileId, t.profileRevisionId],
      foreignColumns: [
        storytellerProfileRevision.profileId,
        storytellerProfileRevision.id,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('story_configuration_profile_revision_idx').on(
      t.profileId,
      t.profileRevisionId,
    ),
    check('story_configuration_revision_check', sql`revision >= 1`),
    check(
      'story_configuration_direction_check',
      sql`char_length(direction) <= ${sql.raw(String(MAX_DIRECTION_CHARS))}`,
    ),
  ],
);

export const storyConfigurationReference = pgTable(
  'story_configuration_reference',
  {
    storyId: uuid('story_id').notNull(),
    configurationRevision: integer('configuration_revision').notNull(),
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    alias: text('alias').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_configuration_reference_pkey',
      columns: [t.storyId, t.configurationRevision, t.collectionId],
    }),
    unique('story_configuration_reference_alias_key').on(
      t.storyId,
      t.configurationRevision,
      t.alias,
    ),
    foreignKey({
      name: 'story_configuration_reference_configuration_fkey',
      columns: [t.storyId, t.configurationRevision],
      foreignColumns: [storyConfiguration.storyId, storyConfiguration.revision],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    foreignKey({
      name: 'story_configuration_reference_edition_fkey',
      columns: [t.collectionId, t.edition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('story_configuration_reference_edition_idx').on(
      t.collectionId,
      t.edition,
    ),
    check(
      'story_configuration_reference_alias_check',
      sql`alias ~ '^[a-z0-9-]{1,48}$'`,
    ),
    check('story_configuration_reference_edition_check', sql`edition >= 0`),
  ],
);

/**
 * Idempotency receipt scoped by actor and client key. A replay with the same
 * digest returns the stored result; a different digest is an operation conflict.
 * `story_id` is the result reference: required for save-configuration and
 * nullable otherwise at the schema level (a create receipt is written in the
 * same transaction as the story).
 */
export const storyReceipt = pgTable(
  'story_receipt',
  {
    actorUserId: text('actor_user_id').notNull(),
    key: text('key').notNull(),
    action: text('action').$type<ReceiptAction>().notNull(),
    digest: text('digest').notNull(),
    storyId: uuid('story_id'),
    resultConfigurationRevision: integer('result_configuration_revision'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'story_receipt_pkey',
      columns: [t.actorUserId, t.key],
    }),
    foreignKey({
      name: 'story_receipt_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    })
      .onDelete('restrict')
      .onUpdate('restrict'),
    index('story_receipt_story_id_idx').on(t.storyId),
    check('story_receipt_action_check', inList('action', RECEIPT_ACTIONS)),
    check('story_receipt_digest_check', hex64('digest')),
    check(
      'story_receipt_actor_user_id_check',
      sql`char_length(actor_user_id) between 1 and 256`,
    ),
    check('story_receipt_key_check', sql`char_length(key) between 1 and 128`),
    check(
      'story_receipt_result_check',
      sql`(action = 'create-story' or story_id is not null) and (result_configuration_revision is null or result_configuration_revision >= 1)`,
    ),
  ],
);
