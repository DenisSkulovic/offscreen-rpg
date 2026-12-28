import { boolean, pgSequence, timestamp } from 'drizzle-orm/pg-core';
import type { HasDefault, NotNull } from 'drizzle-orm';
import type {
  PgBooleanBuilderInitial,
  PgTimestampBuilderInitial,
} from 'drizzle-orm/pg-core';

/** Orders projection writes: a sync that started earlier never overwrites a later one (BIL-18). */
export const billingSyncTicket = pgSequence('billing_sync_ticket');

export function ts(name: string): PgTimestampBuilderInitial<string> {
  return timestamp(name, { withTimezone: true });
}

/** Every row is test mode while payments are (BIL-30). */
export function testMode(): HasDefault<
  NotNull<PgBooleanBuilderInitial<'livemode'>>
> {
  return boolean('livemode').notNull().default(false);
}
