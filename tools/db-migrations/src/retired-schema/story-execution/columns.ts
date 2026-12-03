/**
 * Column codecs and shared check helpers (SCHEMA section 1 notation).
 * Declaration-only: no migration, no live database, no validation claim for UUID columns.
 */
import { sql, type SQL } from 'drizzle-orm';
import { customType, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Direct bounded lexical/digest text, byte-ordered (never locale equality). */
export const cText = customType<{ data: string; driverData: string }>({
  dataType: () => 'text COLLATE "C"',
});

/** Exact canonical bytes; detached copies in both directions. */
export const bytes = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (v) => Buffer.from(v),
  fromDriver: (v) => Uint8Array.from(v),
});

/** `ts`: timestamptz, precision 3, JS Date mode. */
export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });

/** Local UUID and native UUID both map to physical PostgreSQL `uuid`. */
export const localUuid = (name: string) => uuid(name);
export const nativeUuid = (name: string) => uuid(name);

type Col = Parameters<typeof sql>[1];

/** Local UUIDv4 (canonical text version and variant nibbles); NULL fails only if guarded by caller. */
export const localUuidV4 = (c: Col): SQL =>
  sql`(substring(${c}::text from 15 for 1) = '4' AND substring(${c}::text from 20 for 1) IN ('8','9','a','b'))`;

/** Native UUID: nonnil only, no version/variant restriction. */
export const nativeNonNil = (c: Col): SQL =>
  sql`${c} <> '00000000-0000-0000-0000-000000000000'::uuid`;

/** Lowercase 64-hex digest text. */
export const shaShape = (c: Col): SQL => sql`${c} ~ '^[0-9a-f]{64}$'`;

/** Bounded UTF-8 text length in octets (nonempty). */
export const textBound = (c: Col, max: number): SQL =>
  sql`octet_length(${c}) BETWEEN 1 AND ${sql.raw(String(max))}`;

/** Bounded byte length (nonempty). */
export const bytesBound = (c: Col, max: number): SQL =>
  sql`octet_length(${c}) BETWEEN 1 AND ${sql.raw(String(max))}`;

/**
 * Finite string domain. DDL cannot carry bind parameters, so the fixed constant
 * values are emitted as quoted literals after a strict shape check.
 */
export const oneOf = (c: Col, values: readonly string[]): SQL =>
  sql`${c} IN (${sql.join(
    values.map((v) => {
      if (!/^[a-z0-9][a-z0-9.-]*$/.test(v)) {
        throw new Error(`Unsafe finite-set literal: ${v}`);
      }
      return sql.raw(`'${v}'`);
    }),
    sql`, `,
  )})`;
