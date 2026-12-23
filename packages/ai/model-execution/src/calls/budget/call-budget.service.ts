import type { Db, Tx } from '@offscreen/db';
import type { PreparedWire } from '@offscreen/models/execution';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type {
  FinanceLock,
  FinanceResult,
  Outcome,
  UsageServices,
} from '@offscreen/usage/composition';
import { toFinalRefusal } from '../record/call.rules.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
} from '../record/model-call.errors.js';
import type { ModelCallRepository } from '../record/model-call.repository.js';
import type { CallTraceState } from '../record/call-trace.state.js';
import type {
  Call,
  ModelCallInput,
  ModelCallResult,
  Row,
} from '../record/model-call.types.js';
import type { CallTelemetryClient } from '../../telemetry/call-telemetry.client.js';
import {
  toReservationOutcome,
  toSettlementWarning,
} from '../../money/attempt-outcome.rules.js';

/** The tries of a finance transaction that must not be left to a rerun (MEX-13). */
const BUSY_TRIES = 5;

/** What closing one open call needs to know of its consumer. */
type OpenCall = Pick<ModelCallInput, 'operationId' | 'execution' | 'scope'>;

export interface OpenCallsInput extends OpenCall {
  /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
}

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

type Reservation =
  | { readonly kind: 'reserved'; readonly usageAttemptId: string }
  | ModelCallResult;

type Authorization =
  | { readonly kind: 'authorized' | 'revoked' | 'unknown' | 'unreleased' }
  | { readonly kind: 'refused'; readonly reason: string };

/** The exact physical attempt of a call, as Usage names it. */
interface AttemptReference {
  readonly operationId: string;
  readonly attemptKey: string;
  readonly binding: string;
}

/**
 * A call's money in Usage: its finance transactions and every step of its attempt, and the answer or
 * closing of a call from its records. Nothing is sent from here.
 */
export class CallBudgetService {
  constructor(
    private readonly db: Db,
    private readonly usage: Pick<
      UsageServices,
      'finance' | 'attempts' | 'settlement'
    >,
    private readonly rows: ModelCallRepository,
    private readonly telemetry: CallTelemetryClient,
    private readonly texts: Pick<TextStoreService, 'readTexts'>,
  ) {}

  /** T1: reserve at the quoted amount, or only verify the stored reservation of a replay (MEX-5). */
  async reserve(call: Call, wire: PreparedWire): Promise<Reservation> {
    const result = await this.reserveAttempt(call, wire);
    if (result.status === 'conflict') {
      return { kind: 'held' };
    }
    if (result.status !== 'denied') {
      return { kind: 'reserved', usageAttemptId: result.attemptId };
    }
    call.trace.noteRefusal(result.reason);
    if (result.reason === 'route_mismatch') {
      return this.failMisconfiguredRoute(call);
    }
    return result.reason === 'reservation_mismatch'
      ? { kind: 'held' }
      : toFinalRefusal(result.reason);
  }

  /**
   * Releases a call proven unsent, exactly once; counts as done only when Usage says so (MEX-8).
   * An authorized call is released on Models' proof that nothing was sent (`notSent`, USG-21).
   */
  release(
    call: Call,
    usageAttemptId: string,
    from: 'reserved' | 'authorized' = 'reserved',
  ): Promise<boolean> {
    return this.commit('the release', async (tx, fin) => {
      const released = await this.usage.attempts.releaseAttempt(tx, fin, {
        attemptId: usageAttemptId,
        execution: call.input.execution,
        ...(from === 'authorized' ? { notSent: true as const } : {}),
      });
      if (released.status !== 'released') {
        return false;
      }
      await this.rows.moveState(tx, call.row, from, { state: 'released' });
      return true;
    });
  }

  /**
   * T2: the one authorization of the one send. After the finance lock it takes the scope lock and asks
   * the consumer's `admit`; a refusal of either kind releases in the same transaction (MEX-6).
   */
  authorize(call: Call, usageAttemptId: string): Promise<Authorization> {
    const { input, row } = call;
    return this.commit('the authorization', async (tx, fin) => {
      const request = {
        attemptId: usageAttemptId,
        execution: input.execution,
      };
      await input.scope.lock(tx);
      const admitted = await input.admit(tx);
      const granted = admitted
        ? await this.usage.attempts.authorizeAttempt(tx, fin, request)
        : undefined;
      if (granted?.status === 'authorized') {
        await this.rows.moveState(tx, row, 'reserved', { state: 'authorized' });
        return { kind: 'authorized' } as const;
      }
      if (granted !== undefined && granted.status !== 'denied') {
        return { kind: 'unknown' } as const;
      }
      const released = await this.usage.attempts.releaseAttempt(
        tx,
        fin,
        request,
      );
      if (released.status !== 'released') {
        return { kind: 'unreleased' } as const;
      }
      await this.rows.moveState(tx, row, 'reserved', { state: 'released' });
      return granted === undefined
        ? ({ kind: 'revoked' } as const)
        : ({ kind: 'refused', reason: granted.reason } as const);
    });
  }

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

  /**
   * The early record of the provider's effect id (MEX-12), in a finance transaction of its own; a
   * failure is logged without content and dropped.
   */
  async recordEffect(attemptId: string, effectId: string): Promise<void> {
    const dropped = () => {
      console.error(
        `model call: the early provider id of ${attemptId} was not recorded`,
      );
    };
    await this.transaction((tx, fin) =>
      this.usage.settlement.recordEffect(tx, fin, { attemptId, effectId }),
    ).then((result) => {
      if (result.status !== 'committed' || result.value.status !== 'recorded') {
        dropped();
      }
    }, dropped);
  }

  /** Settles an attempt; what Usage warns of is logged and holds nothing (MEX-13). */
  async settle(
    tx: Tx,
    fin: FinanceLock,
    settlement: { readonly attemptId: string; readonly outcome: Outcome },
  ) {
    const settled = await this.usage.settlement.settleAttempt(
      tx,
      fin,
      settlement,
    );
    if (settled.status === 'settled' && settled.warnings.length > 0) {
      const { attemptId, outcome } = settlement;
      console.warn(toSettlementWarning(attemptId, outcome, settled.warnings));
    }
    return settled;
  }

  /**
   * The committed value, tried again while the transaction is refused as `busy`: its body never ran, and each
   * try waits for Usage's lock itself. An unacknowledged commit is answered as it is.
   */
  async commitWhenFree<T>(what: string, body: Body<T>): Promise<T> {
    let result = await this.transaction(body);
    for (
      let tried = 1;
      tried < BUSY_TRIES &&
      result.status === 'denied' &&
      result.reason === 'busy';
      tried += 1
    ) {
      result = await this.transaction(body);
    }
    return this.requireCommitted(result, what);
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
        : await this.readText(input.scope.id, resultTextId);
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

  /** A stored text of the call's scope; none when it is missing or erased. */
  private async readText(
    scopeId: string,
    textId: string,
  ): Promise<string | undefined> {
    const [found] = await this.texts.readTexts(this.db, scopeId, [textId]);
    return found?.state === 'present' ? found.text : undefined;
  }

  /** Closes one open call in a finance transaction of its own. */
  private settleOpenCall(input: OpenCall, call: Row) {
    return this.commit('the recovery', (tx, fin) =>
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
    const found = await this.closeFromRecord(tx, fin, {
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

  /** What Usage records of the attempt, once one still authorized is settled at its reservation (MEX-18). */
  private async closeFromRecord(
    tx: Tx,
    fin: FinanceLock,
    reference: AttemptReference,
  ) {
    const read = () => this.usage.attempts.attemptClearance(tx, fin, reference);
    let found = await read();
    if ('state' in found && found.state === 'authorized') {
      await this.settle(tx, fin, {
        attemptId: found.attemptId,
        outcome: toReservationOutcome(found.amountMicrousd),
      });
      found = await read();
    }
    return found;
  }

  /** The committed value, or the throw that asks for a rerun (MEX-20). */
  private async commit<T>(what: string, body: Body<T>): Promise<T> {
    return this.requireCommitted(await this.transaction(body), what);
  }

  private reserveAttempt({ input, row }: Call, wire: PreparedWire) {
    const replay = row.usageAttemptId !== null;
    return this.commit('the reservation', async (tx, fin) => {
      await input.scope.lock(tx);
      const reserved = await this.usage.attempts.reserveAttempt(tx, fin, {
        operationId: input.operationId,
        execution: input.execution,
        attemptKey: row.reservationKey,
        ...input.route,
        amountMicrousd: input.quote(wire),
        ...(replay ? { expect: 'existing' as const } : {}),
      });
      if (reserved.status === 'denied' || reserved.status === 'conflict') {
        return reserved;
      }
      await this.rows.moveState(tx, row, row.state, {
        state: 'reserved',
        usageAttemptId: reserved.attemptId,
      });
      return reserved;
    });
  }

  /** The operation's allocation does not cover this route (MEX-5): a configuration fault, nothing is sent. */
  private failMisconfiguredRoute({ input }: Call): ModelCallResult {
    console.error(
      `model call: operation ${input.operationId} call ${String(input.ordinal)} configuration fault: the route ${input.route.source}/${input.route.provider}/${input.route.item} is not an allocation of its operation`,
    );
    return { kind: 'failed', reason: 'model_failure' };
  }

  private transaction<T>(body: Body<T>): Promise<FinanceResult<T>> {
    return this.usage.finance.financeTransaction(this.db, body);
  }

  private requireCommitted<T>(result: FinanceResult<T>, what: string): T {
    if (result.status === 'committed') {
      return result.value;
    }
    throw new ModelCallUnacknowledged(what);
  }
}
