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

const FEATURE_CHECK = sql.raw(`feature in ('live_writing')`);

/** One account's current state of one feature: its last change (ENT-11, ENT-12). */
export const entitlementFeature = pgTable(
  'entitlement_feature',
  {
    userId: text('user_id').notNull(),
    feature: text('feature').notNull(),
    held: boolean('held').notNull(),
    version: integer('version').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({
      name: 'entitlement_feature_pkey',
      columns: [t.userId, t.feature],
    }),
    check('entitlement_feature_feature_check', FEATURE_CHECK),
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
    held: boolean('held').notNull(),
    operatorId: text('operator_id').notNull(),
    reason: text('reason').notNull(),
    changedAt: timestamp('changed_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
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
