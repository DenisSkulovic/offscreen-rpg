import type {
  StepObservation,
  StepRequest as TurnStepRequest,
} from '@offscreen/agents/turn';
import type { PreparedWire, StepOutcome } from '@offscreen/models/execution';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import type { CallBudgetService } from './budget/call-budget.service.js';
import {
  readAttemptNumber,
  digestBytes,
  isPastCutoff,
  isSendable,
  isUnsent,
  summarizeCall,
  toAuthorizationRefusal,
  toRecordedInputs,
} from './record/call.rules.js';
import type { CallRecordService } from './record/call-record.service.js';
import { CallTraceState } from './record/call-trace.state.js';
import type {
  AuthorizedCall,
  Call,
  CallSummary,
  ModelCallInput,
  ModelCallResult,
  Row,
  SentCall,
  StepInvoker,
} from './record/model-call.types.js';
import { chargeFor } from './charge.rules.js';
import { EarlyEffectsState } from './early-effects.state.js';
import {
  isAcceptable,
  toSettledResult,
  type Settled,
} from './settlement.rules.js';
import { toCallInput, toCallObservation } from './steps/step.mapper.js';
import type { StepSource } from './steps/step.types.js';
import type { CallLogClient } from './telemetry/call-log.client.js';

/** A call proven unsent is sent again at most this often within one step (MEX-81). */
const MAX_UNSENT_RETRIES = 3;

type Authorization = Awaited<ReturnType<CallBudgetService['authorize']>>;

/** One funded model call: recorded, then sent once or resolved from its record; see `db/model-call.table.ts`. */
export class ModelCallService {
  constructor(
    private readonly record: CallRecordService,
    private readonly budget: CallBudgetService,
    private readonly clock: () => Date,
    private readonly texts: Pick<TextStoreService, 'prepareText'>,
    private readonly log: CallLogClient,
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

  /** What each call of the operation came to, in their order (MEX-224). */
  async listCalls(operationId: string): Promise<CallSummary[]> {
    return (await this.record.readOperation(operationId)).map(summarizeCall);
  }

  /** A call that may have been sent is never sent again; only a proven release leads to another send. */
  async recover(
    input: ModelCallInput,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    const row = await this.record.read(input);
    if (row === undefined) {
      return { kind: 'held' };
    }
    if (row.state === 'accepted') {
      return this.readAccepted(input, row, trace);
    }
    // A call that may have been sent and has no result is settled first (MEX-76).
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
    const found = await this.record.find(input);
    if (found === undefined) {
      return this.clock() >= input.deadline
        ? { kind: 'failed', reason: 'deadline' }
        : this.sendUnsent({ invoker, input, trace }, found);
    }
    return isUnsent(found)
      ? this.sendUnsent({ invoker, input, trace }, found)
      : this.answerFromRecord(input, trace);
  }

  /** The request is prepared first, so that what it is sent with is recorded with the call (MEX-222). */
  private async sendUnsent(
    { invoker, input, trace }: Omit<Call, 'row'>,
    found: Row | undefined,
  ): Promise<ModelCallResult> {
    const wire = await invoker.prepareWire(input.request);
    const inputs = toRecordedInputs(input, wire);
    const recorded = found ?? (await this.record.write(input, inputs));
    if (typeof recorded === 'string') {
      return { kind: 'failed', reason: recorded };
    }
    if (!(await this.record.allows(input, recorded, inputs))) {
      return { kind: 'failed', reason: 'model_failure' };
    }
    const row =
      recorded.state === 'released'
        ? await this.record.reset(input, recorded)
        : recorded;
    if (row === 'deadline') {
      return { kind: 'failed', reason: row };
    }
    return isSendable(row)
      ? this.send({ invoker, input, row, trace }, wire)
      : this.answerFromRecord(input, trace);
  }

  private answerFromRecord(
    input: ModelCallInput,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    trace.recordPath('replayed');
    return this.recover(input, trace);
  }

  /**
   * Reserves, authorizes once, sends once and settles; every stop before the send leaves the call
   * unsent.
   */
  private async send(call: Call, wire: PreparedWire): Promise<ModelCallResult> {
    if (call.row.state === 'recorded' && isPastCutoff(call.row, this.clock())) {
      return { kind: 'failed', reason: 'deadline' };
    }
    call.trace.recordPath('not_sent');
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

  /** What the authorization allows: the one send, or the stop it says (MEX-6, MEX-106). */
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
      this.reportRefusedAccount(outcome);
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
      ...(input.preview && { preview: input.preview }),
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
    this.warnOfSeveralIds(call, outcome);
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

  /** MEX-16, MEX-70: settles the sent call and keeps its result when it may be kept. */
  private async settle(call: AuthorizedCall, sent: SentCall): Promise<Settled> {
    const { outcome, charge, cancelled } = sent;
    const { row } = call;
    const resultText = JSON.stringify(outcome.result);
    const prepared = isAcceptable(outcome, cancelled)
      ? await this.texts.prepareText(resultText)
      : undefined;
    const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
    const done = await this.budget.settleSent(
      call,
      { charge, evidence, prepared },
      this.clock,
    );
    return toSettledResult(done, {
      outcome,
      cancelled,
      cutOff: isPastCutoff(row, this.clock()),
      resultText,
    });
  }

  /** The committed result of the call, only while its text is present and not erased (MEX-74). */
  private async readAccepted(
    input: ModelCallInput,
    row: Row,
    trace: CallTraceState,
  ): Promise<ModelCallResult> {
    const resultText = await this.record.readResult(input, row);
    if (resultText === undefined) {
      trace.noteUnresolved('result-unavailable');
      return { kind: 'held' };
    }
    return { kind: 'accepted', resultText };
  }

  /** Once for each refused send, and before its settlement, which may fail (MEX-216). */
  private reportRefusedAccount({ result }: StepOutcome): void {
    if (result.kind === 'refused' && result.code === 'account_refused') {
      this.log.accountRefused(result.reason);
    }
  }

  private warnOfSeveralIds(call: AuthorizedCall, sent: StepOutcome): void {
    const effectIds = sent.evidence?.effectIds ?? [];
    if (effectIds.length > 1) {
      this.log.severalProviderIds(call.input, call.usageAttemptId, effectIds);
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
