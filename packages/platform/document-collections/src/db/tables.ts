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
import { storedText } from '@offscreen/text-versioning/db';

/*
 * Document Collections schema (LIB E1 §3 relations; derived search text and indexed-edition
 * pins per STOR-INV-1 §7.1). A version's body is a stored text of the text store, scoped to
 * its collection. Every foreign key is RESTRICT, except a search chunk, which cascades from
 * its derived search text: there is no deletion path in this evolution. Domain transitions
 * (last owner, version CAS, path-set validity, interval closing) belong to the owning
 * operations under the root `FOR UPDATE` lock; the constraints here only fix shape, bounds
 * and state. Managed access classes and copy provenance are held and have no columns yet.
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

export const INDEXED_EDITION_MODES = ['eager', 'on-demand'] as const;

/** Derived: decoded text of the bodies that are searchable now (open or in an indexed edition). */
export const collectionSearchText = pgTable(
  'collection_search_text',
  {
    collectionId: uuid('collection_id').notNull(),
    textId: uuid('text_id').notNull(),
    text: text('text').notNull(),
    utf8Bytes: integer('utf8_bytes').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_search_text_pkey',
      columns: [t.collectionId, t.textId],
    }),
    foreignKey({
      name: 'collection_search_text_collection_id_text_id_fkey',
      columns: [t.collectionId, t.textId],
      foreignColumns: [storedText.scopeId, storedText.id],
    }).onDelete('restrict'),
    check(
      'collection_search_text_utf8_bytes_check',
      sql`utf8_bytes between 0 and ${sql.raw(String(MAX_BODY_BYTES))} and utf8_bytes = octet_length(text)`,
    ),
    // Substring/grep support (RET E2); requires the pg_trgm extension.
    index('collection_search_text_trgm_idx').using(
      'gin',
      t.text.op('gin_trgm_ops'),
    ),
  ],
);

/** Derived: dropping a search text drops its chunks with it (the one CASCADE in this schema). */
export const collectionSearchChunk = pgTable(
  'collection_search_chunk',
  {
    collectionId: uuid('collection_id').notNull(),
    textId: uuid('text_id').notNull(),
    chunkOrdinal: integer('chunk_ordinal').notNull(),
    // Unicode code-point offsets, half-open, PostgreSQL substr semantics.
    startCp: integer('start_cp').notNull(),
    endCp: integer('end_cp').notNull(),
    tsv: tsvector('tsv').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_search_chunk_pkey',
      columns: [t.collectionId, t.textId, t.chunkOrdinal],
    }),
    foreignKey({
      name: 'collection_search_chunk_collection_id_text_id_fkey',
      columns: [t.collectionId, t.textId],
      foreignColumns: [
        collectionSearchText.collectionId,
        collectionSearchText.textId,
      ],
    }).onDelete('cascade'),
    check(
      'collection_search_chunk_bounds_check',
      sql`chunk_ordinal >= 0 and start_cp >= 0 and end_cp > start_cp`,
    ),
    index('collection_search_chunk_tsv_idx').using('gin', t.tsv),
  ],
);

/** Editions pinned by adoption; `mode` records whether their text was indexed eagerly (OD-W10-1). */
export const collectionIndexedEdition = pgTable(
  'collection_indexed_edition',
  {
    collectionId: uuid('collection_id').notNull(),
    edition: integer('edition').notNull(),
    mode: text('mode').notNull(),
  },
  (t) => [
    primaryKey({
      name: 'collection_indexed_edition_pkey',
      columns: [t.collectionId, t.edition],
    }),
    foreignKey({
      name: 'collection_indexed_edition_edition_fkey',
      columns: [t.collectionId, t.edition],
      foreignColumns: [
        collectionEdition.collectionId,
        collectionEdition.edition,
      ],
    }).onDelete('restrict'),
    check(
      'collection_indexed_edition_mode_check',
      inList('mode', INDEXED_EDITION_MODES),
    ),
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
    bodyTextId: uuid('body_text_id').notNull(),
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
      name: 'collection_document_version_collection_id_body_text_id_fkey',
      columns: [t.collectionId, t.bodyTextId],
      foreignColumns: [storedText.scopeId, storedText.id],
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
    index('collection_document_version_body_text_idx').on(
      t.collectionId,
      t.bodyTextId,
    ),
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
