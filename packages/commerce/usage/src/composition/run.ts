import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import {
  findOperationById,
  sampleNow,
  type OperationRow,
  type Tx,
} from '../db/queries.js';
import { usageOperation } from '../db/tables.js';
import { textId } from '../schemas.js';
import { assertActive, type FinanceLock } from './finance.js';

/*
 * Write-once Durable Run binding on one operation. The admission digest never
 * changes: the binding is a separate, nullable set of columns set once by a
 * conditional update. Reserve, dispatch, observe and release compare the caller's
 * Run against it.
 */

export const runRefSchema = z.strictObject({
  namespace: textId,
  workflowId: textId,
  runId: textId,
});
/** The workflow execution that owns an operation. */
export type RunRef = z.infer<typeof runRefSchema>;

export type BindRunResult =
  | { readonly status: 'bound' }
  | { readonly status: 'sameRun' }
  | {
      readonly status: 'denied';
      readonly reason:
        | 'invalid_input'
        | 'run_conflict'
        | 'operation_missing'
        | 'operation_closed';
    };

const refused = <R extends string>(reason: R) =>
  ({ status: 'denied', reason }) as const;

const storedRun = (row: OperationRow): RunRef | undefined =>
  row.runId === null || row.runNamespace === null || row.runWorkflowId === null
    ? undefined
    : {
        namespace: row.runNamespace,
        workflowId: row.runWorkflowId,
        runId: row.runId,
      };

const sameRun = (a: RunRef, b: RunRef): boolean =>
  a.namespace === b.namespace &&
  a.workflowId === b.workflowId &&
  a.runId === b.runId;

/** Bind the operation to its Run once. Idempotent for the same Run; any other Run is refused. */
export async function bindRun(
  tx: Tx,
  fin: FinanceLock,
  operationId: string,
  run: RunRef,
): Promise<BindRunResult> {
  assertActive(fin, tx);
  const parsed = runRefSchema.safeParse(run);
  if (!parsed.success || !z.uuid().safeParse(operationId).success) {
    return refused('invalid_input');
  }
  const now = await sampleNow(tx);
  const moved = await tx
    .update(usageOperation)
    .set({
      runBindingVersion: 1,
      runNamespace: parsed.data.namespace,
      runWorkflowId: parsed.data.workflowId,
      runId: parsed.data.runId,
      runBoundAt: now,
    })
    .where(
      and(
        eq(usageOperation.id, operationId),
        isNull(usageOperation.runId),
        isNull(usageOperation.closedToNewAt),
      ),
    )
    .returning({ id: usageOperation.id });
  if (moved.length === 1) {
    return { status: 'bound' };
  }

  const row = await findOperationById(tx, operationId);
  if (row === undefined) {
    return refused('operation_missing');
  }
  const current = storedRun(row);
  if (current !== undefined) {
    return sameRun(current, parsed.data)
      ? { status: 'sameRun' }
      : refused('run_conflict');
  }
  return refused('operation_closed');
}

/**
 * The caller's Run against the operation's binding: `undefined` when it matches,
 * else the refusal code. Pure; callers have loaded the row under the finance lock.
 */
export function requireRun(
  operation: OperationRow,
  run: RunRef,
): 'run_unbound' | 'run_mismatch' | undefined {
  const current = storedRun(operation);
  if (current === undefined) {
    return 'run_unbound';
  }
  return sameRun(current, run) ? undefined : 'run_mismatch';
}
