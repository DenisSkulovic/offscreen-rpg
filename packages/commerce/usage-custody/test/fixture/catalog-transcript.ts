import { PgDialect } from 'drizzle-orm/pg-core';
import type { Database } from '@offscreen/db';
import type { ProtectedTargetIdentity } from '../../src/contracts.js';
import { baseSessionSnapshot, type Role } from './protected-session.js';

/**
 * Statement-discriminating fake of the protected-session catalog transcript.
 * Every statement is classified by unique SQL structure; unknown or ambiguous
 * SQL throws. Rows are realistic node-pg shapes (bigint as decimal string,
 * int4 as number, bool as boolean, NULLIF temp schema as null).
 */
export type StatementKind =
  | 'set-local'
  | 'advisory-lock'
  | 'session'
  | 'membership'
  | 'ownership'
  | 'privileges'
  | 'relations'
  | 'columns'
  | 'sequences'
  | 'public-acl'
  | 'grant-option'
  | 'security-definer';

export const EXPECTED_ORDER: readonly StatementKind[] = [
  'set-local',
  'advisory-lock',
  'session',
  'membership',
  'ownership',
  'privileges',
  'relations',
  'columns',
  'sequences',
  'public-acl',
  'grant-option',
  'security-definer',
];

const MATCHERS: ReadonlyArray<readonly [StatementKind, RegExp]> = [
  ['set-local', /^\s*SET LOCAL search_path TO pg_catalog, public\s*$/],
  ['advisory-lock', /pg_advisory_xact_lock\(\$1::bigint\)/],
  ['session', /AS temp_schema[\s\S]*FROM pg_catalog\.pg_roles r/],
  ['membership', /AS cross_membership/],
  ['ownership', /AS owns_database/],
  ['privileges', /AS unexpected_schema_privilege/],
  ['relations', /AS column_count/],
  ['columns', /a\.attnum::int AS attnum/],
  ['sequences', /c\.relkind = 'S'/],
  ['public-acl', /acl\.grantee = 0/],
  ['grant-option', /AS grant_option_on_finance/],
  ['security-definer', /p\.prosecdef/],
];

export type Row = Record<string, unknown>;
export type Transcript = Record<StatementKind, readonly Row[]>;
export type Recorded = { kind: StatementKind; sql: string; params: readonly unknown[] };

const dialect = new PgDialect();

export function classify(sqlText: string): StatementKind {
  const hits = MATCHERS.filter(([, pattern]) => pattern.test(sqlText));
  if (hits.length !== 1) {
    throw new Error(`unexpected or ambiguous SQL (${hits.length} matches): ${sqlText.slice(0, 120)}`);
  }
  return (hits[0] as readonly [StatementKind, RegExp])[0];
}

/** Build the all-positive pg-shaped transcript from the T01 positive fixture. */
export function positiveTranscript(role: Role, target: ProtectedTargetIdentity): Transcript {
  const snapshot = baseSessionSnapshot(role, target);
  const name = snapshot.currentUser;
  return {
    'set-local': [],
    'advisory-lock': [{ pg_advisory_xact_lock: '' }],
    session: [
      {
        current_database: snapshot.currentDatabase,
        current_user: name,
        session_user: name,
        in_recovery: false,
        temp_schema: null,
        database_oid: String(snapshot.databaseOid),
        role_can_login: true,
        role_super: false,
        role_create_role: false,
        role_create_db: false,
        role_replication: false,
        role_bypass_rls: false,
      },
    ],
    membership: [{ cross_membership: false }],
    ownership: [{ owns_database: false, owns_public_schema: false, owns_user_relation: false }],
    privileges: [
      {
        can_create_db: false,
        can_temp_db: false,
        can_create_public: false,
        can_connect: true,
        can_usage_public: true,
        unexpected_schema_privilege: false,
      },
    ],
    relations: snapshot.relations.map((r) => ({
      nspname: r.schemaName,
      relname: r.relname,
      relkind: r.relkind,
      column_count: r.columnCount,
      sel: r.privileges.SELECT,
      ins: r.privileges.INSERT,
      upd: r.privileges.UPDATE,
      del: r.privileges.DELETE,
      trunc: r.privileges.TRUNCATE,
      ref: r.privileges.REFERENCES,
      trig: r.privileges.TRIGGER,
      maintain: r.privileges.MAINTAIN,
    })),
    columns: snapshot.columns.map((c) => ({
      nspname: c.schemaName,
      relname: c.relname,
      attname: c.attname,
      attnum: c.attnum,
      sel: c.privileges.SELECT,
      ins: c.privileges.INSERT,
      upd: c.privileges.UPDATE,
      ref: c.privileges.REFERENCES,
    })),
    sequences: snapshot.sequences.map((s) => ({
      nspname: s.schemaName,
      relname: s.relname,
      usage: s.usage,
      select: s.select,
      update: s.update,
    })),
    'public-acl': [],
    'grant-option': [{ grant_option_on_finance: false }],
    'security-definer': [{ count: 0 }],
  };
}

export type FakeHarness = Readonly<{
  database: Pick<Database, 'transaction'>;
  recorded: Recorded[];
  policies: unknown[];
}>;

/**
 * `results` maps a statement kind to its pg result (default `{ rows }` from the
 * transcript) or a function that throws to simulate a query failure.
 */
export function fakeDatabase(
  transcript: Transcript,
  override: Partial<Record<StatementKind, unknown | (() => never)>> = {},
): FakeHarness {
  const recorded: Recorded[] = [];
  const policies: unknown[] = [];
  const tx = {
    execute: async (statement: Parameters<PgDialect['sqlToQuery']>[0]) => {
      const query = dialect.sqlToQuery(statement);
      const kind = classify(query.sql);
      recorded.push({ kind, sql: query.sql, params: query.params });
      if (kind in override) {
        const value = override[kind];
        if (typeof value === 'function') {
          return (value as () => never)();
        }
        return value;
      }
      return { rows: transcript[kind].map((row) => ({ ...row })) };
    },
  };
  const database = {
    transaction: async (policy: unknown, fn: (t: unknown) => Promise<unknown>) => {
      policies.push(policy);
      return fn(tx);
    },
  } as unknown as Pick<Database, 'transaction'>;
  return { database, recorded, policies };
}
