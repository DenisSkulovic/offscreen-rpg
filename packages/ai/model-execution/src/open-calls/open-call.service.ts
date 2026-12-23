import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '@offscreen/usage/composition';
import type { ModelCallRepository } from '../funded-call/model-call.repository.js';
import { ScopeMismatch } from '../model-call.errors.js';
import type { ModelCallInput, Row } from '../model-call.types.js';
import type { AttemptSettlementService } from '../settling/attempt-settlement.service.js';
import type { ModelFinanceService } from '../settling/finance.service.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';

/** What closing one open call needs to know of its consumer. */
type OpenCall = Pick<ModelCallInput, 'operationId' | 'execution' | 'scope'>;

export interface OpenCallsInput extends OpenCall {
  /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
}

/** MEX-18: closes the calls a run never saw the end of, from Usage's record. Nothing is sent. */
export class OpenCallService {
  constructor(
    private readonly finance: ModelFinanceService,
    private readonly rows: ModelCallRepository,
    private readonly attempts: AttemptSettlementService,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** Closes each open call of the operation. */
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

  /** Closes one open call in a finance transaction of its own. */
  settleOpenCall(input: OpenCall, call: Row) {
    return this.finance.commit('the recovery', (tx, fin) =>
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
    const found = await this.attempts.closeFromRecord(tx, fin, {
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
