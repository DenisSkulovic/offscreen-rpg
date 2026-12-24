import { sql } from 'drizzle-orm';
import { bigint, timestamp } from 'drizzle-orm/pg-core';

export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
export const micro = (name: string) => bigint(name, { mode: 'bigint' });
export const bytes = (column: string, max = 256) =>
  sql`octet_length(${sql.identifier(column)}) between 1 and ${sql.raw(String(max))}`;
/** One part of a scope: 1 to 256 bytes when present and never the scope key's separator. */
export const scopePart = (column: string) =>
  sql`${sql.identifier(column)} is null or (${bytes(column)} and position(chr(31) in ${sql.identifier(column)}) = 0)`;
/** A scope names an item only with its source and provider. */
export const scopeShape = sql`item is null or (source is not null and provider is not null)`;
export const oneOf = (column: string, values: readonly string[]) =>
  sql`${sql.identifier(column)} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`;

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

export type AttemptState = (typeof ATTEMPT_STATES)[number];
export type CostBasis = (typeof COST_BASES)[number];
export type ClosingOutcome = (typeof CLOSING_OUTCOMES)[number];
