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
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { ts, hex64, inList } from './columns.table.js';

export const COLLECTION_MODES = ['ordinary', 'managed', 'erased'] as const;
export const GRANT_ROLES = ['owner', 'editor', 'reader'] as const;
export const OPERATION_ACTIONS = [
  'set-grant-role',
  'revoke-grant',
  'edit-batch',
  'publish-managed-edition',
  'retire-collection',
  'restore-collection',
] as const;
export const OPERATION_RESULT_KINDS = [
  'grant-added',
  'grant-role-changed',
  'grant-unchanged',
  'grant-revoked',
  'edition-created',
  'no-op',
  'collection-retired',
  'collection-restored',
  'unchanged',
] as const;

export const documentCollection = pgTable(
  'document_collection',
  {
    id: uuid('id').primaryKey(),
    // Audit identity only; never authority. Null, with the creation receipt, once erased.
    creatorUserId: text('creator_user_id'),
    // Creation namespace: the root is its own creation receipt.
    creationOperationId: uuid('creation_operation_id'),
    creationDigest: text('creation_digest'),
    mode: text('mode').notNull(),
    managerScopeId: text('manager_scope_id'),
    retiredAt: ts('retired_at'),
    isPublic: boolean('is_public').notNull().default(false),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('document_collection_creator_operation_key').on(
      t.creatorUserId,
      t.creationOperationId,
    ),
    check('document_collection_mode_check', inList('mode', COLLECTION_MODES)),
    check(
      'document_collection_manager_scope_check',
      sql`(mode = 'managed') = (manager_scope_id is not null)`,
    ),
    check(
      'document_collection_creation_check',
      sql`num_nulls(creator_user_id, creation_operation_id, creation_digest) = case when mode = 'erased' then 3 else 0 end`,
    ),
    check(
      'document_collection_managed_private_check',
      sql`mode = 'ordinary' or (not is_public and retired_at is null)`,
    ),
    check(
      'document_collection_creation_digest_check',
      hex64('creation_digest'),
    ),
  ],
);

export const collectionOperation = pgTable(
  'collection_operation',
  {
    collectionId: uuid('collection_id').notNull(),
    operationId: uuid('operation_id').notNull(),
    actorUserId: text('actor_user_id').notNull(),
    action: text('action').notNull(),
    digest: text('digest').notNull(),
    // Minimal typed immutable result; never a raw body.
    resultKind: text('result_kind', { enum: OPERATION_RESULT_KINDS }).notNull(),
    resultEdition: integer('result_edition'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'collection_operation_pkey',
      columns: [t.collectionId, t.operationId],
    }),
    foreignKey({
      name: 'collection_operation_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    check(
      'collection_operation_action_check',
      inList('action', OPERATION_ACTIONS),
    ),
    check(
      'collection_operation_result_kind_check',
      inList('result_kind', OPERATION_RESULT_KINDS),
    ),
    check('collection_operation_digest_check', hex64('digest')),
    check(
      'collection_operation_result_edition_check',
      sql`result_edition is null or result_edition >= 1`,
    ),
  ],
);

export const collectionGrant = pgTable(
  'collection_grant',
  {
    collectionId: uuid('collection_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role', { enum: GRANT_ROLES }).notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'collection_grant_pkey',
      columns: [t.collectionId, t.userId],
    }),
    foreignKey({
      name: 'collection_grant_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    index('collection_grant_user_id_collection_id_idx').on(
      t.userId,
      t.collectionId,
    ),
    check('collection_grant_role_check', inList('role', GRANT_ROLES)),
    check(
      'collection_grant_user_id_check',
      sql`char_length(user_id) between 1 and 256`,
    ),
  ],
);
