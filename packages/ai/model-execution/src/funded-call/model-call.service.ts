import { randomUUID } from 'node:crypto';
import type { Db, Executor } from '@offscreen/db';
import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import { prepareText } from '@offscreen/text-versioning/store';
import { attemptOf, isSendable, keyOf } from '../model-call/call.rules.js';
import { CallTraceState } from '../model-call/call-trace.state.js';
import { ScopeErased, ScopeMismatch } from '../model-call/model-call.errors.js';
import type { ModelCallRepository } from '../model-call/model-call.repository.js';
import type {
  ModelCallInput,
  ModelCallResult,
  Row,
  StepInvoker,
} from '../model-call/model-call.types.js';
import type { CallRecoveryService } from '../recovery/call-recovery.service.js';
import type { CallSendingService } from '../sending/call-sending.service.js';
import { toCallInput, toObservation } from './step.mapper.js';
import type { StepSource } from './step.types.js';

/** A call proven unsent is sent again at most this often within one step (MEX-21). */
const MAX_UNSENT_RETRIES = 3;

/** One funded model call: recorded, then sent once or resolved from its record; see `db/model-call.table.ts`. */
export class ModelCallService {
  constructor(
    private readonly db: Db,
    private readonly rows: ModelCallRepository,
    private readonly sending: CallSendingService,
    private readonly recovery: CallRecoveryService,
  ) {}

  /** MEX-1: the operation and ordinal identify the call, and running it again is its replay. */
  runModelCall(
    invoker: StepInvoker,
    input: ModelCallInput,
  ): Promise<ModelCallResult> {
    const trace = new CallTraceState(input);
    return trace.traceCall(() => this.sendOrResolve(invoker, input, trace));
  }

  /**
   * MEX-21: the turn's step port. Each step is a funded call whose outcome is read back from the
   * database. A failed call becomes a failed observation, a held one an unknown observation, and
   * a call proven unsent is retried a bounded number of times. A throw is the consumer's to handle.
   */
  generateStep(invoker: StepInvoker, source: StepSource) {
    return (request: TurnStepRequest): Promise<StepObservation> =>
      this.observe(invoker, source, request);
  }

  private async sendOrResolve(
    invoker: StepInvoker,
    input: ModelCallInput,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    const row = await this.findOrRecord(input);
    if (row === 'erased') {
      // The input could not be stored, so the call is not sent (MEX-2).
      return { kind: 'failed', reason: 'cancelled' };
    }
    if (row === 'deadline') {
      return { kind: 'failed', reason: 'deadline' };
    }
    if (!isSendable(row)) {
      trace.recordPath('replayed');
      return this.recovery.recover(input, trace);
    }
    const sent = await this.sending.send({ invoker, input, row, trace });
    if (sent.kind !== 'changed') {
      return sent;
    }
    // Another run closed the row first: the span says what that record holds.
    const result = await this.recovery.recover(input, trace);
    trace.recordSettlement(sent.costUsd, result);
    return result;
  }

  /**
   * The row to run: recorded first, or reset for another try of a call proven unsent (MEX-10).
   * None when the call was never recorded and its cutoff has passed, or its input cannot be stored.
   */
  private async findOrRecord(
    input: ModelCallInput,
  ): Promise<Row | 'deadline' | 'erased'> {
    // Before any lock, write, read of text or send (MEX-3).
    await this.requireScope(this.db, input);
    const row = await this.rows.find(input);
    if (row === undefined) {
      return this.sending.isPast(input.deadline)
        ? 'deadline'
        : this.record(input);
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
      const { erased, id: inputTextId } = await this.rows.storeText(
        tx,
        input.scope.id,
        prepared,
      );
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

  private async observe(
    invoker: StepInvoker,
    source: StepSource,
    request: TurnStepRequest,
  ): Promise<StepObservation> {
    const input = toCallInput(source, request);
    for (let sends = 0; sends <= MAX_UNSENT_RETRIES; sends += 1) {
      const result = await this.runModelCall(invoker, input);
      await source.onResult?.(result);
      switch (result.kind) {
        case 'accepted':
          return toObservation(result.resultText);
        case 'failed':
          return { kind: 'failed', code: result.reason };
        case 'held':
          return { kind: 'unknown', code: 'held' };
        case 'released':
          break;
      }
    }
    await source.onResult?.({ kind: 'failed', reason: 'model_failure' });
    return { kind: 'failed', code: 'unsent' };
  }
}
