import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const FEATURE_CHECK = sql.raw(`feature in ('live_writing', 'daily_steps')`);
const ts = (name: string) => timestamp(name, { withTimezone: true });

/** One account's current state of one feature: its last change (ENT-11, ENT-12). */
export const entitlementFeature = pgTable(
  'entitlement_feature',
  {
    userId: text('user_id').notNull(),
    feature: text('feature').notNull(),
    held: boolean('held').notNull(),
    /** The account's own daily limit; null means the default. */
    dailyLimit: integer('daily_limit'),
    version: integer('version').notNull(),
    updatedAt: ts('updated_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'entitlement_feature_pkey',
      columns: [t.userId, t.feature],
    }),
    check('entitlement_feature_feature_check', FEATURE_CHECK),
    check(
      'entitlement_feature_daily_limit_check',
      sql`${t.dailyLimit} between 0 and 100000`,
    ),
    check('entitlement_feature_version_check', sql`${t.version} >= 1`),
  ],
);

/** Every change, only ever added (ENT-12, ENT-13). The id is the caller's change identity. */
export const entitlementChange = pgTable(
  'entitlement_change',
  {
    id: uuid('id').primaryKey(),
    userId: text('user_id').notNull(),
    feature: text('feature').notNull(),
    version: integer('version').notNull(),
    previousHeld: boolean('previous_held'),
    previousLimit: integer('previous_limit'),
    held: boolean('held').notNull(),
    dailyLimit: integer('daily_limit'),
    operatorId: text('operator_id').notNull(),
    reason: text('reason').notNull(),
    changedAt: ts('changed_at').notNull().defaultNow(),
  },
  (t) => [
    unique('entitlement_change_version_key').on(t.userId, t.feature, t.version),
    foreignKey({
      name: 'entitlement_change_feature_fkey',
      columns: [t.userId, t.feature],
      foreignColumns: [entitlementFeature.userId, entitlementFeature.feature],
    }).onDelete('restrict'),
  ],
);
