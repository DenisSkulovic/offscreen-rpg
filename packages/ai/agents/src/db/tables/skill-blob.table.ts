import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { hex64, ts } from './columns.table.js';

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
