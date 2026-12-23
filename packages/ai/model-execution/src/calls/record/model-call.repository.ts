import { and, eq, sql } from 'drizzle-orm';
import type { Db, Executor, Tx } from '@offscreen/db';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import { modelCall } from '../../db/index.js';
import type { ModelCallInput, Row } from './model-call.types.js';

/** The calls of this package, one row each, and the texts of a call in its scope. */
export class ModelCallRepository {
  constructor(
    private readonly db: Db,
    private readonly texts: TextStoreService,
  ) {}

  async find(input: Pick<ModelCallInput, 'operationId' | 'ordinal'>) {
    const [row] = await this.db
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

  findOfOperation(
    operationId: string,
    executor: Executor = this.db,
  ): Promise<Row[]> {
    return executor
      .select()
      .from(modelCall)
      .where(eq(modelCall.operationId, operationId));
  }

  async findBoundScope(executor: Executor, operationId: string) {
    const [bound] = await executor
      .select({ scopeId: modelCall.scopeId })
      .from(modelCall)
      .where(eq(modelCall.operationId, operationId))
      .limit(1);
    return bound?.scopeId;
  }

  /** Serializes first calls of one operation, so two scopes cannot both bind it (MEX-3). */
  async lockOperation(tx: Tx, operationId: string): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${operationId}, 1))`,
    );
  }

  async insert(tx: Tx, call: typeof modelCall.$inferInsert): Promise<void> {
    await tx.insert(modelCall).values(call).onConflictDoNothing();
  }

  /** A released call recorded again under a new reservation key; none when another run moved it. */
  async resetReleased(callId: string, reservationKey: string) {
    const [reset] = await this.db
      .update(modelCall)
      .set({ state: 'recorded', reservationKey, usageAttemptId: null })
      .where(and(eq(modelCall.id, callId), eq(modelCall.state, 'released')))
      .returning();
    return reset;
  }

  /** Moves the row out of `from`; false when another run already moved it. */
  async moveState(
    tx: Tx,
    row: Row,
    from: Row['state'],
    set: Partial<Row>,
  ): Promise<boolean> {
    const updated = await tx
      .update(modelCall)
      .set(set)
      .where(and(eq(modelCall.id, row.id), eq(modelCall.state, from)))
      .returning({ id: modelCall.id });
    return updated.length === 1;
  }

  /** Closes a call still open, as Usage records its attempt. */
  async closeOpen(
    tx: Tx,
    callId: string,
    state: 'settled' | 'released',
  ): Promise<void> {
    await tx
      .update(modelCall)
      .set({ state })
      .where(and(eq(modelCall.id, callId), eq(modelCall.state, 'authorized')));
  }

  /** Encodes a text of a call with no database work, before the scope is locked. */
  prepareText(text: string): Promise<PreparedText> {
    return this.texts.prepareText(text);
  }

  /** Stores one text of a call in its scope; `erased` when the scope takes no more. */
  async storeText(tx: Tx, scopeId: string, text: PreparedText) {
    const { erased, ids } = await this.texts.putTexts(tx, scopeId, [text]);
    return { erased, id: ids[0] };
  }

  isErased(tx: Tx, scopeId: string): Promise<boolean> {
    return this.texts.isScopeErased(tx, scopeId);
  }

  /** A stored text of the call's scope; none when it is missing or erased. */
  async readText(scopeId: string, textId: string): Promise<string | undefined> {
    const [found] = await this.texts.readTexts(this.db, scopeId, [textId]);
    return found?.state === 'present' ? found.text : undefined;
  }
}
