import { randomUUID } from 'node:crypto';
import type { Db, Executor } from '@offscreen/db';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import type { CallLogClient } from '../telemetry/call-log.client.js';
import {
  findInputRefusal,
  isUnsent,
  readAttemptNumber,
  toReservationKey,
} from './call.rules.js';
import {
  ModelCallUnacknowledged,
  ScopeErased,
  ScopeMismatch,
} from './model-call.errors.js';
import type { ModelCallRepository } from './model-call.repository.js';
import type {
  ModelCallInput,
  RecordedInputs,
  Row,
} from './model-call.types.js';

/** The record of a call: written once before the send, and what a later run of it is held to. */
export class CallRecordService {
  constructor(
    private readonly db: Db,
    private readonly rows: ModelCallRepository,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'isScopeErased' | 'putText' | 'readText'
    >,
    private readonly log: CallLogClient,
  ) {}

  /** The call's row, if it has one. */
  async find(input: ModelCallInput): Promise<Row | undefined> {
    // Before any lock, write, read of text or send (MEX-3).
    await this.requireScope(this.db, input);
    const row = await this.read(input);
    if (row !== undefined && row.scopeId !== input.scope.id) {
      // Another run bound the operation to its scope after the first check (MEX-3).
      throw new ScopeMismatch(input.operationId);
    }
    return row;
  }

  /** The row of a call whose scope was checked before. */
  read(input: ModelCallInput): Promise<Row | undefined> {
    return this.rows.find(input);
  }

  /** The rows of an operation's calls, in their order. */
  readOperation(operationId: string): Promise<Row[]> {
    return this.rows.findOfOperation(operationId);
  }

  /**
   * Fixes the deadline and durably records the exact input and what it is sent with; a call whose
   * input is not stored is not sent, and ends with the reason (MEX-2, MEX-60).
   */
  async write(
    input: ModelCallInput,
    inputs: RecordedInputs,
  ): Promise<Row | 'cancelled' | 'deadline'> {
    const prepared = await this.texts.prepareText(input.inputText);
    try {
      await this.acknowledge('the record', () =>
        this.insert(input, prepared, inputs),
      );
    } catch (error) {
      if (error instanceof ScopeErased) {
        return 'cancelled';
      }
      throw error;
    }
    return this.readRecorded(input);
  }

  /**
   * MEX-206: what is still to be sent is what the call recorded, whoever recorded it. Asked before
   * any Usage call; what a row recorded never changes.
   */
  async allows(
    input: ModelCallInput,
    row: Row,
    inputs: RecordedInputs,
  ): Promise<boolean> {
    if (!isUnsent(row)) {
      return true;
    }
    const text = await this.texts.readText(
      this.db,
      input.scope.id,
      row.inputTextId,
    );
    if (
      // Nothing is left to compare; the authorization refuses the erased call (MEX-207).
      text === undefined &&
      (await this.texts.isScopeErased(this.db, input.scope.id))
    ) {
      return true;
    }
    const message = findInputRefusal(
      { text, inputs: row.inputs },
      { text: input.inputText, inputs },
    );
    if (message !== undefined) {
      this.log.inputRefused(input, message);
    }
    return message === undefined;
  }

  /** A released call, recorded again for its next try (MEX-62). */
  async reset(input: ModelCallInput, row: Row): Promise<Row | 'deadline'> {
    const reset = await this.acknowledge('the retry', () =>
      this.rows.resetReleased(
        row.id,
        toReservationKey(row.id, readAttemptNumber(row.reservationKey) + 1),
      ),
    );
    return reset ?? this.readRecorded(input);
  }

  /** The committed result of the call, only while its text is present and not erased (MEX-74). */
  async readResult(
    input: ModelCallInput,
    { resultTextId }: Row,
  ): Promise<string | undefined> {
    return resultTextId === null
      ? undefined
      : await this.texts.readText(this.db, input.scope.id, resultTextId);
  }

  private insert(
    input: ModelCallInput,
    prepared: PreparedText,
    inputs: RecordedInputs,
  ): Promise<void> {
    return this.db.transaction(async (tx) => {
      await input.scope.lock(tx);
      await this.rows.lockOperation(tx, input.operationId);
      await this.requireScope(tx, input);
      const inputTextId = await this.texts.putText(
        tx,
        input.scope.id,
        prepared,
      );
      if (inputTextId === undefined) {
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
        inputs,
        reservationKey: toReservationKey(id, 1),
        state: 'recorded',
      });
    });
  }

  /** A write of the record that fails or is not acknowledged asks for a rerun (MEX-20). */
  private async acknowledge<T>(
    what: string,
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (error instanceof ScopeErased || error instanceof ScopeMismatch) {
        throw error;
      }
      throw new ModelCallUnacknowledged(what, error);
    }
  }

  /** The stored row; one erased with its scope since then ends the call as its cutoff does. */
  private async readRecorded(input: ModelCallInput): Promise<Row | 'deadline'> {
    return (await this.read(input)) ?? 'deadline';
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
