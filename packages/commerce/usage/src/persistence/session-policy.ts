import type {
  ProtectedTargetIdentity,
  TrustedAuthorityRole,
} from '../contracts.js';

export const MAX_CATALOG_RELATIONS = 10_000;
export const MAX_CATALOG_COLUMNS = 10_000;

const METRICS = [
  'requests',
  'input_tokens',
  'generated_tokens',
  'background_jobs',
  'microusd',
] as const;

export const FINANCE_RELATIONS = [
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

export type RelationPrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  relkind: string;
  /** Count of live (non-dropped, attnum > 0) columns of the relation. */
  columnCount: number;
  privileges: Readonly<Record<RelationPrivilege, boolean>>;
}>;

export type ColumnPrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  attname: string;
  attnum: number;
  privileges: Readonly<Record<ColumnPrivilege, boolean>>;
}>;

export type SequencePrivilegeRow = Readonly<{
  schemaName: string;
  relname: string;
  usage: boolean;
  select: boolean;
  update: boolean;
}>;

export type PublicAclRow = Readonly<{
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

export function roleName(
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): string {
  return role === 'runtime' ? target.runtimeRole : target.operatorRole;
}

export function otherProtectedRole(
  target: ProtectedTargetIdentity,
  role: TrustedAuthorityRole,
): string {
  return role === 'runtime' ? target.operatorRole : target.runtimeRole;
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