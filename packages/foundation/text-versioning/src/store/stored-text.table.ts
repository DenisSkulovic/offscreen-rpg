import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  foreignKey,
  index,
  integer,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { CHAIN_POLICY } from '../encoding/chain-policy.rules.js';
import { MAX_TEXT_BYTES } from '../encoding/frame.types.js';

const bytea = customType<{ readonly data: Buffer }>({
  dataType: () => 'bytea',
});

// The grants, the guard triggers that admit only live -> erased and a scope's null -> set, and
// `SET STORAGE EXTERNAL` on `payload` are hand-written SQL in the migration; Drizzle does not
// model them.

/** A consumer's entity (a story, a collection) that owns texts; its id is the consumer's own. */
export const textScope = pgTable('text_scope', {
  id: uuid('id').primaryKey(),
  erasedAt: ts('erased_at'),
});

export const storedText = pgTable(
  'stored_text',
  {
    id: uuid('id').primaryKey(),
    scopeId: uuid('scope_id').notNull(),
    digest: text('digest').notNull(),
    byteLength: integer('byte_length').notNull(),
    encoding: text('encoding').notNull(),
    baseId: uuid('base_id'),
    depth: smallint('depth').notNull(),
    chainBytes: integer('chain_bytes').notNull(),
    payload: bytea('payload'),
    erasedAt: ts('erased_at'),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    unique('stored_text_scope_id_id_key').on(t.scopeId, t.id),
    foreignKey({
      name: 'stored_text_scope_id_fkey',
      columns: [t.scopeId],
      foreignColumns: [textScope.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'stored_text_base_fkey',
      columns: [t.scopeId, t.baseId],
      foreignColumns: [t.scopeId, t.id],
    }).onDelete('restrict'),
    index('stored_text_base_idx')
      .on(t.scopeId, t.baseId)
      .where(sql`base_id is not null`),
    index('stored_text_digest_idx')
      .on(t.scopeId, t.digest)
      .where(sql`erased_at is null`),
    check('stored_text_digest_check', sql`digest ~ '^[0-9a-f]{64}$'`),
    check(
      'stored_text_byte_length_check',
      sql`byte_length between 0 and ${sql.raw(String(MAX_TEXT_BYTES))}`,
    ),
    check(
      'stored_text_encoding_check',
      sql`encoding in ('raw', 'zstd', 'zstd-delta')`,
    ),
    check(
      'stored_text_depth_check',
      sql`depth between 0 and ${sql.raw(String(CHAIN_POLICY.maxDepth))}`,
    ),
    check('stored_text_chain_bytes_check', sql`chain_bytes >= 0`),
    check(
      'stored_text_erased_payload_check',
      sql`(payload is null) = (erased_at is not null)`,
    ),
    check(
      'stored_text_delta_base_check',
      sql`erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)`,
    ),
    check(
      'stored_text_root_depth_check',
      sql`erased_at is not null or base_id is not null or depth = 0`,
    ),
  ],
);

function ts(name: string) {
  return timestamp(name, { withTimezone: true, mode: 'string' });
}
