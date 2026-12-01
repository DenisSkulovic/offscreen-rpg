import { sql } from 'drizzle-orm';
import {
  acquireTransactionAdvisoryLock,
  DatabaseTransactionError,
  type Database,
  type Transaction,
} from '@offscreen/db';
import type {
  CustodyCode,
  LockedMethod,
  LockedTransactionKind,
  ProtectedTargetIdentity,
  Result,
  RuntimeLockedMethod,
  OperatorLockedMethod,
  TrustedAuthority,
  TrustedAuthorityRole,
} from './contracts.js';

export const CUSTODY_ADVISORY_LOCK_KEY = 714_092_631;

const MAX_CATALOG_RELATIONS = 10_000;
const MAX_CATALOG_COLUMNS = 10_000;

const METRICS = [
  'requests',
  'input_tokens',
  'generated_tokens',
  'background_jobs',
  'microusd',
] as const;

const FINANCE_RELATIONS = [
  'inference_paid_lane',
  'usage_budget_scope_revision',
  'usage_budget_scope_current',
  'inference_grant_binding',
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
  'storyteller_funding',
  'storyteller_run',
  'storyteller_operation',
  'storyteller_attempt',
  'storyteller_usage_allocation',
  'storyteller_current_platform_policy',
  'storyteller_current_owner_grant',
  'generation',
] as const;

const TABLE_SELECT_REQUIRED = new Set<string>([
  ...FINANCE_RELATIONS,
  'story',
  'user',
]);

const COLUMN_SELECT_ONLY: Readonly<Record<string, readonly string[]>> = {
  story: ['id', 'owner_id'],
  user: ['id'],
};

const RUNTIME_INSERT_TABLES = new Set([
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
]);

const OPERATOR_INSERT_TABLES = new Set([
  'usage_budget_scope_revision',
  'usage_budget_scope_current',
  'inference_grant_binding',
]);

const RUNTIME_METHODS = new Set<RuntimeLockedMethod>([
  'openOperation',
  'resolveInvocation',
  'reserveAttempt',
  'authorizeDispatch',
  'finishAttempt',
  'inspectOperation',
  'closeOperation',
]);

const OPERATOR_METHODS = new Set<OperatorLockedMethod>([
  'inspectOperation',
  'publishScopeSnapshot',
  'bindGrant',
  'closeAbandonedOperation',
  'reconcileClaimedAttempt',
]);

const RELATION_PRIVILEGES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
] as const;

const COLUMN_PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'REFERENCES'] as const;

type RelationPrivilege = (typeof RELATION_PRIVILEGES)[number];
type ColumnPrivilege = (typeof COLUMN_PRIVILEGES)[number];

type RelationPrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  relkind: string;
  /** Count of live (non-dropped, attnum > 0) columns of the relation. */
  columnCount: number;
  privileges: Readonly<Record<RelationPrivilege, boolean>>;
}>;

type ColumnPrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  attname: string;
  attnum: number;
  privileges: Readonly<Record<ColumnPrivilege, boolean>>;
}>;

type SequencePrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  usage: boolean;
  select: boolean;
  update: boolean;
}>;

type PublicAclRow = Readonly<{
  relname: string;
  attname: string | null;
  privilege: string;
  grantable: boolean;
}>;

export type ProtectedSessionSnapshot = Readonly<{
  currentDatabase: string;
  databaseOid: number;
  sessionUser: string;
  currentUser: string;
  inRecovery: boolean;
  tempSchema: string | null;
  roleCanLogin: boolean;
  roleSuper: boolean;
  roleCreateRole: boolean;
  roleCreateDb: boolean;
  roleReplication: boolean;
  roleBypassRls: boolean;
  crossProtectedMembership: boolean;
  ownsDatabase: boolean;
  ownsPublicSchema: boolean;
  ownsUserRelation: boolean;
  canCreateDb: boolean;
  canTempDb: boolean;
  canCreatePublic: boolean;
  unexpectedSchemaPrivilege: boolean;
  canConnect: boolean;
  canUsagePublic: boolean;
  relations: readonly RelationPrivilegeRow[];
  columns: readonly ColumnPrivilegeRow[];
  sequences: readonly SequencePrivilegeRow[];
  publicFinanceGrants: readonly PublicAclRow[];
  grantOptionOnFinance: boolean;
  unauthorizedSecurityDefinerCount: number;
  relationOverflow: boolean;
  columnOverflow: boolean;
  queryFailed: boolean;
}>;

function operationVectorMutableColumns(): string[] {
  const columns = [
    'state',
    'revision',
    'updated_at',
    'admitted_attempts',
    'dispatched_rounds',
    'close_receipt',
    'close_hash',
    'closed_at',
  ];
  for (const metric of METRICS) {
    columns.push(`unallocated_${metric}`);
    columns.push(`pending_${metric}`);
    columns.push(`actual_${metric}`);
  }
  return columns;
}

function attemptMutableColumns(): string[] {
  const columns = [
    'state',
    'revision',
    'updated_at',
    'dispatch_at',
    'settled_at',
    'dispatch_receipt',
    'dispatch_hash',
    'receipt',
    'receipt_hash',
    'result',
    'result_hash',
    'partial_evidence',
    'conflict_evidence',
    'outcome',
    'failure_code',
  ];
  for (const metric of METRICS) {
    columns.push(`actual_${metric}`);
  }
  return columns;
}

const SHARED_UPDATE_COLUMNS: Readonly<
  Record<string, readonly string[] | undefined>
> = {
  storyteller_funding: ['reserved_microusd', 'settled_microusd', 'stopped'],
  storyteller_run: ['reserved_microusd', 'settled_microusd', 'admitted_attempts'],
  inference_paid_lane: ['stopped', 'revision', 'updated_at'],
  inference_operation: operationVectorMutableColumns(),
  inference_attempt: attemptMutableColumns(),
  inference_operation_window: [
    'unallocated_quantity',
    'pending_quantity',
    'actual_quantity',
    'released_quantity',
    'revision',
  ],
  inference_usage_allocation: [
    'actual_quantity',
    'state',
    'dispatch_at',
    'settled_at',
  ],
};

const OPERATOR_ONLY_UPDATE_COLUMNS: Readonly<Record<string, readonly string[]>> =
  {
    usage_budget_scope_current: ['revision'],
  };

function expectedInsertTables(role: TrustedAuthorityRole): ReadonlySet<string> {
  return role === 'runtime' ? RUNTIME_INSERT_TABLES : OPERATOR_INSERT_TABLES;
}

function roleName(
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): string {
  return role === 'runtime' ? target.runtimeRole : target.operatorRole;
}

function otherProtectedRole(
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): string {
  return role === 'runtime' ? target.operatorRole : target.runtimeRole;
}

class ProtectedSessionRefusedError extends Error {
  constructor() {
    super('protected session refused');
    this.name = 'ProtectedSessionRefusedError';
  }
}

function isMethodAllowed(
  authorityRole: TrustedAuthorityRole,
  method: LockedMethod,
): boolean {
  if (authorityRole === 'runtime') {
    return RUNTIME_METHODS.has(method as RuntimeLockedMethod);
  }
  return OPERATOR_METHODS.has(method as OperatorLockedMethod);
}

function policyForKind(
  kind: LockedTransactionKind,
  role: TrustedAuthorityRole,
): Parameters<Database['transaction']>[0] {
  const workload = role === 'operator' ? 'admin' : 'worker';
  if (
    kind === 'settlement' ||
    kind === 'close' ||
    kind === 'recovery'
  ) {
    return {
      name: 'database.transaction',
      workload,
      isolation: 'read committed',
      readOnly: false,
      retry: 'none',
      timeoutMs: 10_000,
      statementTimeoutMs: 5_000,
      lockTimeoutMs: 2_000,
    };
  }
  return {
    name: 'database.transaction',
    workload,
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 3_000,
    statementTimeoutMs: 2_000,
    lockTimeoutMs: 1_000,
  };
}

function readBoolean(row: Record<string, unknown>, key: string): boolean {
  const value = row[key];
  if (value === true || value === 't' || value === 'true' || value === 1) {
    return true;
  }
  return false;
}

function readString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value === 'string') {
    return value;
  }
  if (value === null || value === undefined) {
    return '';
  }
  return String(value);
}

function readNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return Number(value);
  }
  return Number.NaN;
}

function asRows(result: { rows?: unknown }): Record<string, unknown>[] {
  if (!Array.isArray(result.rows)) {
    return [];
  }
  return result.rows.filter(
    (row): row is Record<string, unknown> =>
      typeof row === 'object' && row !== null,
  );
}

function isOidInRange(oid: number): boolean {
  return Number.isInteger(oid) && oid >= 1 && oid <= 4_294_967_295;
}

const MAX_IDENTIFIER_BYTES = 63;

function isIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.includes('\u0000') &&
    Buffer.byteLength(value, 'utf8') <= MAX_IDENTIFIER_BYTES
  );
}

function hasExactBooleanFlags(
  value: unknown,
  keys: readonly string[],
): value is Readonly<Record<string, boolean>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const actual = Object.keys(record);
  if (actual.length !== keys.length) {
    return false;
  }
  return keys.every((key) => typeof record[key] === 'boolean');
}

const RELATION_KINDS: ReadonlySet<string> = new Set(['r', 'p', 'v', 'm', 'f']);
const TABLE_KINDS: ReadonlySet<string> = new Set(['r', 'p']);

type ExpectedRelation = Readonly<{
  table: Readonly<Record<RelationPrivilege, boolean>>;
  /** Column name to expected effective flags; every listed column must exist. */
  requiredColumns: readonly string[];
  column: (attname: string) => Readonly<Record<ColumnPrivilege, boolean>>;
}>;

const NO_RELATION_PRIVILEGES: Readonly<Record<RelationPrivilege, boolean>> = {
  SELECT: false,
  INSERT: false,
  UPDATE: false,
  DELETE: false,
  TRUNCATE: false,
  REFERENCES: false,
  TRIGGER: false,
  MAINTAIN: false,
};

const NO_COLUMN_PRIVILEGES: Readonly<Record<ColumnPrivilege, boolean>> = {
  SELECT: false,
  INSERT: false,
  UPDATE: false,
  REFERENCES: false,
};

function expectedRelation(
  schemaName: string,
  relname: string,
  role: TrustedAuthorityRole,
): ExpectedRelation {
  if (schemaName === 'public' && (FINANCE_RELATIONS as readonly string[]).includes(relname)) {
    const insert = expectedInsertTables(role).has(relname);
    const mutable = [
      ...(SHARED_UPDATE_COLUMNS[relname] ?? []),
      ...(role === 'operator' ? OPERATOR_ONLY_UPDATE_COLUMNS[relname] ?? [] : []),
    ];
    return {
      table: { ...NO_RELATION_PRIVILEGES, SELECT: true, INSERT: insert },
      requiredColumns: mutable,
      column: (attname) => ({
        SELECT: true,
        INSERT: insert,
        UPDATE: mutable.includes(attname),
        REFERENCES: false,
      }),
    };
  }
  if (schemaName === 'public' && (relname === 'story' || relname === 'user')) {
    const selectable = COLUMN_SELECT_ONLY[relname] ?? [];
    return {
      table: NO_RELATION_PRIVILEGES,
      requiredColumns: selectable,
      column: (attname) => ({
        ...NO_COLUMN_PRIVILEGES,
        SELECT: selectable.includes(attname),
      }),
    };
  }
  return {
    table: NO_RELATION_PRIVILEGES,
    requiredColumns: [],
    column: () => NO_COLUMN_PRIVILEGES,
  };
}

function flagsMatch(
  actual: Readonly<Record<string, boolean>>,
  expected: Readonly<Record<string, boolean>>,
  keys: readonly string[],
): boolean {
  return keys.every((key) => actual[key] === expected[key]);
}

function qualifiedKey(...parts: readonly string[]): string {
  return parts.join('\u0000');
}

/**
 * Pure effective-privilege validator for a protected session snapshot.
 *
 * Aggregate flag meanings (field names retained for ABI stability):
 * - crossProtectedMembership: any pg_auth_members edge with either endpoint a
 *   protected role (either direction, any third role).
 * - ownsUserRelation: the role owns any non-system schema, relation (incl.
 *   sequences/indexes) or routine, not only public relations.
 * - grantOptionOnFinance: any effective privilege held with grant option over
 *   the database, public schema, or finance/identity relations or columns.
 * - canCreatePublic: CREATE on public (retained); unexpectedSchemaPrivilege
 *   covers CREATE on any non-system schema or USAGE on a nonpublic one.
 * Relation/column/sequence identities are schema-qualified and every flag is
 * required to be an actual boolean; the expected effective matrix is exact.
 */
export function validateProtectedSession(
  snapshot: ProtectedSessionSnapshot,
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): 'ok' | 'not-authorized' {
  if (snapshot.queryFailed !== false) {
    return 'not-authorized';
  }
  if (snapshot.relationOverflow !== false || snapshot.columnOverflow !== false) {
    return 'not-authorized';
  }
  if (
    snapshot.currentDatabase !== target.databaseName ||
    snapshot.databaseOid !== target.databaseOid ||
    !isOidInRange(target.databaseOid)
  ) {
    return 'not-authorized';
  }
  const expectedRole = roleName(target, role);
  if (
    snapshot.sessionUser !== expectedRole ||
    snapshot.currentUser !== expectedRole
  ) {
    return 'not-authorized';
  }
  if (snapshot.inRecovery !== false || snapshot.tempSchema !== null) {
    return 'not-authorized';
  }
  if (
    snapshot.roleCanLogin !== true ||
    snapshot.roleSuper !== false ||
    snapshot.roleCreateRole !== false ||
    snapshot.roleCreateDb !== false ||
    snapshot.roleReplication !== false ||
    snapshot.roleBypassRls !== false
  ) {
    return 'not-authorized';
  }
  if (
    snapshot.crossProtectedMembership !== false ||
    snapshot.ownsDatabase !== false ||
    snapshot.ownsPublicSchema !== false ||
    snapshot.ownsUserRelation !== false
  ) {
    return 'not-authorized';
  }
  if (
    snapshot.canCreateDb !== false ||
    snapshot.canTempDb !== false ||
    snapshot.canCreatePublic !== false ||
    snapshot.unexpectedSchemaPrivilege !== false
  ) {
    return 'not-authorized';
  }
  if (snapshot.canConnect !== true || snapshot.canUsagePublic !== true) {
    return 'not-authorized';
  }
  if (
    snapshot.grantOptionOnFinance !== false ||
    snapshot.unauthorizedSecurityDefinerCount !== 0
  ) {
    return 'not-authorized';
  }

  if (
    !Array.isArray(snapshot.publicFinanceGrants) ||
    snapshot.publicFinanceGrants.length > 0
  ) {
    return 'not-authorized';
  }
  if (
    !Array.isArray(snapshot.relations) ||
    !Array.isArray(snapshot.columns) ||
    !Array.isArray(snapshot.sequences) ||
    snapshot.relations.length > MAX_CATALOG_RELATIONS ||
    snapshot.columns.length > MAX_CATALOG_COLUMNS ||
    snapshot.sequences.length > MAX_CATALOG_RELATIONS
  ) {
    return 'not-authorized';
  }

  const relationByKey = new Map<string, RelationPrivilegeRow>();
  for (const relation of snapshot.relations) {
    if (
      typeof relation !== 'object' ||
      relation === null ||
      !isIdentifier(relation.schemaName) ||
      !isIdentifier(relation.relname) ||
      typeof relation.relkind !== 'string' ||
      !RELATION_KINDS.has(relation.relkind) ||
      !Number.isSafeInteger(relation.columnCount) ||
      relation.columnCount < 0 ||
      relation.columnCount > MAX_CATALOG_COLUMNS ||
      !hasExactBooleanFlags(relation.privileges, RELATION_PRIVILEGES)
    ) {
      return 'not-authorized';
    }
    const key = qualifiedKey(relation.schemaName, relation.relname);
    if (relationByKey.has(key)) {
      return 'not-authorized';
    }
    relationByKey.set(key, relation);
  }

  const columnsByRelation = new Map<string, Map<string, ColumnPrivilegeRow>>();
  const attnumsByRelation = new Map<string, Set<number>>();
  for (const column of snapshot.columns) {
    if (
      typeof column !== 'object' ||
      column === null ||
      !isIdentifier(column.schemaName) ||
      !isIdentifier(column.relname) ||
      !isIdentifier(column.attname) ||
      !Number.isSafeInteger(column.attnum) ||
      column.attnum < 1 ||
      !hasExactBooleanFlags(column.privileges, COLUMN_PRIVILEGES)
    ) {
      return 'not-authorized';
    }
    const relationKey = qualifiedKey(column.schemaName, column.relname);
    if (!relationByKey.has(relationKey)) {
      return 'not-authorized';
    }
    const byName = columnsByRelation.get(relationKey) ?? new Map();
    const attnums = attnumsByRelation.get(relationKey) ?? new Set();
    if (byName.has(column.attname) || attnums.has(column.attnum)) {
      return 'not-authorized';
    }
    byName.set(column.attname, column);
    attnums.add(column.attnum);
    columnsByRelation.set(relationKey, byName);
    attnumsByRelation.set(relationKey, attnums);
  }

  const sequenceKeys = new Set<string>();
  for (const sequence of snapshot.sequences) {
    if (
      typeof sequence !== 'object' ||
      sequence === null ||
      !isIdentifier(sequence.schemaName) ||
      !isIdentifier(sequence.relname) ||
      typeof sequence.usage !== 'boolean' ||
      typeof sequence.select !== 'boolean' ||
      typeof sequence.update !== 'boolean'
    ) {
      return 'not-authorized';
    }
    const key = qualifiedKey(sequence.schemaName, sequence.relname);
    if (sequenceKeys.has(key) || relationByKey.has(key)) {
      return 'not-authorized';
    }
    sequenceKeys.add(key);
    if (sequence.usage || sequence.select || sequence.update) {
      return 'not-authorized';
    }
  }

  const required = [...TABLE_SELECT_REQUIRED];
  for (const name of required) {
    const relation = relationByKey.get(qualifiedKey('public', name));
    if (
      !relation ||
      !TABLE_KINDS.has(relation.relkind) ||
      relation.columnCount < 1
    ) {
      return 'not-authorized';
    }
  }

  for (const relation of relationByKey.values()) {
    const key = qualifiedKey(relation.schemaName, relation.relname);
    const columns = columnsByRelation.get(key) ?? new Map<string, ColumnPrivilegeRow>();
    if (columns.size !== relation.columnCount) {
      return 'not-authorized';
    }
    const expected = expectedRelation(relation.schemaName, relation.relname, role);
    if (
      !flagsMatch(relation.privileges, expected.table, RELATION_PRIVILEGES)
    ) {
      return 'not-authorized';
    }
    for (const attname of expected.requiredColumns) {
      if (!columns.has(attname)) {
        return 'not-authorized';
      }
    }
    for (const column of columns.values()) {
      if (
        !flagsMatch(
          column.privileges,
          expected.column(column.attname),
          COLUMN_PRIVILEGES,
        )
      ) {
        return 'not-authorized';
      }
    }
  }

  return 'ok';
}

async function loadSessionCatalog(
  tx: Transaction,
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): Promise<ProtectedSessionSnapshot> {
  const expectedRole = roleName(target, role);
  const otherRole = otherProtectedRole(target, role);
  const financeList = FINANCE_RELATIONS.map((name) => `'${name}'`).join(',');

  try {
    const sessionResult = await tx.execute(sql`
      SELECT
        current_database() AS current_database,
        current_user::text AS current_user,
        session_user::text AS session_user,
        pg_is_in_recovery() AS in_recovery,
        pg_my_temp_schema()::text AS temp_schema,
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
    `);
    const sessionRows = asRows(sessionResult);
    if (sessionRows.length !== 1) {
      return emptySnapshot({ queryFailed: true });
    }
    const sessionRow = sessionRows[0] as Record<string, unknown>;

    const membershipResult = await tx.execute(sql`
      SELECT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_auth_members m
        JOIN pg_catalog.pg_roles member ON member.oid = m.member
        JOIN pg_catalog.pg_roles parent_role ON parent_role.oid = m.roleid
        WHERE (
          (member.rolname = ${expectedRole} AND parent_role.rolname = ${otherRole})
          OR (member.rolname = ${otherRole} AND parent_role.rolname = ${expectedRole})
        )
      ) AS cross_membership
    `);
    const membershipRows = asRows(membershipResult);
    const crossProtectedMembership =
      membershipRows.length === 1
        ? readBoolean(membershipRows[0] as Record<string, unknown>, 'cross_membership')
        : true;

    const ownershipResult = await tx.execute(sql`
      SELECT
        EXISTS (
          SELECT 1
          FROM pg_catalog.pg_database d
          WHERE d.datname = current_database()
            AND pg_get_userbyid(d.datdba) = current_user
        ) AS owns_database,
        EXISTS (
          SELECT 1
          FROM pg_catalog.pg_namespace n
          WHERE n.nspname = 'public'
            AND pg_get_userbyid(n.nspowner) = current_user
        ) AS owns_public_schema,
        EXISTS (
          SELECT 1
          FROM pg_catalog.pg_class c
          JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')
            AND pg_get_userbyid(c.relowner) = current_user
        ) AS owns_user_relation
    `);
    const ownershipRows = asRows(ownershipResult);
    const ownership =
      ownershipRows.length === 1
        ? (ownershipRows[0] as Record<string, unknown>)
        : {};

    const dbPrivilegeResult = await tx.execute(sql`
      SELECT
        has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_db,
        has_database_privilege(current_user, current_database(), 'TEMP') AS can_temp_db,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create_public,
        has_database_privilege(current_user, current_database(), 'CONNECT') AS can_connect,
        has_schema_privilege(current_user, 'public', 'USAGE') AS can_usage_public
    `);
    const dbPrivilegeRows = asRows(dbPrivilegeResult);
    const dbPrivileges =
      dbPrivilegeRows.length === 1
        ? (dbPrivilegeRows[0] as Record<string, unknown>)
        : {};

    const relationsResult = await tx.execute(sql`
      SELECT
        c.relname::text AS relname,
        c.relkind::text AS relkind,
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
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND c.relname NOT LIKE 'pg_%'
      ORDER BY c.relname
      LIMIT 10001
    `);
    const relationRows = asRows(relationsResult);
    const relationOverflow = relationRows.length > MAX_CATALOG_RELATIONS;
    const relations: RelationPrivilegeRow[] = relationRows
      .slice(0, MAX_CATALOG_RELATIONS)
      .map((row) => ({
        schemaName: 'public',
        relname: readString(row, 'relname'),
        relkind: readString(row, 'relkind'),
        columnCount: Number.NaN, // T02 replaces with catalog column_count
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

    const columnsResult = await tx.execute(sql`
      SELECT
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
      WHERE n.nspname = 'public'
        AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND a.attnum > 0
        AND NOT a.attisdropped
      ORDER BY c.relname, a.attnum
      LIMIT 10001
    `);
    const columnRows = asRows(columnsResult);
    const columnOverflow = columnRows.length > MAX_CATALOG_COLUMNS;
    const columns: ColumnPrivilegeRow[] = columnRows
      .slice(0, MAX_CATALOG_COLUMNS)
      .map((row) => ({
        schemaName: 'public',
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

    const sequencesResult = await tx.execute(sql`
      SELECT
        c.relname::text AS relname,
        has_sequence_privilege(current_user, c.oid, 'USAGE') AS usage,
        has_sequence_privilege(current_user, c.oid, 'SELECT') AS select,
        has_sequence_privilege(current_user, c.oid, 'UPDATE') AS update
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'S'
      ORDER BY c.relname
      LIMIT 10001
    `);
    const sequenceRows = asRows(sequencesResult);
    const sequences: SequencePrivilegeRow[] = sequenceRows.map((row) => ({
      schemaName: 'public',
      relname: readString(row, 'relname'),
      usage: readBoolean(row, 'usage'),
      select: readBoolean(row, 'select'),
      update: readBoolean(row, 'update'),
    }));

    const publicAclResult = await tx.execute(sql`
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
    `);
    const publicFinanceGrants: PublicAclRow[] = asRows(publicAclResult).map(
      (row) => ({
        relname: readString(row, 'relname'),
        attname: row.attname === null ? null : readString(row, 'attname'),
        privilege: readString(row, 'privilege'),
        grantable: readBoolean(row, 'grantable'),
      }),
    );

    const grantOptionResult = await tx.execute(sql`
      SELECT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_class c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN LATERAL aclexplode(
          COALESCE(c.relacl, acldefault('r', c.relowner))
        ) AS acl
        JOIN pg_catalog.pg_roles grantee ON grantee.oid = acl.grantee
        WHERE n.nspname = 'public'
          AND c.relname IN (${sql.raw(financeList)})
          AND grantee.rolname = current_user
          AND acl.is_grantable
      ) AS grant_option_on_finance
    `);
    const grantOptionRows = asRows(grantOptionResult);
    const grantOptionOnFinance =
      grantOptionRows.length === 1
        ? readBoolean(
            grantOptionRows[0] as Record<string, unknown>,
            'grant_option_on_finance',
          )
        : true;

    const securityDefinerResult = await tx.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND p.prosecdef
    `);
    const securityRows = asRows(securityDefinerResult);
    const unauthorizedSecurityDefinerCount =
      securityRows.length === 1
        ? readNumber(
            securityRows[0] as Record<string, unknown>,
            'count',
          )
        : Number.MAX_SAFE_INTEGER;

    return {
      currentDatabase: readString(sessionRow, 'current_database'),
      databaseOid: readNumber(sessionRow, 'database_oid'),
      sessionUser: readString(sessionRow, 'session_user'),
      currentUser: readString(sessionRow, 'current_user'),
      inRecovery: readBoolean(sessionRow, 'in_recovery'),
      tempSchema: sessionRow.temp_schema === null ? null : readString(sessionRow, 'temp_schema'),
      roleCanLogin: readBoolean(sessionRow, 'role_can_login'),
      roleSuper: readBoolean(sessionRow, 'role_super'),
      roleCreateRole: readBoolean(sessionRow, 'role_create_role'),
      roleCreateDb: readBoolean(sessionRow, 'role_create_db'),
      roleReplication: readBoolean(sessionRow, 'role_replication'),
      roleBypassRls: readBoolean(sessionRow, 'role_bypass_rls'),
      crossProtectedMembership,
      ownsDatabase: readBoolean(ownership, 'owns_database'),
      ownsPublicSchema: readBoolean(ownership, 'owns_public_schema'),
      ownsUserRelation: readBoolean(ownership, 'owns_user_relation'),
      canCreateDb: readBoolean(dbPrivileges, 'can_create_db'),
      canTempDb: readBoolean(dbPrivileges, 'can_temp_db'),
      canCreatePublic: readBoolean(dbPrivileges, 'can_create_public'),
      unexpectedSchemaPrivilege: true, // T02 replaces with catalog query; fail closed meanwhile
      canConnect: readBoolean(dbPrivileges, 'can_connect'),
      canUsagePublic: readBoolean(dbPrivileges, 'can_usage_public'),
      relations,
      columns,
      sequences,
      publicFinanceGrants,
      grantOptionOnFinance,
      unauthorizedSecurityDefinerCount,
      relationOverflow,
      columnOverflow,
      queryFailed: false,
    };
  } catch {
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

export async function verifyProtectedSession(
  tx: Transaction,
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): Promise<void> {
  const snapshot = await loadSessionCatalog(tx, target, role);
  if (validateProtectedSession(snapshot, target, role) !== 'ok') {
    throw new ProtectedSessionRefusedError();
  }
}

export type CustodyStore = Readonly<{
  authority: TrustedAuthority;
  runLocked: <T>(
    method: LockedMethod,
    kind: LockedTransactionKind,
    callback: (tx: Transaction) => Promise<T>,
  ) => Promise<Result<T>>;
}>;

function mapTransactionError(error: unknown): CustodyCode {
  if (error instanceof ProtectedSessionRefusedError) {
    return 'not-authorized';
  }
  if (
    error instanceof DatabaseTransactionError &&
    (error.category === 'unavailable' || error.category === 'timeout')
  ) {
    return 'db-unavailable';
  }
  return 'invalid-state';
}

export function createCustodyStore(
  database: Pick<Database, 'transaction'>,
  trustedAuthority: TrustedAuthority,
): CustodyStore {
  const authority = Object.freeze({
    ...trustedAuthority,
    target: Object.freeze({ ...trustedAuthority.target }),
    route: Object.freeze({ ...trustedAuthority.route }),
  });

  async function runLocked<T>(
    method: LockedMethod,
    kind: LockedTransactionKind,
    callback: (tx: Transaction) => Promise<T>,
  ): Promise<Result<T>> {
    if (!isMethodAllowed(authority.role, method)) {
      return { kind: 'refused', code: 'not-authorized' };
    }

    try {
      const value = await database.transaction(
        policyForKind(kind, authority.role),
        async (tx) => {
          await tx.execute(
            sql`SET LOCAL search_path TO pg_catalog, public`,
          );
          await acquireTransactionAdvisoryLock(tx, CUSTODY_ADVISORY_LOCK_KEY);
          await verifyProtectedSession(tx, authority.target, authority.role);
          return callback(tx);
        },
      );
      return { kind: 'ok', value };
    } catch (error: unknown) {
      if (
        error instanceof DatabaseTransactionError &&
        error.category === 'commit-unknown'
      ) {
        return { kind: 'unknown', code: 'commit-unknown' };
      }
      return { kind: 'refused', code: mapTransactionError(error) };
    }
  }

  return Object.freeze({
    authority,
    runLocked,
  });
}
