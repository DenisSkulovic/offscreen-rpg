import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storyToolCall } from '../../../db/tables/record.table.js';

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
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          eq(storyToolCall.effectKey, effectKey),
        ),
      );
    return row;
  }

  async listKnownKeys(
    attemptId: string,
    effectKeys: string[],
  ): Promise<Set<string>> {
    const existing = await this.db
      .select({ key: storyToolCall.effectKey })
      .from(storyToolCall)
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          inArray(storyToolCall.effectKey, effectKeys),
        ),
      );
    return new Set(existing.map((r) => r.key));
  }

  async saveNotInvoked(
    scope: { readonly storyId: string; readonly attemptId: string },
    calls: readonly NotInvokedRow[],
  ): Promise<void> {
    const { storyId, attemptId } = scope;
    await this.db.insert(storyToolCall).values(
      calls.map((c) => ({
        storyId,
        attemptId,
        effectKey: c.effectKey,
        tool: c.tool,
        inputDigest: c.inputDigest,
        state: 'not_invoked',
      })),
    );
  }

  /**
   * A call that never ran may be recorded meanwhile, without the story's lock; that row, which holds
   * no result, takes this one's.
   */
  async save(tx: Tx, record: CallRecord): Promise<void> {
    const { state, resultTextId } = record;
    await tx
      .insert(storyToolCall)
      .values(record)
      .onConflictDoUpdate({
        target: [storyToolCall.attemptId, storyToolCall.effectKey],
        set: { state, resultTextId },
        setWhere: isNull(storyToolCall.resultTextId),
      });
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
      .update(storyToolCall)
      .set({ state: 'applied', resultTextId })
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          eq(storyToolCall.effectKey, effectKey),
          or(
            isNull(storyToolCall.resultTextId),
            eq(storyToolCall.state, 'not_invoked'),
          ),
        ),
      );
  }
}
