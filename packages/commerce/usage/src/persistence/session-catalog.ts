import { sql } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import type { ProtectedTargetIdentity, TrustedAuthorityRole } from '../contracts.js';
import {
  FINANCE_RELATIONS,
  MAX_CATALOG_COLUMNS,
  MAX_CATALOG_RELATIONS,
  otherProtectedRole,
  roleName,
  type ColumnPrivilegeRow,
  type ProtectedSessionSnapshot,
  type PublicAclRow,
  type RelationPrivilegeRow,
  type SequencePrivilegeRow,
} from './session-policy.js';

/** Static internal marker: a catalog result had a missing or wrongly typed fact. */
class CatalogInvalidError extends Error {
  constructor() {
    super('catalog result invalid');
    this.name = 'CatalogInvalidError';
  }
}

function readBoolean(row: Record<string, unknown>, key: string): boolean {
  const value = row[key];
  if (typeof value !== 'boolean') {
    throw new CatalogInvalidError();
  }
  return value;
}

function readString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new CatalogInvalidError();
  }
  return value;
}

function readNullableString(
  row: Record<string, unknown>,
  key: string,
): string | null {
  if (!Object.prototype.hasOwnProperty.call(row, key)) {
    throw new CatalogInvalidError();
  }
  return row[key] === null ? null : readString(row, key);
}

function readNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) {
      return value;
    }
    throw new CatalogInvalidError();
  }
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && String(parsed) === value) {
      return parsed;
    }
  }
  throw new CatalogInvalidError();
}

function isOidInRange(oid: number): boolean {
  return Number.isInteger(oid) && oid >= 1 && oid <= 4_294_967_295;
}

function readOid(row: Record<string, unknown>, key: string): number {
  const value = readNumber(row, key);
  if (!isOidInRange(value)) {
    throw new CatalogInvalidError();
  }
  return value;
}

/** Literal null (no temp schema) or a canonical positive OID string. */
function readTempSchema(row: Record<string, unknown>, key: string): string | null {
  const value = readNullableString(row, key);
  if (value === null) {
    return null;
  }
  if (!/^[1-9][0-9]*$/.test(value) || !isOidInRange(Number(value))) {
    throw new CatalogInvalidError();
  }
  return value;
}

function asRows(result: unknown): Record<string, unknown>[] {
  const rows = (result as { rows?: unknown } | null | undefined)?.rows;
  if (!Array.isArray(rows)) {
    throw new CatalogInvalidError();
  }
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      throw new CatalogInvalidError();
    }
  }
  return rows as Record<string, unknown>[];
}

function singleRow(result: unknown): Record<string, unknown> {
  const rows = asRows(result);
  if (rows.length !== 1) {
    throw new CatalogInvalidError();
  }
  return rows[0] as Record<string, unknown>;
}

/**
 * Fixed, trusted SQL fragment: every schema that is not a PostgreSQL system or
 * reserved temporary/toast-temporary namespace. `public` is a user schema.
 * Contains no caller input.
 */
const NON_SYSTEM_SCHEMA_PREDICATE = sql.raw(
  `n.nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
        AND n.nspname !~ '^pg_(temp|toast_temp)_[0-9]+$'`,
);

export async function loadSessionCatalog(
  tx: Transaction,
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): Promise<ProtectedSessionSnapshot> {
  const expectedRole = roleName(target, role);
  const otherRole = otherProtectedRole(target, role);
  const financeList = FINANCE_RELATIONS.map((name) => `'${name}'`).join(',');

  try {
    const sessionRow = singleRow(
      await tx.execute(sql`
        SELECT
          current_database()::text AS current_database,
          current_user::text AS current_user,
          session_user::text AS session_user,
          pg_is_in_recovery() AS in_recovery,
          NULLIF(pg_my_temp_schema(), 0::oid)::text AS temp_schema,
          (
            SELECT d.oid::bigint
            FROM pg_catalog.pg_database d
            WHERE d.datname = current_database()
          ) AS database_oid,
          r.rolcanlogin AS role_can_login,
          r.rolsuper AS role_super,
          r.rolcreaterole AS role_create_role,
          r.rolcreatedb AS role_create_db,
          r.rolreplication AS role_replication,
          r.rolbypassrls AS role_bypass_rls
        FROM pg_catalog.pg_roles r
        WHERE r.rolname = ${expectedRole}
        LIMIT 2
      `),
    );

    const membershipRow = singleRow(
      await tx.execute(sql`
        SELECT EXISTS (
          SELECT 1
          FROM pg_catalog.pg_auth_members m
          JOIN pg_catalog.pg_roles member_role ON member_role.oid = m.member
          JOIN pg_catalog.pg_roles parent_role ON parent_role.oid = m.roleid
          WHERE member_role.rolname IN (${expectedRole}, ${otherRole})
             OR parent_role.rolname IN (${expectedRole}, ${otherRole})
        ) AS cross_membership
      `),
    );

    const ownershipRow = singleRow(
      await tx.execute(sql`
        SELECT
          EXISTS (
            SELECT 1
            FROM pg_catalog.pg_database d
            JOIN pg_catalog.pg_roles o ON o.oid = d.datdba
            WHERE d.datname = current_database()
              AND o.rolname = current_user
          ) AS owns_database,
          EXISTS (
            SELECT 1
            FROM pg_catalog.pg_namespace n
            JOIN pg_catalog.pg_roles o ON o.oid = n.nspowner
            WHERE n.nspname = 'public'
              AND o.rolname = current_user
          ) AS owns_public_schema,
          (
            EXISTS (
              SELECT 1
              FROM pg_catalog.pg_namespace n
              JOIN pg_catalog.pg_roles o ON o.oid = n.nspowner
              WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
                AND o.rolname = current_user
            )
            OR EXISTS (
              SELECT 1
              FROM pg_catalog.pg_class c
              JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
              JOIN pg_catalog.pg_roles o ON o.oid = c.relowner
              WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
                AND o.rolname = current_user
            )
            OR EXISTS (
              SELECT 1
              FROM pg_catalog.pg_proc p
              JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              JOIN pg_catalog.pg_roles o ON o.oid = p.proowner
              WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
                AND o.rolname = current_user
            )
          ) AS owns_user_relation
      `),
    );

    const privilegeRow = singleRow(
      await tx.execute(sql`
        SELECT
          has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_db,
          has_database_privilege(current_user, current_database(), 'TEMP') AS can_temp_db,
          has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_public,
          has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
          has_schema_privilege(current_user, 'public', 'USAGE') AS can_usage_public,
          EXISTS (
            SELECT 1
            FROM pg_catalog.pg_namespace n
            WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
              AND (
                has_schema_privilege(current_user, n.oid, 'CREATE')
                OR (
                  n.nspname <> 'public'
                  AND has_schema_privilege(current_user, n.oid, 'USAGE')
                )
              )
          ) AS unexpected_schema_privilege
      `),
    );

    const relationRows = asRows(
      await tx.execute(sql`
        SELECT
          n.nspname::text AS nspname,
          c.relname::text AS relname,
          c.relkind::text AS relkind,
          (
            SELECT count(*)::int
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = c.oid
              AND a.attnum > 0
              AND NOT a.attisdropped
          ) AS column_count,
          has_table_privilege(current_user, c.oid, 'SELECT') AS sel,
          has_table_privilege(current_user, c.oid, 'INSERT') AS ins,
          has_table_privilege(current_user, c.oid, 'UPDATE') AS upd,
          has_table_privilege(current_user, c.oid, 'DELETE') AS del,
          has_table_privilege(current_user, c.oid, 'TRUNCATE') AS trunc,
          has_table_privilege(current_user, c.oid, 'REFERENCES') AS ref,
          has_table_privilege(current_user, c.oid, 'TRIGGER') AS trig,
          has_table_privilege(current_user, c.oid, 'MAINTAIN') AS maintain
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        ORDER BY n.nspname, c.relname
        LIMIT 10001
      `),
    );
    const relationOverflow = relationRows.length > MAX_CATALOG_RELATIONS;
    const relations: RelationPrivilegeRow[] = relationRows
      .slice(0, MAX_CATALOG_RELATIONS)
      .map((row) => ({
        schemaName: readString(row, 'nspname'),
        relname: readString(row, 'relname'),
        relkind: readString(row, 'relkind'),
        columnCount: readNumber(row, 'column_count'),
        privileges: {
          SELECT: readBoolean(row, 'sel'),
          INSERT: readBoolean(row, 'ins'),
          UPDATE: readBoolean(row, 'upd'),
          DELETE: readBoolean(row, 'del'),
          TRUNCATE: readBoolean(row, 'trunc'),
          REFERENCES: readBoolean(row, 'ref'),
          TRIGGER: readBoolean(row, 'trig'),
          MAINTAIN: readBoolean(row, 'maintain'),
        },
      }));

    const columnRows = asRows(
      await tx.execute(sql`
        SELECT
          n.nspname::text AS nspname,
          c.relname::text AS relname,
          a.attname::text AS attname,
          a.attnum::int AS attnum,
          has_column_privilege(current_user, a.attrelid, a.attnum, 'SELECT') AS sel,
          has_column_privilege(current_user, a.attrelid, a.attnum, 'INSERT') AS ins,
          has_column_privilege(current_user, a.attrelid, a.attnum, 'UPDATE') AS upd,
          has_column_privilege(current_user, a.attrelid, a.attnum, 'REFERENCES') AS ref
        FROM pg_catalog.pg_attribute a
        JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND a.attnum > 0
          AND NOT a.attisdropped
        ORDER BY n.nspname, c.relname, a.attnum
        LIMIT 10001
      `),
    );
    const columnOverflow = columnRows.length > MAX_CATALOG_COLUMNS;
    const columns: ColumnPrivilegeRow[] = columnRows
      .slice(0, MAX_CATALOG_COLUMNS)
      .map((row) => ({
        schemaName: readString(row, 'nspname'),
        relname: readString(row, 'relname'),
        attname: readString(row, 'attname'),
        attnum: readNumber(row, 'attnum'),
        privileges: {
          SELECT: readBoolean(row, 'sel'),
          INSERT: readBoolean(row, 'ins'),
          UPDATE: readBoolean(row, 'upd'),
          REFERENCES: readBoolean(row, 'ref'),
        },
      }));

    // Sequence rows beyond the cap are kept (not sliced) so the validator's
    // length bound refuses the overflow.
    const sequenceRows = asRows(
      await tx.execute(sql`
        SELECT
          n.nspname::text AS nspname,
          c.relname::text AS relname,
          has_sequence_privilege(current_user, c.oid, 'USAGE') AS usage,
          has_sequence_privilege(current_user, c.oid, 'SELECT') AS select,
          has_sequence_privilege(current_user, c.oid, 'UPDATE') AS update
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE ${NON_SYSTEM_SCHEMA_PREDICATE}
          AND c.relkind = 'S'
        ORDER BY n.nspname, c.relname
        LIMIT 10001
      `),
    );
    const sequences: SequencePrivilegeRow[] = sequenceRows.map((row) => ({
      schemaName: readString(row, 'nspname'),
      relname: readString(row, 'relname'),
      usage: readBoolean(row, 'usage'),
      select: readBoolean(row, 'select'),
      update: readBoolean(row, 'update'),
    }));

    const publicAclRows = asRows(
      await tx.execute(sql`
        SELECT
          c.relname::text AS relname,
          NULL::text AS attname,
          acl.privilege_type::text AS privilege,
          acl.is_grantable AS grantable
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN LATERAL aclexplode(
          COALESCE(c.relacl, acldefault('r', c.relowner))
        ) AS acl
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND c.relname IN (${sql.raw(financeList)})
          AND acl.grantee = 0
        UNION ALL
        SELECT
          c.relname::text AS relname,
          a.attname::text AS attname,
          acl.privilege_type::text AS privilege,
          acl.is_grantable AS grantable
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
        CROSS JOIN LATERAL aclexplode(
          COALESCE(a.attacl, acldefault('c', c.relowner))
        ) AS acl
        WHERE n.nspname = 'public'
          AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND c.relname IN (${sql.raw(financeList)})
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND acl.grantee = 0
        LIMIT 10001
      `),
    );
    if (publicAclRows.length > MAX_CATALOG_RELATIONS) {
      return emptySnapshot({ queryFailed: true });
    }
    const publicFinanceGrants: PublicAclRow[] = publicAclRows.map((row) => ({
      relname: readString(row, 'relname'),
      attname: readNullableString(row, 'attname'),
      privilege: readString(row, 'privilege'),
      grantable: readBoolean(row, 'grantable'),
    }));

    const grantOptionRow = singleRow(
      await tx.execute(sql`
        SELECT (
          has_database_privilege(current_user, current_database(), 'CONNECT WITH GRANT OPTION')
          OR has_schema_privilege(current_user, 'public', 'USAGE WITH GRANT OPTION')
          OR EXISTS (
            SELECT 1
            FROM pg_catalog.pg_class c
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND (c.relname IN (${sql.raw(financeList)}) OR c.relname IN ('story', 'user'))
              AND (
                has_table_privilege(current_user, c.oid, 'SELECT WITH GRANT OPTION')
                OR has_table_privilege(current_user, c.oid, 'INSERT WITH GRANT OPTION')
                OR has_table_privilege(current_user, c.oid, 'UPDATE WITH GRANT OPTION')
              )
          )
          OR EXISTS (
            SELECT 1
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public'
              AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
              AND (c.relname IN (${sql.raw(financeList)}) OR c.relname IN ('story', 'user'))
              AND a.attnum > 0
              AND NOT a.attisdropped
              AND (
                has_column_privilege(current_user, a.attrelid, a.attnum, 'SELECT WITH GRANT OPTION')
                OR has_column_privilege(current_user, a.attrelid, a.attnum, 'INSERT WITH GRANT OPTION')
                OR has_column_privilege(current_user, a.attrelid, a.attnum, 'UPDATE WITH GRANT OPTION')
              )
          )
        ) AS grant_option_on_finance
      `),
    );

    const securityRow = singleRow(
      await tx.execute(sql`
        SELECT COUNT(*)::int AS count
        FROM pg_catalog.pg_proc p
        JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND p.prosecdef
      `),
    );

    return {
      currentDatabase: readString(sessionRow, 'current_database'),
      databaseOid: readOid(sessionRow, 'database_oid'),
      sessionUser: readString(sessionRow, 'session_user'),
      currentUser: readString(sessionRow, 'current_user'),
      inRecovery: readBoolean(sessionRow, 'in_recovery'),
      tempSchema: readTempSchema(sessionRow, 'temp_schema'),
      roleCanLogin: readBoolean(sessionRow, 'role_can_login'),
      roleSuper: readBoolean(sessionRow, 'role_super'),
      roleCreateRole: readBoolean(sessionRow, 'role_create_role'),
      roleCreateDb: readBoolean(sessionRow, 'role_create_db'),
      roleReplication: readBoolean(sessionRow, 'role_replication'),
      roleBypassRls: readBoolean(sessionRow, 'role_bypass_rls'),
      crossProtectedMembership: readBoolean(membershipRow, 'cross_membership'),
      ownsDatabase: readBoolean(ownershipRow, 'owns_database'),
      ownsPublicSchema: readBoolean(ownershipRow, 'owns_public_schema'),
      ownsUserRelation: readBoolean(ownershipRow, 'owns_user_relation'),
      canCreateDb: readBoolean(privilegeRow, 'can_create_db'),
      canTempDb: readBoolean(privilegeRow, 'can_temp_db'),
      canCreatePublic: readBoolean(privilegeRow, 'can_create_public'),
      unexpectedSchemaPrivilege: readBoolean(
        privilegeRow,
        'unexpected_schema_privilege',
      ),
      canConnect: readBoolean(privilegeRow, 'can_connect'),
      canUsagePublic: readBoolean(privilegeRow, 'can_usage_public'),
      relations,
      columns,
      sequences,
      publicFinanceGrants,
      grantOptionOnFinance: readBoolean(
        grantOptionRow,
        'grant_option_on_finance',
      ),
      unauthorizedSecurityDefinerCount: readNumber(securityRow, 'count'),
      relationOverflow,
      columnOverflow,
      queryFailed: false,
    };
  } catch {
    // Load boundary: a driver failure or a static CatalogInvalidError both
    // fail closed. Nothing else catches catalog-decoding errors.
    return emptySnapshot({ queryFailed: true });
  }
}

function emptySnapshot(
  overrides: Partial<ProtectedSessionSnapshot>,
): ProtectedSessionSnapshot {
  return {
    currentDatabase: '',
    databaseOid: 0,
    sessionUser: '',
    currentUser: '',
    inRecovery: true,
    tempSchema: 'missing',
    roleCanLogin: false,
    roleSuper: true,
    roleCreateRole: true,
    roleCreateDb: true,
    roleReplication: true,
    roleBypassRls: true,
    crossProtectedMembership: true,
    ownsDatabase: true,
    ownsPublicSchema: true,
    ownsUserRelation: true,
    canCreateDb: true,
    canTempDb: true,
    canCreatePublic: true,
    unexpectedSchemaPrivilege: true,
    canConnect: false,
    canUsagePublic: false,
    relations: [],
    columns: [],
    sequences: [],
    publicFinanceGrants: [],
    grantOptionOnFinance: true,
    unauthorizedSecurityDefinerCount: Number.MAX_SAFE_INTEGER,
    relationOverflow: true,
    columnOverflow: true,
    queryFailed: true,
    ...overrides,
  };
}