import { and, eq, inArray, isNull } from 'drizzle-orm';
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
  async find(attemptId: string, effectKey: string) {
    const [row] = await this.db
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

  /** A row a write's own transaction made stays as it is. */
  async save(tx: Tx, record: CallRecord): Promise<void> {
    await tx.insert(storyToolCall).values(record).onConflictDoNothing();
  }

  async attachResult(
    tx: Tx,
    { attemptId, effectKey }: Pick<CallRecord, 'attemptId' | 'effectKey'>,
    resultTextId: string,
  ): Promise<void> {
    await tx
      .update(storyToolCall)
      .set({ resultTextId })
      .where(
        and(
          eq(storyToolCall.attemptId, attemptId),
          eq(storyToolCall.effectKey, effectKey),
          isNull(storyToolCall.resultTextId),
        ),
      );
  }
}
