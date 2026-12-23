import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/* drizzle-kit only emits CREATE SCHEMA when the schema object is exported. */
export const adminSchema = pgSchema('admin');

/*
 * Who was allowed to see or change what. Rows are only ever inserted. There is no
 * foreign key to the user, so the record outlives a deleted identity.
 */
export const accessAudit = adminSchema.table(
  'access_audit',
  {
    id: uuid('id').primaryKey(),
    observedAt: timestamp('observed_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .default(sql`clock_timestamp()`),
    actorUserId: text('actor_user_id').notNull(),
    environment: text('environment').notNull(),
    action: text('action', {
      enum: [
        'account.summary.read',
        'account.usage.read',
        'account.allowance.set',
        'platform.freeze.set',
      ],
    }).notNull(),
    purpose: text('purpose', {
      enum: ['local-development-administration'],
    }).notNull(),
    outcome: text('outcome', {
      enum: ['disclosure-authorized', 'mutation-authorized', 'denied'],
    }).notNull(),
    designationId: uuid('designation_id').notNull(),
    subjectUserId: text('subject_user_id'),
    correlationId: uuid('correlation_id').notNull(),
    coverage: text('coverage', {
      enum: ['subject', 'empty-list', 'denial', 'platform'],
    }).notNull(),
  },
  (t) => [
    check(
      'access_audit_actor_check',
      sql`octet_length(${t.actorUserId}) between 1 and 256`,
    ),
    check(
      'access_audit_subject_check',
      sql`${t.subjectUserId} is null or octet_length(${t.subjectUserId}) between 1 and 256`,
    ),
    check(
      'access_audit_environment_check',
      sql`${t.environment} ~ '^offscreen-[0-9a-f]{16}$'`,
    ),
    check(
      'access_audit_purpose_check',
      sql`${t.purpose} = 'local-development-administration'`,
    ),
    check(
      'access_audit_action_check',
      sql`${t.action} in ('account.summary.read', 'account.usage.read', 'account.allowance.set', 'platform.freeze.set')`,
    ),
    /* Also closes the outcome and coverage values. */
    check(
      'access_audit_shape_check',
      sql`(${t.outcome} = 'disclosure-authorized' and ${t.coverage} = 'subject'
          and ${t.subjectUserId} is not null
          and ${t.action} in ('account.summary.read', 'account.usage.read'))
        or (${t.outcome} = 'disclosure-authorized' and ${t.coverage} = 'empty-list'
          and ${t.subjectUserId} is null and ${t.action} in ('account.summary.read', 'account.usage.read'))
        or (${t.outcome} = 'mutation-authorized' and ${t.coverage} = 'platform'
          and ${t.subjectUserId} is null and ${t.action} = 'platform.freeze.set')
        or (${t.outcome} = 'mutation-authorized' and ${t.coverage} = 'subject'
          and ${t.subjectUserId} is not null and ${t.action} = 'account.allowance.set')
        or (${t.outcome} = 'denied' and ${t.coverage} = 'denial'
          and ${t.subjectUserId} is null)`,
    ),
    index('access_audit_actor_time_index').on(t.actorUserId, t.observedAt),
    index('access_audit_time_index').on(t.observedAt),
  ],
);
