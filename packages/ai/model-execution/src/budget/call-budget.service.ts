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
  ScopeErased,
  ScopeMismatch,
} from '../record/model-call.errors.js';
import type { ModelCallRepository } from '../record/model-call.repository.js';
import type {
  AuthorizedCall,
  Call,
  Closed,
  Closing,
  ModelCallInput,
  ModelCallResult,
  Row,
} from '../record/model-call.types.js';
import type { CallLogClient } from '../telemetry/call-log.client.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { toReservationOutcome } from './attempt-outcome.rules.js';
import {
  isRepeatableError,
  isRepeatableResult,
  toFailureKind,
} from './settlement-repeat.rules.js';
import { SettlementRepeatState } from './settlement-repeat.state.js';

/** What closing one open call needs to know of its consumer. */
type OpenCall = Pick<ModelCallInput, 'operationId' | 'execution' | 'scope'>;

export interface OpenCallsInput extends OpenCall {
  /** The consumer's identifiers for the spans of resolved calls (MEX-54). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
}

type Body<T> = (tx: Tx, fin: FinanceLock) => Promise<T>;

type Tried<T> =
  | { readonly committed: true; readonly value: T }
  | {
      readonly committed: false;
      readonly failure: string | undefined;
      readonly repeatable: boolean;
      readonly cause: unknown;
    };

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
 * A call's money in Usage: its finance transactions and every step of its attempt, and the closing of
 * an open call from Usage's record. Nothing is sent from here.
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
    private readonly texts: Pick<TextStoreService, 'isScopeErased' | 'putText'>,
    private readonly log: CallLogClient,
  ) {}

  /** T1: reserve at the quoted amount, or only verify the stored reservation of a replay (MEX-5, MEX-97). */
  async reserve(call: Call, wire: PreparedWire): Promise<Reservation> {
    const result = await this.reserveAttempt(call, wire);
    if (result.kind === 'conflict') {
      return { kind: 'held' };
    }
    if (result.kind !== 'refused') {
      return { kind: 'reserved', usageAttemptId: result.attemptId };
    }
    call.trace.noteRefusal(result.code);
    if (result.code === 'route_mismatch') {
      return this.failMisconfiguredRoute(call);
    }
    return result.code === 'reservation_mismatch'
      ? { kind: 'held' }
      : toFinalRefusal(result.code);
  }

  /**
   * Releases a call proven unsent, exactly once; counts as done only when Usage says so (MEX-106, MEX-107).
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
      if (released.kind !== 'released') {
        return false;
      }
      await this.rows.moveState(tx, call.row, from, { state: 'released' });
      return true;
    });
  }

  /**
   * T2: the one authorization of the one send. After the finance lock it takes the scope lock and asks
   * the consumer's `admit`; a refusal of either kind releases in the same transaction (MEX-6, MEX-103, MEX-104).
   */
  authorize(call: Call, usageAttemptId: string): Promise<Authorization> {
    const { input, row } = call;
    return this.commit('the authorization', async (tx, fin) => {
      const request = {
        attemptId: usageAttemptId,
        execution: input.execution,
      };
      await input.scope.lock(tx);
      // An erased scope is refused as `admit` refuses (MEX-207).
      const admitted =
        !(await this.texts.isScopeErased(tx, input.scope.id)) &&
        (await input.admit(tx));
      const granted = admitted
        ? await this.usage.attempts.authorizeAttempt(tx, fin, request)
        : undefined;
      if (granted?.kind === 'authorized') {
        await this.rows.moveState(tx, row, 'reserved', { state: 'authorized' });
        return { kind: 'authorized' } as const;
      }
      if (granted !== undefined && granted.kind !== 'refused') {
        return { kind: 'unknown' } as const;
      }
      const released = await this.usage.attempts.releaseAttempt(
        tx,
        fin,
        request,
      );
      if (released.kind !== 'released') {
        return { kind: 'unreleased' } as const;
      }
      await this.rows.moveState(tx, row, 'reserved', { state: 'released' });
      return granted === undefined
        ? ({ kind: 'revoked' } as const)
        : ({ kind: 'refused', reason: granted.code } as const);
    });
  }

  /**
   * B: settles the sent call and accepts its result with the settlement; a refusal of Usage leaves
   * it open (MEX-16, MEX-73).
   */
  settleSent(call: AuthorizedCall, closing: Closing, clock: () => Date) {
    const { input, row, usageAttemptId } = call;
    let warned: readonly string[] = [];
    const body: Body<Closed | { readonly kind: 'usage-refused' }> = async (
      tx,
      fin,
    ) => {
      await input.scope.lock(tx);
      // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-70).
      const erased = await this.texts.isScopeErased(tx, input.scope.id);
      const stopped = erased || !(await input.admit(tx));
      const settled = await this.settle(
        tx,
        fin,
        { attemptId: usageAttemptId, outcome: closing.charge },
        // Said once, after the tries: a try that is rolled back warns of the same (MEX-169).
        (warnings) => {
          warned = warnings;
        },
      );
      return settled.kind === 'settled'
        ? this.closeRow(tx, call, { ...closing, stopped, erased })
        : { kind: 'usage-refused' };
    };
    // The answer is held in memory while the database is briefly gone (MEX-109).
    const repeat = new SettlementRepeatState(
      clock,
      Date.parse(row.deadline),
      input.request.abortSignal,
    );
    return this.commitRepeating(
      'the settlement',
      body,
      repeat,
      (tries, failure, stored) => {
        this.log.settlementRepeated(usageAttemptId, { tries, failure }, stored);
      },
    ).finally(() => {
      if (warned.length > 0) {
        this.log.settlementWarned(usageAttemptId, closing.charge, warned);
      }
    });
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

  /** Closes one open call in a finance transaction of its own. */
  settleOpenCall(input: OpenCall, call: Row) {
    return this.commit('the recovery', (tx, fin) =>
      this.closeCall(tx, fin, input, call),
    );
  }

  /**
   * The early record of the provider's effect id (MEX-12), in a finance transaction of its own; a
   * failure is logged without content and dropped.
   */
  async recordEffect(attemptId: string, effectId: string): Promise<void> {
    const dropped = () => {
      this.log.earlyIdNotRecorded(attemptId);
    };
    await this.transaction((tx, fin) =>
      this.usage.settlement.recordEffect(tx, fin, { attemptId, effectId }),
    ).then((result) => {
      if (result.kind !== 'committed' || result.value.kind !== 'recorded') {
        dropped();
      }
    }, dropped);
  }

  /** Settles an attempt; what Usage warns of is logged and holds nothing (MEX-169). */
  async settle(
    tx: Tx,
    fin: FinanceLock,
    settlement: { readonly attemptId: string; readonly outcome: Outcome },
    warn = (warnings: readonly string[]): void => {
      const { attemptId, outcome } = settlement;
      this.log.settlementWarned(attemptId, outcome, warnings);
    },
  ) {
    const settled = await this.usage.settlement.settleAttempt(
      tx,
      fin,
      settlement,
    );
    if (settled.kind === 'settled' && settled.warnings.length > 0) {
      warn(settled.warnings);
    }
    return settled;
  }

  /**
   * The committed value, tried again while `repeat` allows and a try can succeed (MEX-109, MEX-210),
   * with no transaction open in between (MEX-213). The body reads before it writes (MEX-110).
   */
  async commitRepeating<T>(
    what: string,
    body: Body<T>,
    repeat: Pick<SettlementRepeatState, 'waitForNextTry'>,
    ended: (
      tries: number,
      failure: string | undefined,
      stored: boolean,
    ) => void = () => undefined,
  ): Promise<T> {
    let failure: string | undefined;
    for (let tries = 1; ; tries += 1) {
      const tried = await this.tryCommit(body);
      if (tried.committed) {
        if (tries > 1) {
          ended(tries, failure, true);
        }
        return tried.value;
      }
      failure = tried.failure;
      if (tried.repeatable && (await repeat.waitForNextTry())) {
        continue;
      }
      // Anything but a database failure is a defect, and goes on as it is.
      if (failure === undefined) {
        throw tried.cause;
      }
      ended(tries, failure, false);
      throw new ModelCallUnacknowledged(what, tried.cause);
    }
  }

  /** One try of `commitRepeating`: its value, or its failure and whether that may pass. */
  private async tryCommit<T>(body: Body<T>): Promise<Tried<T>> {
    let thrown: unknown;
    const watched: Body<T> = async (tx, fin) => {
      try {
        return await body(tx, fin);
      } catch (error) {
        thrown = error;
        throw error;
      }
    };
    let result: FinanceResult<T>;
    try {
      result = await this.transaction(watched);
    } catch (error) {
      return {
        committed: false,
        failure: toFailureKind(undefined, error),
        repeatable: isRepeatableError(error),
        cause: error,
      };
    }
    if (result.kind === 'committed') {
      return { committed: true, value: result.value };
    }
    return {
      committed: false,
      failure: toFailureKind(result, thrown),
      repeatable: isRepeatableResult(result, thrown),
      cause: thrown,
    };
  }

  /**
   * MEX-16, MEX-70: the row's final state, with the result when it is kept. When another run closed
   * the row first, a kept result has to be read back (`changed`).
   */
  private async closeRow(
    tx: Tx,
    { input, row }: Call,
    closing: Closing & {
      readonly stopped: boolean;
      readonly erased: boolean;
    },
  ): Promise<Closed> {
    const { evidence, stopped, erased, prepared } = closing;
    if (prepared !== undefined && !erased) {
      // An earlier try may have committed this very result with its answer lost (MEX-110). Only
      // the run that sent the call accepts it, so an accepted row holds this result.
      const standing = await this.rows.find(input, tx);
      if (standing?.state === 'accepted') {
        return { kind: 'accepted' };
      }
      // Another run closed the call: a text stored now would have no owner.
      if (!stopped && standing?.state !== 'authorized') {
        return { kind: 'changed' };
      }
    }
    if (prepared === undefined || stopped) {
      await this.rows.moveState(tx, row, 'authorized', {
        state: 'settled',
        evidence,
      });
      return { kind: stopped ? 'stopped' : 'settled' };
    }
    const resultTextId = await this.texts.putText(tx, input.scope.id, prepared);
    if (resultTextId === undefined) {
      // Not expected: `stopped` read the scope under the same lock.
      throw new ScopeErased(input.scope.id);
    }
    const moved = await this.rows.moveState(tx, row, 'authorized', {
      state: 'accepted',
      resultTextId,
      evidence,
    });
    return { kind: moved ? 'accepted' : 'changed' };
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

  /** What Usage records of the attempt, once one still authorized is settled at its reservation (MEX-111). */
  private async closeFromRecord(
    tx: Tx,
    fin: FinanceLock,
    reference: AttemptReference,
  ) {
    const read = () =>
      this.usage.attempts.readAttemptClearance(tx, fin, reference);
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
      if (reserved.kind === 'refused' || reserved.kind === 'conflict') {
        return reserved;
      }
      await this.rows.moveState(tx, row, row.state, {
        state: 'reserved',
        usageAttemptId: reserved.attemptId,
      });
      return reserved;
    });
  }

  /** The operation's allocation does not cover this route (MEX-99, MEX-100): a configuration fault, nothing is sent. */
  private failMisconfiguredRoute({ input }: Call): ModelCallResult {
    this.log.routeNotAllocated(input);
    return { kind: 'failed', reason: 'model_failure' };
  }

  private transaction<T>(body: Body<T>): Promise<FinanceResult<T>> {
    return this.usage.finance.financeTransaction(this.db, body);
  }

  private requireCommitted<T>(result: FinanceResult<T>, what: string): T {
    if (result.kind === 'committed') {
      return result.value;
    }
    throw new ModelCallUnacknowledged(what);
  }
}
