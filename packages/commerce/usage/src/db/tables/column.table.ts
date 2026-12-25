import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { bigint, timestamp } from 'drizzle-orm/pg-core';
import type {
  PgBigInt64BuilderInitial,
  PgTimestampStringBuilderInitial,
} from 'drizzle-orm/pg-core';

export type AttemptState = (typeof ATTEMPT_STATES)[number];
export type CostBasis = (typeof COST_BASES)[number];
export type ClosingOutcome = (typeof CLOSING_OUTCOMES)[number];

export const MODES = ['scripted', 'live'] as const;
export const WINDOWS = ['lifetime', 'day', 'week', 'month', 'elapsed'] as const;
export const LIMIT_CHANGES = ['set', 'retire'] as const;
export const ATTEMPT_STATES = [
  'reserved',
  'authorized',
  'settled',
  'released',
] as const;
export const COST_BASES = ['reported', 'estimated'] as const;
export const CLOSING_OUTCOMES = ['delivered', 'failed'] as const;

/** A scope names an item only with its source and provider (USG-84). */
export const scopeShape = sql`item is null or (source is not null and provider is not null)`;

export function ts(name: string): PgTimestampStringBuilderInitial<string> {
  return timestamp(name, { withTimezone: true, mode: 'string' });
}

export function micro(name: string): PgBigInt64BuilderInitial<string> {
  return bigint(name, { mode: 'bigint' });
}

/** A text of 1 to `max` UTF-8 bytes (USG-46, USG-263). */
export function bytes(column: string, max = 256): SQL {
  return sql`octet_length(${sql.identifier(column)}) between 1 and ${sql.raw(String(max))}`;
}

/** One part of a scope: 1 to 256 bytes when present and never the scope key's separator (USG-271). */
export function scopePart(column: string): SQL {
  return sql`${sql.identifier(column)} is null or (${bytes(column)} and position(chr(31) in ${sql.identifier(column)}) = 0)`;
}

export function oneOf(column: string, values: readonly string[]): SQL {
  return sql`${sql.identifier(column)} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;
}
