import { randomUUID } from 'node:crypto';
import type { Db, Executor } from '@offscreen/db';
import { prepareText, putTexts } from '@offscreen/text-versioning/store';
import { ScopeErased, ScopeMismatch } from '../model-call.errors.js';
import type { ModelCallInput, Row } from '../model-call.types.js';
import { attemptOf, keyOf } from './call.rules.js';
import type { ModelCallRepository } from './model-call.repository.js';

/** Finds the record a run of a call works on, and makes it before anything is sent. */
export class CallRecordService {
  constructor(
    private readonly db: Db,
    private readonly rows: ModelCallRepository,
    private readonly clock: () => Date,
  ) {}

  /**
   * The row to run: recorded first, or reset for another try of a call proven unsent (MEX-10).
   * None when the call was never recorded and its cutoff has passed, or its input cannot be stored.
   */
  async findOrRecord(
    input: ModelCallInput,
  ): Promise<Row | 'deadline' | 'erased'> {
    // Before any lock, write, read of text or send (MEX-3).
    await this.requireScope(this.db, input);
    const row = await this.rows.find(input);
    if (row === undefined) {
      return this.clock() >= input.deadline ? 'deadline' : this.record(input);
    }
    if (row.scopeId !== input.scope.id) {
      // Another run bound the operation to its scope after the first check (MEX-3).
      throw new ScopeMismatch(input.operationId);
    }
    return row.state === 'released' ? this.resetForRetry(input, row) : row;
  }

  /** Fixes the deadline and durably records the exact input; a call whose input is not stored is not sent (MEX-2). */
  private async record(
    input: ModelCallInput,
  ): Promise<Row | 'deadline' | 'erased'> {
    try {
      await this.insert(input);
    } catch (error) {
      if (error instanceof ScopeErased) {
        return 'erased';
      }
      throw error;
    }
    return this.readRecorded(input);
  }

  private async insert(input: ModelCallInput): Promise<void> {
    const prepared = await prepareText(input.inputText);
    await this.db.transaction(async (tx) => {
      await input.scope.lock(tx);
      await this.rows.lockOperation(tx, input.operationId);
      await this.requireScope(tx, input);
      const { erased, ids } = await putTexts(tx, input.scope.id, [prepared]);
      const [inputTextId] = ids;
      if (erased || inputTextId === undefined) {
        throw new ScopeErased(input.scope.id);
      }
      const id = randomUUID();
      await this.rows.insert(tx, {
        id,
        operationId: input.operationId,
        ordinal: input.ordinal,
        scopeId: input.scope.id,
        deadline: input.deadline.toISOString(),
        inputTextId,
        reservationKey: keyOf(id, 1),
        state: 'recorded',
      });
    });
  }

  private async resetForRetry(
    input: ModelCallInput,
    row: Row,
  ): Promise<Row | 'deadline'> {
    const reset = await this.rows.resetReleased(
      row.id,
      keyOf(row.id, attemptOf(row.reservationKey) + 1),
    );
    return reset ?? this.readRecorded(input);
  }

  /** The stored row; one erased with its story since then ends the call as its cutoff does. */
  private async readRecorded(input: ModelCallInput): Promise<Row | 'deadline'> {
    return (await this.rows.find(input)) ?? 'deadline';
  }

  /** The first call of an operation fixes its scope; any other scope is an error (MEX-3). */
  private async requireScope(
    executor: Executor,
    { operationId, scope }: ModelCallInput,
  ): Promise<void> {
    const bound = await this.rows.findBoundScope(executor, operationId);
    if (bound !== undefined && bound !== scope.id) {
      throw new ScopeMismatch(operationId);
    }
  }
}
