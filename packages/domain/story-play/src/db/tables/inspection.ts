import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { story } from '@offscreen/stories/db';
import { ts } from './columns.js';

/*
 * Development inspection (DWB §4–§4.1). A designation is written once, by the
 * launch transaction, for the story's creator. The audit is append-only safe
 * metadata with no foreign key: a denied probe of an unknown story is still
 * recorded.
 */
export const storyDiagnosticDesignation = pgTable(
  'story_diagnostic_designation',
  {
    // One designation per story: only its creator can hold one.
    storyId: uuid('story_id').primaryKey(),
    userId: text('user_id').notNull(),
    grantedBy: text('granted_by').notNull(),
    purpose: text('purpose').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
    // NULL: lasts as long as the story unless revoked.
    expiresAt: ts('expires_at'),
    revokedAt: ts('revoked_at'),
  },
  (t) => [
    foreignKey({
      name: 'story_diagnostic_designation_story_id_fkey',
      columns: [t.storyId],
      foreignColumns: [story.id],
    }).onDelete('restrict'),
    check(
      'story_diagnostic_designation_self_grant_check',
      sql`granted_by = user_id`,
    ),
    check(
      'story_diagnostic_designation_user_id_check',
      sql`char_length(user_id) between 1 and 256`,
    ),
    check(
      'story_diagnostic_designation_purpose_check',
      sql`purpose = 'development-inspection'`,
    ),
    check(
      'story_diagnostic_designation_expiry_check',
      sql`expires_at is null or expires_at > created_at`,
    ),
    check(
      'story_diagnostic_designation_revoked_check',
      sql`revoked_at is null or revoked_at >= created_at`,
    ),
  ],
);

export const storyDiagnosticAccess = pgTable(
  'story_diagnostic_access',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorUserId: text('actor_user_id').notNull(),
    storyId: uuid('story_id').notNull(),
    attemptId: uuid('attempt_id'),
    object: text('object'),
    action: text('action').notNull(),
    purpose: text('purpose').notNull(),
    outcome: text('outcome').notNull(),
    requestCorrelation: text('request_correlation').notNull(),
    createdAt: ts('created_at').notNull().defaultNow(),
  },
  (t) => [
    index('story_diagnostic_access_story_id_created_at_idx').on(
      t.storyId,
      t.createdAt,
    ),
    check(
      'story_diagnostic_access_actor_user_id_check',
      sql`char_length(actor_user_id) between 1 and 256`,
    ),
    check(
      'story_diagnostic_access_bounds_check',
      sql`(object is null or char_length(object) between 1 and 256) and char_length(action) between 1 and 64 and char_length(purpose) between 1 and 64 and char_length(outcome) between 1 and 64 and char_length(request_correlation) between 1 and 256`,
    ),
  ],
);
