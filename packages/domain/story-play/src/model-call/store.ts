import { and, eq } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { lockStoryRoot } from '@offscreen/stories';
import type { FinanceResult } from '@offscreen/usage/composition';
import { assertStoryLive, putText, prepareText } from '../text.js';
import { storyModelCall } from '../db/tables/records.js';
import {
  keyOf,
  ModelCallUnacknowledged,
  type ModelCallDeps,
  type ModelCallInput,
  type Row,
} from './types.js';

/** The committed value of a finance transaction, or the throw that asks for a rerun. */
export function committed<T>(result: FinanceResult<T>, what: string): T {
  if (result.status === 'committed') {
    return result.value;
  }
  throw new ModelCallUnacknowledged(what);
}

export async function loadRow(
  db: Db,
  input: Pick<ModelCallInput, 'attemptId' | 'ordinal'>,
) {
  const [row] = await db
    .select()
    .from(storyModelCall)
    .where(
      and(
        eq(storyModelCall.attemptId, input.attemptId),
        eq(storyModelCall.ordinal, input.ordinal),
      ),
    );
  return row;
}

/** Fixes the deadline and durably records the exact input; a call whose input is not stored is not sent (SP-59). */
export async function record(deps: ModelCallDeps, input: ModelCallInput) {
  const prepared = await prepareText(input.inputText);
  await deps.db.transaction(async (tx) => {
    await lockStoryRoot(tx, input.storyId);
    await assertStoryLive(tx, input.storyId);
    const inputTextId = await putText(tx, input.storyId, prepared);
    await tx
      .insert(storyModelCall)
      .values({
        id: crypto.randomUUID(),
        storyId: input.storyId,
        attemptId: input.attemptId,
        ordinal: input.ordinal,
        deadline: input.deadline.toISOString(),
        inputTextId,
        reservationKey: keyOf(input, 1),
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
    .update(storyModelCall)
    .set(set)
    .where(and(eq(storyModelCall.id, row.id), eq(storyModelCall.state, from)))
    .returning({ id: storyModelCall.id });
  return updated.length === 1;
}
