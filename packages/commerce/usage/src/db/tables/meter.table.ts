import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { usageAccount } from './account.table.js';
import { micro, MODES, oneOf, scopePart, scopeShape } from './column.table.js';

export const usageMeter = pgTable(
  'usage_meter',
  {
    id: uuid('id').primaryKey(),
    mode: text('mode', { enum: MODES }).notNull(),
    // No index of its own: Usage deletes no account, and every read names the mode first.
    accountId: uuid('account_id').references(() => usageAccount.id),
    source: text('source'),
    provider: text('provider'),
    item: text('item'),
    /** The scope's three parts joined with U+001F, an absent part as ''; keys the paged reads. */
    scopeKey: text('scope_key').generatedAlwaysAs(
      sql`coalesce(source, '') || chr(31) || coalesce(provider, '') || chr(31) || coalesce(item, '')`,
    ),
    settledMicrousd: micro('settled_microusd').notNull(),
    /**
     * Which of the parts of a total of the platform this row is, whose sum is the total (USG-327).
     * An account's total is part 0. Only part 0 is written (USG-328).
     */
    part: smallint('part').notNull().default(0),
  },
  (t) => [
    // Without the part: the release before may name it in its insert (USG-329). It also keeps each
    // total one row until the release that writes parts drops it.
    unique('usage_meter_scope_unique')
      .on(t.mode, t.accountId, t.source, t.provider, t.item)
      .nullsNotDistinct(),
    unique('usage_meter_part_unique')
      .on(t.mode, t.accountId, t.source, t.provider, t.item, t.part)
      .nullsNotDistinct(),
    index('usage_meter_scope_key_idx').on(t.mode, t.accountId, t.scopeKey),
    check('usage_meter_mode_check', oneOf('mode', MODES)),
    check('usage_meter_shape_check', scopeShape),
    check('usage_meter_source_check', scopePart('source')),
    check('usage_meter_provider_check', scopePart('provider')),
    check('usage_meter_item_check', scopePart('item')),
    check('usage_meter_amounts_check', sql`${t.settledMicrousd} >= 0`),
    check(
      'usage_meter_part_check',
      sql`
        ${t.part} BETWEEN 0 AND 15
        AND (
          ${t.accountId} IS NULL
          OR ${t.part} = 0
        )
      `,
    ),
  ],
);

export const usageMeterDay = pgTable(
  'usage_meter_day',
  {
    meterId: uuid('meter_id')
      .notNull()
      .references(() => usageMeter.id),
    day: date('day', { mode: 'string' }).notNull(),
    settledMicrousd: micro('settled_microusd').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.meterId, t.day] }),
    check('usage_meter_day_amount_check', sql`${t.settledMicrousd} >= 0`),
  ],
);
