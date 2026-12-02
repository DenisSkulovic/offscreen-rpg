import { type SQL, sql } from 'drizzle-orm';
import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Text with byte-order collation; bounds and content rules are CHECKs on the owning column. */
export const cText = customType<{ data: string }>({
  dataType() {
    return 'text COLLATE "C"';
  },
});

export const uuidColumn = (name: string) => uuid(name);

export const timestampColumn = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });


/** Fixed literal sets (schema-owned, finite). */
export const OPERATION_KINDS = ['opening', 'decision'] as const;
export const OPERATION_PHASES = [
  'opening-preparing',
  'admitted',
  'running',
  'result-ready',
  'published',
  'rejected',
] as const;
export const OBSTRUCTIONS = ['held', 'uncertain'] as const;
export const HELD_REASONS = [
  'authority-revoked',
  'capacity',
  'deadline',
  'preparation-unavailable',
  'execution-unavailable',
  'publication-unavailable',
] as const;
export const UNCERTAIN_REASONS = ['effect-unsettled', 'custody-conflict', 'observation-unavailable'] as const;
export const REJECTED_REASONS = [
  'invalid-result',
  'unsupported-input',
  'authority-denied',
  'execution-rejected',
] as const;
export const CAMPAIGN_PROFILE = 'narrative.v1';

/** Maximum signed 32-bit integer; counters are 1..INT31_MAX, no wrap. */
export const INT31_MAX = 2147483647;
export const MAX_SEQUENCE = 2048;

/** Stored canonical text byte bounds (PHYSICAL section 3). */
export const BYTE_LIMITS = {
  request: 192 * 1024,
  setup: 512 * 1024,
  capture: 64 * 1024,
  mark: 4 * 1024,
  result: 8 * 1024,
  postView: 4 * 1024,
  passage: 4 * 1024,
  adoption: 4 * 1024,
  offer: 64 * 1024,
  title: 200,
  ownerId: 256,
} as const;

const DIGEST_RE = '^[0-9a-f]{64}$';

const literals = (values: readonly string[]): SQL =>
  sql.join(
    values.map((v) => sql.raw(`'${v}'`)),
    sql.raw(', '),
  );

/* All helpers below return a boolean SQL expression that is TRUE or FALSE for every input
   (never UNKNOWN): nullable operands carry an explicit IS NULL / IS NOT NULL branch. */

/** NOT NULL uuid column holding a canonical lowercase RFC variant v4 UUID. */
export const uuidV4 = (col: unknown): SQL =>
  sql`(substr((${col})::text, 15, 1) = '4' AND substr((${col})::text, 20, 1) IN ('8', '9', 'a', 'b'))`;

/** Nullable uuid column: null or canonical v4. */
export const uuidV4OrNull = (col: unknown): SQL =>
  sql`((${col} IS NULL) OR (${col} IS NOT NULL AND ${uuidV4(col)}))`;

/** NOT NULL canonical text bounded 1..max octets. */
export const bytesBetween = (col: unknown, max: number): SQL =>
  sql`(octet_length(${col}) BETWEEN 1 AND ${sql.raw(String(max))})`;

/** NOT NULL lowercase 64-hex digest. */
export const digestHex = (col: unknown): SQL => sql`(${col} ~ ${sql.raw(`'${DIGEST_RE}'`)})`;

/** NOT NULL integer in an inclusive range. */
export const intBetween = (col: unknown, min: number, max: number): SQL =>
  sql`(${col} BETWEEN ${sql.raw(String(min))} AND ${sql.raw(String(max))})`;

/** NOT NULL value in a fixed literal set. */
export const oneOf = (col: unknown, values: readonly string[]): SQL => sql`(${col} IN (${literals(values)}))`;

/** Nullable value: null or in a fixed literal set. */
export const oneOfOrNull = (col: unknown, values: readonly string[]): SQL =>
  sql`((${col} IS NULL) OR (${col} IS NOT NULL AND ${oneOf(col, values)}))`;

/** Both null or both not null. */
export const bothOrNeither = (a: unknown, b: unknown): SQL =>
  sql`((${a} IS NULL AND ${b} IS NULL) OR (${a} IS NOT NULL AND ${b} IS NOT NULL))`;

/** Canonical text/digest pair: both null, or both present, bounded and well-formed. */
export const textDigestPair = (text: unknown, digest: unknown, max: number): SQL =>
  sql`((${text} IS NULL AND ${digest} IS NULL) OR (${text} IS NOT NULL AND ${digest} IS NOT NULL AND ${bytesBetween(text, max)} AND ${digestHex(digest)}))`;

/** Present-iff relation between a nullable column and a boolean condition (explicit branches). */
export const presentIff = (col: unknown, condition: SQL): SQL =>
  sql`((${col} IS NOT NULL AND ${condition}) OR (${col} IS NULL AND NOT (${condition})))`;


/** Nullable integer: null or in an inclusive range. */
export const intBetweenOrNull = (col: unknown, min: number, max: number): SQL =>
  sql`((${col} IS NULL) OR (${col} IS NOT NULL AND ${intBetween(col, min, max)}))`;
