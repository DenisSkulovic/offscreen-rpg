import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '@offscreen/usage/composition';
import type { CallBudgetService } from '../call-budget/call-budget.service.js';
import type { CallTraceState } from '../model-call/call-trace.state.js';
import { ScopeMismatch } from '../model-call/model-call.errors.js';
import type { ModelCallRepository } from '../model-call/model-call.repository.js';
import type {
  ModelCallInput,
  ModelCallResult,
  Row,
} from '../model-call/model-call.types.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';

/** What closing one open call needs to know of its consumer. */
type OpenCall = Pick<ModelCallInput, 'operationId' | 'execution' | 'scope'>;

export interface OpenCallsInput extends OpenCall {
  /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
}

/** A call answered from its record, and the calls a run never saw the end of closed. Nothing is sent. */
export class CallRecoveryService {
  constructor(
    private readonly budget: CallBudgetService,
    private readonly rows: ModelCallRepository,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** A call that may have been sent is never sent again; only a proven release leads to another send. */
  async recover(
    input: ModelCallInput,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    const row = await this.rows.find(input);
    if (row === undefined) {
      return { kind: 'held' };
    }
    if (row.state === 'accepted') {
      return this.readAccepted(input, row, trace);
    }
    // A call that may have been sent and has no result is settled first (MEX-17).
    const state =
      row.state === 'authorized'
        ? (await this.settleOpenCall(input, row)).state
        : row.state;
    if (state === 'settled') {
      return { kind: 'failed', reason: 'model_failure' };
    }
    if (state === 'released') {
      return { kind: 'released' };
    }
    trace.noteUnresolved('unresolved-record');
    return { kind: 'held' };
  }

  /** MEX-18: closes each open call of the operation from Usage's record. */
  async settleOpenCalls(input: OpenCallsInput): Promise<void> {
    const calls = this.requireOpen(
      input,
      await this.rows.findOfOperation(input.operationId),
    );
    for (const call of calls) {
      this.telemetry.traceResolved({
        attributes: input.traceAttributes,
        ordinal: call.ordinal,
        ...(await this.settleOpenCall(input, call)),
      });
    }
  }

  /** Closes each open call inside the consumer's finance transaction, without a span. */
  async settleOpenCallsIn(
    tx: Tx,
    fin: FinanceLock,
    input: OpenCall,
  ): Promise<void> {
    const calls = this.requireOpen(
      input,
      await this.rows.findOfOperation(input.operationId, tx),
    );
    for (const call of calls) {
      await this.closeCall(tx, fin, input, call);
    }
  }

  /** The committed result of the call, only while its text is present and not erased (MEX-17). */
  private async readAccepted(
    input: ModelCallInput,
    row: Row,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    const { resultTextId, resultDigest } = row;
    const resultText =
      resultTextId === null
        ? undefined
        : await this.rows.readText(input.scope.id, resultTextId);
    if (resultDigest === null || resultText === undefined) {
      trace.noteUnresolved('result-unavailable');
      return { kind: 'held' };
    }
    return {
      kind: 'accepted',
      callId: row.id,
      digest: resultDigest,
      resultText,
    };
  }

  /** Closes one open call in a finance transaction of its own. */
  private settleOpenCall(input: OpenCall, call: Row) {
    return this.budget.commit('the recovery', (tx, fin) =>
      this.closeCall(tx, fin, input, call),
    );
  }

  /** The calls still open; all calls of the operation must be of the scope. */
  private requireOpen(input: OpenCall, calls: readonly Row[]): Row[] {
    if (calls.some((call) => call.scopeId !== input.scope.id)) {
      throw new ScopeMismatch(input.operationId);
    }
    return calls.filter((call) => call.state === 'authorized');
  }

  /** Under the scope lock, from the record of the call's exact physical attempt. */
  private async closeCall(
    tx: Tx,
    fin: FinanceLock,
    input: OpenCall,
    call: Row,
  ) {
    await input.scope.lock(tx);
    const found = await this.budget.closeFromRecord(tx, fin, {
      operationId: input.operationId,
      attemptKey: call.reservationKey,
      binding: input.execution,
    });
    if (
      !('state' in found) ||
      (found.state !== 'settled' && found.state !== 'released')
    ) {
      throw new Error(`the open call ${call.id} was not settled`);
    }
    await this.rows.closeOpen(tx, call.id, found.state);
    return { state: found.state, settlement: found.settlement };
  }
}
