import { and, eq, isNull, or } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { agentToolCall } from '../db/tables/agent-tool-call.table.js';
import { agentTurn } from '../db/tables/agent-turn.table.js';
import type { RecordedCall, TurnRef } from './tool-call.types.js';

/** A call that was never run. */
export interface NotInvokedRow {
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}

/** The record of one call: its identity, how it stands and the text that holds its result. */
export interface CallRecord extends NotInvokedRow, TurnRef {
  readonly state: 'applied' | 'not_invoked' | 'unknown';
  readonly resultTextId: string | null;
}

/** Turns and tool call records, with the id of a result text. */
export class ToolCallRepository {
  constructor(private readonly db: Db) {}

  /** One tool call's recorded row, read by its effect key `(turn, key)` (AGT-166). */
  async find(
    turnId: string,
    effectKey: string,
    executor: Db | Tx = this.db,
  ): Promise<RecordedCall | undefined> {
    const [row] = await executor
      .select()
      .from(agentToolCall)
      .where(
        and(
          eq(agentToolCall.turnId, turnId),
          eq(agentToolCall.effectKey, effectKey),
        ),
      );
    return row;
  }

  /**
   * A turn's calls in the order they were recorded (AGT-176). All of them: each was proposed
   * in an answer of the model, and a turn has a limit of steps and of output.
   */
  async listByTurn(tx: Tx, { scopeId, turnId }: TurnRef) {
    return await tx
      .select({
        effectKey: agentToolCall.effectKey,
        tool: agentToolCall.tool,
        state: agentToolCall.state,
        recordedAt: agentToolCall.createdAt,
        resultTextId: agentToolCall.resultTextId,
      })
      .from(agentToolCall)
      .where(
        and(
          eq(agentToolCall.turnId, turnId),
          eq(agentToolCall.scopeId, scopeId),
        ),
      )
      .orderBy(agentToolCall.sequence);
  }

  async saveTurn(tx: Tx, { scopeId, turnId }: TurnRef): Promise<void> {
    await tx.insert(agentTurn).values({ id: turnId, scopeId });
  }

  /** A call that is recorded already stays as it is, so the end of a turn can be repeated (AGT-175). */
  async saveNotInvoked(
    { scopeId, turnId }: TurnRef,
    calls: readonly NotInvokedRow[],
  ): Promise<void> {
    await this.db
      .insert(agentToolCall)
      .values(
        calls.map((c) => ({
          scopeId,
          turnId,
          effectKey: c.effectKey,
          tool: c.tool,
          inputDigest: c.inputDigest,
          state: 'not_invoked',
        })),
      )
      .onConflictDoNothing();
  }

  async save(tx: Tx, record: CallRecord): Promise<void> {
    await tx.insert(agentToolCall).values(record);
  }

  /**
   * The result of the copy whose change was committed (AGT-167): for a row that has none, or that a
   * copy which changed nothing made; with none to keep, the other copy's refusal goes.
   */
  async attachResult(
    tx: Tx,
    { turnId, effectKey }: Pick<CallRecord, 'turnId' | 'effectKey'>,
    resultTextId: string | null,
  ): Promise<void> {
    await tx
      .update(agentToolCall)
      .set({ state: 'applied', resultTextId })
      .where(
        and(
          eq(agentToolCall.turnId, turnId),
          eq(agentToolCall.effectKey, effectKey),
          or(
            isNull(agentToolCall.resultTextId),
            eq(agentToolCall.state, 'not_invoked'),
          ),
        ),
      );
  }
}
