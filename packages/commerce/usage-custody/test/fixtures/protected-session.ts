import { getTableColumns, getTableName } from 'drizzle-orm';
import {
  storytellerAttempt,
  storytellerCurrentOwnerGrant,
  storytellerCurrentPlatformPolicy,
  storytellerFunding,
  storytellerOperation,
  storytellerRun,
  storytellerUsageAllocation,
} from '@offscreen/story-persistence/storyteller';
import { generation } from '@offscreen/story-persistence/generations';
import { story } from '@offscreen/story-persistence/stories';
import {
  inferenceAttempt,
  inferenceGenerationClaim,
  inferenceGrantBinding,
  inferenceOperation,
  inferenceOperationWindow,
  inferencePaidLane,
  inferenceUsageAllocation,
  usageBudgetScopeCurrent,
  usageBudgetScopeRevision,
} from '../../src/schema/index.js';
import type { ProtectedTargetIdentity } from '../../src/contracts.js';
import type { ProtectedSessionSnapshot } from '../../src/persistence/storage.js';

/**
 * Shared realistic protected-session fixture. The expected matrix below is
 * spelled independently from the ratified authority contract
 * (OPERATOR-QUALIFICATION-CONSTRUCTION 1.1-1.2 / IF-E1-21 EXECUTION 1); it
 * deliberately does not import any production privilege constant. Only column
 * NAMES come from the real drizzle schema descriptors.
 */

export type Role = 'runtime' | 'operator';
export type RelationRow = ProtectedSessionSnapshot['relations'][number];
export type ColumnRow = ProtectedSessionSnapshot['columns'][number];
export type RelationFlag = keyof RelationRow['privileges'];
export type ColumnFlag = keyof ColumnRow['privileges'];

const SCHEMA_TABLES = [
  inferencePaidLane,
  usageBudgetScopeRevision,
  usageBudgetScopeCurrent,
  inferenceGrantBinding,
  inferenceOperation,
  inferenceAttempt,
  inferenceOperationWindow,
  inferenceUsageAllocation,
  inferenceGenerationClaim,
  storytellerFunding,
  storytellerRun,
  storytellerOperation,
  storytellerAttempt,
  storytellerUsageAllocation,
  storytellerCurrentPlatformPolicy,
  storytellerCurrentOwnerGrant,
  generation,
];

/** Actual database column names of a real drizzle table, in declaration order. */
export function realColumnNames(table: Parameters<typeof getTableColumns>[0]): string[] {
  return Object.values(getTableColumns(table)).map((column) => column.name);
}

export const FINANCE_TABLE_NAMES: readonly string[] = [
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
];

export const RUNTIME_INSERT_TABLES: ReadonlySet<string> = new Set([
  'inference_operation',
  'inference_attempt',
  'inference_operation_window',
  'inference_usage_allocation',
  'inference_generation_claim',
]);

export const OPERATOR_INSERT_TABLES: ReadonlySet<string> = new Set([
  'usage_budget_scope_revision',
  'usage_budget_scope_current',
  'inference_grant_binding',
]);

const OPERATION_MUTABLE = [
  'state',
  'revision',
  'updated_at',
  'admitted_attempts',
  'dispatched_rounds',
  'close_receipt',
  'close_hash',
  'closed_at',
  'unallocated_requests',
  'pending_requests',
  'actual_requests',
  'unallocated_input_tokens',
  'pending_input_tokens',
  'actual_input_tokens',
  'unallocated_generated_tokens',
  'pending_generated_tokens',
  'actual_generated_tokens',
  'unallocated_background_jobs',
  'pending_background_jobs',
  'actual_background_jobs',
  'unallocated_microusd',
  'pending_microusd',
  'actual_microusd',
];

const ATTEMPT_MUTABLE = [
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
  'actual_requests',
  'actual_input_tokens',
  'actual_generated_tokens',
  'actual_background_jobs',
  'actual_microusd',
];

export const SHARED_MUTABLE: Readonly<Record<string, readonly string[]>> = {
  storyteller_funding: ['reserved_microusd', 'settled_microusd', 'stopped'],
  storyteller_run: ['reserved_microusd', 'settled_microusd', 'admitted_attempts'],
  inference_paid_lane: ['stopped', 'revision', 'updated_at'],
  inference_operation: OPERATION_MUTABLE,
  inference_attempt: ATTEMPT_MUTABLE,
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

export const OPERATOR_ONLY_MUTABLE: Readonly<Record<string, readonly string[]>> = {
  usage_budget_scope_current: ['revision'],
};

/** Representative identity relation columns; the identity package is not a direct dependency. */
export const USER_COLUMNS: readonly string[] = ['id', 'name', 'email', 'email_verified'];

export function mutableColumns(table: string, role: Role): readonly string[] {
  return [
    ...(SHARED_MUTABLE[table] ?? []),
    ...(role === 'operator' ? OPERATOR_ONLY_MUTABLE[table] ?? [] : []),
  ];
}

export function tableInserts(table: string, role: Role): boolean {
  return (role === 'runtime' ? RUNTIME_INSERT_TABLES : OPERATOR_INSERT_TABLES).has(table);
}

/** Every protected relation with its real column list. */
export function realTableColumns(): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  for (const table of SCHEMA_TABLES) {
    map.set(getTableName(table), realColumnNames(table));
  }
  map.set('story', realColumnNames(story));
  map.set('user', USER_COLUMNS);
  return map;
}

const ALL_FALSE_RELATION: RelationRow['privileges'] = {
  SELECT: false,
  INSERT: false,
  UPDATE: false,
  DELETE: false,
  TRUNCATE: false,
  REFERENCES: false,
  TRIGGER: false,
  MAINTAIN: false,
};

function columnRow(
  schemaName: string,
  relname: string,
  attname: string,
  attnum: number,
  privileges: Partial<ColumnRow['privileges']>,
): ColumnRow {
  return {
    schemaName,
    relname,
    attname,
    attnum,
    privileges: {
      SELECT: false,
      INSERT: false,
      UPDATE: false,
      REFERENCES: false,
      ...privileges,
    },
  };
}

/** Unrelated relations that must stay fully denied: public, nonpublic same-name, zero-column. */
export const UNRELATED = {
  publicTable: { schemaName: 'public', relname: 'scratch_table', columns: ['id', 'payload'] },
  sameNameElsewhere: {
    schemaName: 'app_private',
    relname: 'inference_operation',
    columns: ['id', 'state'],
  },
  zeroColumn: { schemaName: 'public', relname: 'empty_table', columns: [] as string[] },
} as const;

export function baseSessionSnapshot(
  role: Role,
  target: ProtectedTargetIdentity,
): ProtectedSessionSnapshot {
  const roleName = role === 'runtime' ? target.runtimeRole : target.operatorRole;
  const relations: RelationRow[] = [];
  const columns: ColumnRow[] = [];

  for (const [name, names] of realTableColumns()) {
    const finance = FINANCE_TABLE_NAMES.includes(name);
    const insert = finance && tableInserts(name, role);
    const mutable = mutableColumns(name, role);
    relations.push({
      schemaName: 'public',
      relname: name,
      relkind: 'r',
      columnCount: names.length,
      privileges: { ...ALL_FALSE_RELATION, SELECT: finance, INSERT: insert },
    });
    names.forEach((attname, index) => {
      if (finance) {
        columns.push(
          columnRow('public', name, attname, index + 1, {
            SELECT: true,
            INSERT: insert,
            UPDATE: mutable.includes(attname),
          }),
        );
      } else {
        const selectable = name === 'story' ? ['id', 'owner_id'] : ['id'];
        columns.push(
          columnRow('public', name, attname, index + 1, {
            SELECT: selectable.includes(attname),
          }),
        );
      }
    });
  }

  for (const unrelated of Object.values(UNRELATED)) {
    relations.push({
      schemaName: unrelated.schemaName,
      relname: unrelated.relname,
      relkind: 'r',
      columnCount: unrelated.columns.length,
      privileges: { ...ALL_FALSE_RELATION },
    });
    unrelated.columns.forEach((attname, index) => {
      columns.push(columnRow(unrelated.schemaName, unrelated.relname, attname, index + 1, {}));
    });
  }

  return {
    currentDatabase: target.databaseName,
    databaseOid: target.databaseOid,
    sessionUser: roleName,
    currentUser: roleName,
    inRecovery: false,
    tempSchema: null,
    roleCanLogin: true,
    roleSuper: false,
    roleCreateRole: false,
    roleCreateDb: false,
    roleReplication: false,
    roleBypassRls: false,
    crossProtectedMembership: false,
    ownsDatabase: false,
    ownsPublicSchema: false,
    ownsUserRelation: false,
    canCreateDb: false,
    canTempDb: false,
    canCreatePublic: false,
    unexpectedSchemaPrivilege: false,
    canConnect: true,
    canUsagePublic: true,
    relations,
    columns,
    sequences: [
      { schemaName: 'public', relname: 'scratch_table_id_seq', usage: false, select: false, update: false },
    ],
    publicFinanceGrants: [],
    grantOptionOnFinance: false,
    unauthorizedSecurityDefinerCount: 0,
    relationOverflow: false,
    columnOverflow: false,
    queryFailed: false,
  };
}

export function withRelationFlag(
  snapshot: ProtectedSessionSnapshot,
  schemaName: string,
  relname: string,
  flag: RelationFlag,
  value: boolean,
): ProtectedSessionSnapshot {
  return {
    ...snapshot,
    relations: snapshot.relations.map((row) =>
      row.schemaName === schemaName && row.relname === relname
        ? { ...row, privileges: { ...row.privileges, [flag]: value } }
        : row,
    ),
  };
}

export function withColumnFlag(
  snapshot: ProtectedSessionSnapshot,
  schemaName: string,
  relname: string,
  attname: string,
  flag: ColumnFlag,
  value: boolean,
): ProtectedSessionSnapshot {
  return {
    ...snapshot,
    columns: snapshot.columns.map((row) =>
      row.schemaName === schemaName && row.relname === relname && row.attname === attname
        ? { ...row, privileges: { ...row.privileges, [flag]: value } }
        : row,
    ),
  };
}

export function withoutColumn(
  snapshot: ProtectedSessionSnapshot,
  schemaName: string,
  relname: string,
  attname: string,
): ProtectedSessionSnapshot {
  return {
    ...snapshot,
    columns: snapshot.columns.filter(
      (row) => !(row.schemaName === schemaName && row.relname === relname && row.attname === attname),
    ),
  };
}

export function withRelationPatch(
  snapshot: ProtectedSessionSnapshot,
  schemaName: string,
  relname: string,
  patch: Partial<RelationRow>,
): ProtectedSessionSnapshot {
  return {
    ...snapshot,
    relations: snapshot.relations.map((row) =>
      row.schemaName === schemaName && row.relname === relname ? { ...row, ...patch } : row,
    ),
  };
}
