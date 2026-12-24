import { randomUUID } from 'node:crypto';
import type { Db, Executor, Tx } from '@offscreen/db';
import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import type { PreparedWire, StepOutcome } from '@offscreen/models/execution';
import type {
  PreparedText,
  TextStoreService,
} from '@offscreen/text-versioning/store';
import type { Outcome } from '@offscreen/usage/composition';
import type { CallBudgetService } from './budget/call-budget.service.js';
import {
  readAttemptNumber,
  digestBytes,
  isPastCutoff,
  isSendable,
  toReservationKey,
  toAuthorizationRefusal,
} from './record/call.rules.js';
import { CallTraceState } from './record/call-trace.state.js';
import { ScopeErased, ScopeMismatch } from './record/model-call.errors.js';
import type { ModelCallRepository } from './record/model-call.repository.js';
import type {
  AuthorizedCall,
  Call,
  ModelCallInput,
  ModelCallResult,
  Row,
  StepInvoker,
} from './record/model-call.types.js';
import { chargeFor } from './charge.rules.js';
import { EarlyEffectsState } from './early-effects.state.js';
import {
  isAcceptable,
  toSettledResult,
  type Closed,
  type Settled,
} from './settlement.rules.js';
import { toCallInput, toCallObservation } from './step.mapper.js';
import type { StepSource } from './step.types.js';

/** A call proven unsent is sent again at most this often within one step (MEX-21). */
const MAX_UNSENT_RETRIES = 3;

type Authorization = Awaited<ReturnType<CallBudgetService['authorize']>>;

/** What was sent and what its reply costs. */
interface SentCall {
  readonly outcome: StepOutcome;
  readonly charge: Outcome;
  readonly cancelled: boolean;
}

interface Closing {
  readonly evidence: object;
  readonly stopped: boolean;
  readonly prepared: PreparedText | undefined;
}

/** One funded model call: recorded, then sent once or resolved from its record; see `db/model-call.table.ts`. */
export class ModelCallService {
  constructor(
    private readonly db: Db,
    private readonly rows: ModelCallRepository,
    private readonly budget: CallBudgetService,
    private readonly clock: () => Date,
    private readonly texts: Pick<
      TextStoreService,
      'prepareText' | 'isScopeErased' | 'putTexts' | 'readTexts'
    >,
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
        ? (await this.budget.settleOpenCall(input, row)).state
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
      return this.recover(input, trace);
    }
    return this.send({ invoker, input, row, trace });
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
    const prepared = await this.texts.prepareText(input.inputText);
    await this.db.transaction(async (tx) => {
      await input.scope.lock(tx);
      await this.rows.lockOperation(tx, input.operationId);
      await this.requireScope(tx, input);
      const {
        erased,
        ids: [inputTextId],
      } = await this.texts.putTexts(tx, input.scope.id, [prepared]);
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
        reservationKey: toReservationKey(id, 1),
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
      toReservationKey(row.id, readAttemptNumber(row.reservationKey) + 1),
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

  /**
   * Reserves, authorizes once, sends once and settles; every stop before the send leaves the call
   * unsent.
   */
  private async send(call: Call): Promise<ModelCallResult> {
    if (call.row.state === 'recorded' && isPastCutoff(call.row, this.clock())) {
      return { kind: 'failed', reason: 'deadline' };
    }
    call.trace.recordPath('not_sent');
    const wire = await this.prepareStableWire(call);
    if (wire === undefined) {
      return { kind: 'failed', reason: 'model_failure' };
    }
    const reserved = await this.budget.reserve(call, wire);
    if (reserved.kind !== 'reserved') {
      return reserved;
    }
    const { usageAttemptId } = reserved;
    call.trace.recordTry(readAttemptNumber(call.row.reservationKey));
    const stopped = await this.stopBeforeSend(call, usageAttemptId);
    if (stopped !== undefined) {
      return stopped;
    }
    const granted = await this.budget.authorize(call, usageAttemptId);
    return this.followAuthorization({ ...call, usageAttemptId, wire }, granted);
  }

  /** A stable wire, or none: the request is serialized twice and must give identical bytes (MEX-4). */
  private async prepareStableWire({
    invoker,
    input,
  }: Call): Promise<PreparedWire | undefined> {
    const wire = await invoker.prepareWire(input.request);
    const again = await invoker.prepareWire(input.request);
    return wire.sha256 === again.sha256 ? wire : undefined;
  }

  /** A call that reached its cutoff or was cancelled before its send is released, never sent (MEX-9). */
  private async stopBeforeSend(
    call: Call,
    usageAttemptId: string,
  ): Promise<ModelCallResult | undefined> {
    const cancelled = call.input.request.abortSignal.aborted;
    if (!cancelled && !isPastCutoff(call.row, this.clock())) {
      return undefined;
    }
    return (await this.budget.release(call, usageAttemptId))
      ? { kind: 'failed', reason: cancelled ? 'cancelled' : 'deadline' }
      : { kind: 'held' };
  }

  /** What the authorization allows: the one send, or the stop it says (MEX-6, MEX-8). */
  private async followAuthorization(
    call: AuthorizedCall,
    granted: Authorization,
  ): Promise<ModelCallResult> {
    switch (granted.kind) {
      case 'revoked':
        return { kind: 'failed', reason: 'cancelled' };
      case 'refused':
        call.trace.noteRefusal(granted.reason);
        return toAuthorizationRefusal(granted.reason);
      case 'unknown':
      case 'unreleased':
        return { kind: 'held' };
      case 'authorized':
        return this.sendOnce(call);
    }
  }

  /** Sends the authorized call and settles it, or releases it when Models proved nothing was sent (USG-21). */
  private async sendOnce(call: AuthorizedCall): Promise<ModelCallResult> {
    const outcome = await this.invoke(call);
    if (outcome.possiblySent) {
      call.trace.recordSent(outcome);
      return this.settleSent(call, outcome);
    }
    call.trace.recordUnsent(outcome);
    return (await this.budget.release(call, call.usageAttemptId, 'authorized'))
      ? { kind: 'released' }
      : { kind: 'held' };
  }

  /** One send under one permit that matches the exact wire (MEX-8). */
  private async invoke(call: AuthorizedCall): Promise<StepOutcome> {
    const { invoker, input, row, wire } = call;
    const early = new EarlyEffectsState();
    let permit = true;
    const outcome = await invoker.invoke(input.request, {
      deadlineAt: Date.parse(row.deadline),
      consume: (bytes) => {
        const allowed = permit && digestBytes(bytes) === wire.sha256;
        permit = false;
        if (allowed) {
          call.trace.recordDispatch();
        }
        return allowed;
      },
      // Each new id is recorded at once, without delaying the stream (MEX-12).
      onEffectId: (effectId: string): void => {
        if (early.note(effectId)) {
          early.track(this.budget.recordEffect(call.usageAttemptId, effectId));
        }
      },
    });
    await early.settled();
    return outcome;
  }

  /** Settles what the reply cost, at once from its evidence (MEX-13). */
  private async settleSent(
    call: AuthorizedCall,
    outcome: StepOutcome,
  ): Promise<ModelCallResult> {
    const { input, wire } = call;
    this.warnOfSeveralIds(outcome);
    const charge = chargeFor(input.prices, input.quote(wire), outcome);
    const settled = await this.settle(call, {
      outcome,
      charge,
      cancelled: input.request.abortSignal.aborted,
    });
    const result = await this.toResult(call, settled);
    call.trace.recordSettlement(charge.costUsd, result);
    return result;
  }

  /** A result another run closed first is read back; one Usage refuses is held. */
  private async toResult(
    { input, trace }: AuthorizedCall,
    settled: Settled,
  ): Promise<ModelCallResult> {
    if (settled === 'changed') {
      return this.recover(input, trace);
    }
    if (settled === 'usage-refused') {
      trace.noteUnresolved(settled);
      return { kind: 'held' };
    }
    return settled;
  }

  /** B: settles the sent call and accepts its result with the settlement; a refusal of Usage leaves it open (MEX-16). */
  private async settle(call: AuthorizedCall, sent: SentCall): Promise<Settled> {
    const { outcome, charge, cancelled } = sent;
    const { input, row, usageAttemptId } = call;
    const resultText = JSON.stringify(outcome.result);
    const prepared = isAcceptable(outcome, cancelled)
      ? await this.texts.prepareText(resultText)
      : undefined;
    const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
    const done = await this.budget.commitWhenFree(
      'the settlement',
      async (tx, fin) => {
        await input.scope.lock(tx);
        // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
        const stopped =
          (await this.texts.isScopeErased(tx, input.scope.id)) ||
          !(await input.admit(tx));
        const settled = await this.budget.settle(tx, fin, {
          attemptId: usageAttemptId,
          outcome: charge,
        });
        return settled.status === 'settled'
          ? this.closeRow(tx, call, { evidence, stopped, prepared })
          : ({ kind: 'usage-refused' } as const);
      },
    );
    return toSettledResult(done, {
      outcome,
      cancelled,
      cutOff: isPastCutoff(row, this.clock()),
      callId: row.id,
      resultText,
    });
  }

  /**
   * MEX-15, MEX-16: the row's final state, with the result when it is kept. When another run closed
   * the row first, a kept result has to be read back (`changed`).
   */
  private async closeRow(
    tx: Tx,
    { input, row }: Call,
    closing: Closing,
  ): Promise<Closed> {
    const { evidence, stopped, prepared } = closing;
    if (prepared === undefined || stopped) {
      await this.rows.moveState(tx, row, 'authorized', {
        state: 'settled',
        evidence,
      });
      return { kind: stopped ? 'stopped' : 'settled' };
    }
    const {
      ids: [resultTextId],
    } = await this.texts.putTexts(tx, input.scope.id, [prepared]);
    if (resultTextId === undefined) {
      throw new Error('the text store returned no id');
    }
    const moved = await this.rows.moveState(tx, row, 'authorized', {
      state: 'accepted',
      resultTextId,
      resultDigest: prepared.digest,
      evidence,
    });
    return moved
      ? { kind: 'accepted', digest: prepared.digest }
      : { kind: 'changed' };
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

  private warnOfSeveralIds({ evidence }: StepOutcome): void {
    const effectIds = evidence?.effectIds ?? [];
    if (effectIds.length > 1) {
      console.warn(
        `model call: the reply named several provider ids: ${effectIds.join(', ')}`,
      );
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
      const observation = toCallObservation(result);
      if (observation !== undefined) {
        return observation;
      }
    }
    await source.onResult?.({ kind: 'failed', reason: 'model_failure' });
    return { kind: 'failed', code: 'unsent' };
  }
}
