import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Executor, Db, Tx } from '@offscreen/db';
import { prepareText, putTexts } from '@offscreen/text-versioning/store';
import type { FinanceResult } from '@offscreen/usage/composition';
import { modelCall } from './db/tables.js';
import {
  keyOf,
  ModelCallUnacknowledged,
  ScopeErased,
  ScopeMismatch,
  type ModelCallDeps,
  type ModelCallInput,
  type Row,
} from './types.js';

/** The committed value of a finance transaction, or the throw that asks for a rerun (MEX-20). */
export function committed<T>(result: FinanceResult<T>, what: string): T {
  if (result.status === 'committed') {
    return result.value;
  }
  throw new ModelCallUnacknowledged(what);
}

export async function loadRow(
  db: Db,
  input: Pick<ModelCallInput, 'operationId' | 'ordinal'>,
) {
  const [row] = await db
    .select()
    .from(modelCall)
    .where(
      and(
        eq(modelCall.operationId, input.operationId),
        eq(modelCall.ordinal, input.ordinal),
      ),
    );
  return row;
}

/** The first call of an operation fixes its scope; any other scope is an error (MEX-3). */
export async function assertScope(
  executor: Executor,
  operationId: string,
  scopeId: string,
): Promise<void> {
  const [bound] = await executor
    .select({ scopeId: modelCall.scopeId })
    .from(modelCall)
    .where(eq(modelCall.operationId, operationId))
    .limit(1);
  if (bound !== undefined && bound.scopeId !== scopeId) {
    throw new ScopeMismatch(operationId);
  }
}

/** Fixes the deadline and durably records the exact input; a call whose input is not stored is not sent (MEX-2). */
export async function record(deps: ModelCallDeps, input: ModelCallInput) {
  const prepared = await prepareText(input.inputText);
  await deps.db.transaction(async (tx) => {
    await input.scope.lock(tx);
    // Serializes first calls of one operation, so two scopes cannot both bind it (MEX-3).
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${input.operationId}, 1))`,
    );
    await assertScope(tx, input.operationId, input.scope.id);
    const { erased, ids } = await putTexts(tx, input.scope.id, [prepared]);
    const [inputTextId] = ids;
    if (erased || inputTextId === undefined) {
      throw new ScopeErased(input.scope.id);
    }
    const id = randomUUID();
    await tx
      .insert(modelCall)
      .values({
        id,
        operationId: input.operationId,
        ordinal: input.ordinal,
        scopeId: input.scope.id,
        deadline: input.deadline.toISOString(),
        inputTextId,
        reservationKey: keyOf(id, 1),
        state: 'recorded',
      })
      .onConflictDoNothing();
  });
  return loadRow(deps.db, input);
}

/** Moves the row out of `from`; false when another run already moved it. */
export async function setState(
  tx: Tx,
  row: Row,
  from: Row['state'],
  set: Partial<Row>,
) {
  const updated = await tx
    .update(modelCall)
    .set(set)
    .where(and(eq(modelCall.id, row.id), eq(modelCall.state, from)))
    .returning({ id: modelCall.id });
  return updated.length === 1;
}
