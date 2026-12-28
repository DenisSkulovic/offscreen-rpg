import { and, eq, isNull, or } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { agentToolCall } from '../../../db/tables/agent.table.js';

/** A call that was never run. */
export interface NotInvokedRow {
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}

/** The record of one call: its identity, how it stands and the text that holds its result. */
export interface CallRecord extends NotInvokedRow {
  readonly storyId: string;
  readonly attemptId: string;
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly resultTextId: string | null;
}

/** Tool call records, with the id of a result text. */
export class ToolCallRepository {
  constructor(private readonly db: Db) {}

  /** One tool call's recorded row, read by its effect key `(attempt, key)` (SP-57). */
  async find(
    attemptId: string,
    effectKey: string,
    executor: Db | Tx = this.db,
  ) {
    const [row] = await executor
      .select()
      .from(agentToolCall)
      .where(
        and(
          eq(agentToolCall.turnId, attemptId),
          eq(agentToolCall.effectKey, effectKey),
        ),
      );
    return row;
  }

  /** A call that is recorded already stays as it is, so the end of a turn can be repeated (SP-250). */
  async saveNotInvoked(
    scope: { readonly storyId: string; readonly attemptId: string },
    calls: readonly NotInvokedRow[],
  ): Promise<void> {
    const { storyId, attemptId } = scope;
    await this.db
      .insert(agentToolCall)
      .values(
        calls.map((c) => ({
          scopeId: storyId,
          turnId: attemptId,
          effectKey: c.effectKey,
          tool: c.tool,
          inputDigest: c.inputDigest,
          state: 'not_invoked',
        })),
      )
      .onConflictDoNothing();
  }

  async save(
    tx: Tx,
    { storyId, attemptId, ...record }: CallRecord,
  ): Promise<void> {
    await tx
      .insert(agentToolCall)
      .values({ ...record, scopeId: storyId, turnId: attemptId });
  }

  /**
   * The result of the copy whose change was committed (SP-249): for a row that has none, or that a
   * copy which changed nothing made; with none to keep, the other copy's refusal goes.
   */
  async attachResult(
    tx: Tx,
    { attemptId, effectKey }: Pick<CallRecord, 'attemptId' | 'effectKey'>,
    resultTextId: string | null,
  ): Promise<void> {
    await tx
      .update(agentToolCall)
      .set({ state: 'applied', resultTextId })
      .where(
        and(
          eq(agentToolCall.turnId, attemptId),
          eq(agentToolCall.effectKey, effectKey),
          or(
            isNull(agentToolCall.resultTextId),
            eq(agentToolCall.state, 'not_invoked'),
          ),
        ),
      );
  }
}
