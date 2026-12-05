import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/*
 * Document Collections schema (LIB E1 §3 six relations, LIB E2 §2 `document_body`,
 * plus `document_search_chunk`). Every foreign key is RESTRICT: there is no
 * deletion path in this evolution. Domain transitions (last owner, version CAS,
 * path-set validity, interval closing) belong to the owning operations under the
 * root `FOR UPDATE` lock; the constraints here only fix shape, bounds and state.
 * Managed access classes and copy provenance are held and have no columns yet.
 */

const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
const hex64 = (column: string) => sql`${sql.raw(column)} ~ '^[0-9a-f]{64}$'`;
const inList = (column: string, values: readonly string[]) =>
  sql`${sql.raw(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

/** `text` compared and ordered bytewise (C collation): logical paths are case-sensitive. */
const cText = customType<{ data: string }>({
  dataType: () => 'text COLLATE "C"',
});
/** PostgreSQL full-text vector; written only by SQL `to_tsvector`, never read into TypeScript. */
const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});

export const COLLECTION_MODES = ['ordinary', 'managed'] as const;
export const GRANT_ROLES = ['owner', 'editor', 'reader'] as const;
export const OPERATION_ACTIONS = [
  'set-grant-role',
  'revoke-grant',
  'edit-batch',
  'publish-managed-edition',
] as const;
export const OPERATION_RESULT_KINDS = [
  'grant-added',
  'grant-role-changed',
  'grant-unchanged',
  'grant-revoked',
  'edition-created',
  'no-op',
] as const;

/** Maximum UTF-8 size of one document body (LIB-E2-D1). */
export const MAX_BODY_BYTES = 8_388_608;

export const documentCollection = pgTable(
  'document_collection',
  {
    id: uuid('id').primaryKey(),
    // Audit identity only; never authority.
    creatorUserId: text('creator_user_id').notNull(),
    // Creation namespace: the root is its own creation receipt.
    creationOperationId: uuid('creation_operation_id').notNull(),
    creationDigest: text('creation_digest').notNull(),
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
      sql`(mode = 'ordinary' and manager_scope_id is null) or (mode = 'managed' and manager_scope_id is not null)`,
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
    resultKind: text('result_kind').notNull(),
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

export const collectionEdition = pgTable(
  'collection_edition',
  {
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    title: text('title').notNull(),
    // Null for genesis only; the edition points at its receipt, never the reverse.
    operationId: uuid('operation_id'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'collection_edition_pkey',
      columns: [t.collectionId, t.edition],
    }),
    foreignKey({
      name: 'collection_edition_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_edition_operation_fkey',
      columns: [t.collectionId, t.operationId],
      foreignColumns: [
        collectionOperation.collectionId,
        collectionOperation.operationId,
      ],
    }).onDelete('restrict'),
    unique('collection_edition_operation_key').on(
      t.collectionId,
      t.operationId,
    ),
    check('collection_edition_edition_check', sql`edition >= 0`),
    check(
      'collection_edition_genesis_operation_check',
      sql`(edition = 0) = (operation_id is null)`,
    ),
    check(
      'collection_edition_title_check',
      sql`char_length(title) between 1 and 200`,
    ),
  ],
);

export const collectionDocument = pgTable(
  'collection_document',
  {
    id: uuid('id').primaryKey(),
    collectionId: uuid('collection_id').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: 'collection_document_collection_id_fkey',
      columns: [t.collectionId],
      foreignColumns: [documentCollection.id],
    }).onDelete('restrict'),
    unique('collection_document_collection_id_id_key').on(t.collectionId, t.id),
  ],
);

export const documentBody = pgTable(
  'document_body',
  {
    sha256: text('sha256').primaryKey(),
    text: text('text').notNull(),
    utf8Bytes: integer('utf8_bytes').notNull(),
  },
  (t) => [
    check('document_body_sha256_check', hex64('sha256')),
    check(
      'document_body_utf8_bytes_check',
      sql`utf8_bytes between 0 and ${sql.raw(String(MAX_BODY_BYTES))} and utf8_bytes = octet_length(text)`,
    ),
    // Substring/grep support (RET E2); requires the pg_trgm extension.
    index('document_body_text_trgm_idx').using(
      'gin',
      t.text.op('gin_trgm_ops'),
    ),
  ],
);

export const documentSearchChunk = pgTable(
  'document_search_chunk',
  {
    bodySha256: text('body_sha256').notNull(),
    chunkOrdinal: integer('chunk_ordinal').notNull(),
    // Unicode code-point offsets, half-open, PostgreSQL substr semantics.
    startCp: integer('start_cp').notNull(),
    endCp: integer('end_cp').notNull(),
    tsv: tsvector('tsv').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'document_search_chunk_pkey',
      columns: [t.bodySha256, t.chunkOrdinal],
    }),
    foreignKey({
      name: 'document_search_chunk_body_sha256_fkey',
      columns: [t.bodySha256],
      foreignColumns: [documentBody.sha256],
    }).onDelete('restrict'),
    check(
      'document_search_chunk_bounds_check',
      sql`chunk_ordinal >= 0 and start_cp >= 0 and end_cp > start_cp`,
    ),
    index('document_search_chunk_tsv_idx').using('gin', t.tsv),
  ],
);

export const collectionDocumentVersion = pgTable(
  'collection_document_version',
  {
    collectionId: uuid('collection_id').notNull(),
    documentId: uuid('document_id').notNull(),
    fromEdition: integer('from_edition').notNull(),
    // Exclusive end; null while the interval is open.
    toEdition: integer('to_edition'),
    versionId: uuid('version_id').notNull(),
    path: cText('path').notNull(),
    title: text('title').notNull(),
    mediaType: text('media_type').notNull(),
    labels: text('labels')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    bodySha256: text('body_sha256').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_document_version_pkey',
      columns: [t.collectionId, t.documentId, t.fromEdition],
    }),
    foreignKey({
      name: 'collection_document_version_document_fkey',
      columns: [t.collectionId, t.documentId],
      foreignColumns: [collectionDocument.collectionId, collectionDocument.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_from_edition_fkey',
      columns: [t.collectionId, t.fromEdition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_to_edition_fkey',
      columns: [t.collectionId, t.toEdition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'collection_document_version_body_sha256_fkey',
      columns: [t.bodySha256],
      foreignColumns: [documentBody.sha256],
    }).onDelete('restrict'),
    unique('collection_document_version_version_id_key').on(t.versionId),
    // At most one open interval per path and per document.
    uniqueIndex('collection_document_version_open_path_key')
      .on(t.collectionId, t.path)
      .where(sql`to_edition is null`),
    uniqueIndex('collection_document_version_open_document_key')
      .on(t.collectionId, t.documentId)
      .where(sql`to_edition is null`),
    index('collection_document_version_path_idx').on(
      t.collectionId,
      t.path,
      t.fromEdition,
    ),
    index('collection_document_version_body_sha256_idx').on(t.bodySha256),
    check(
      'collection_document_version_interval_check',
      sql`from_edition >= 1 and (to_edition is null or to_edition > from_edition)`,
    ),
    check(
      'collection_document_version_path_check',
      sql`octet_length(path) between 1 and 1024`,
    ),
    check(
      'collection_document_version_title_check',
      sql`char_length(title) between 1 and 200`,
    ),
    check(
      'collection_document_version_media_type_check',
      sql`char_length(media_type) between 1 and 255`,
    ),
  ],
);

export const collectionGrant = pgTable(
  'collection_grant',
  {
    collectionId: uuid('collection_id').notNull(),
    userId: text('user_id').notNull(),
    role: text('role').notNull(),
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
