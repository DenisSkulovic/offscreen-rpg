import { sql } from 'drizzle-orm';
import {
  check,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { hex64, ts } from './columns.table.js';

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
