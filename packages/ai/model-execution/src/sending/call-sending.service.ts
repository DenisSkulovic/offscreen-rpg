import { prepareText } from '@offscreen/text-versioning/store';
import type { PreparedWire, StepOutcome } from '@offscreen/models/execution';
import type { Tx } from '@offscreen/db';
import type { Outcome } from '@offscreen/usage/composition';
import type { CallBudgetService } from '../call-budget/call-budget.service.js';
import {
  attemptOf,
  digestOfBytes,
  isPastCutoff,
  toAuthorizationRefusal,
} from '../model-call/call.rules.js';
import type { ModelCallRepository } from '../model-call/model-call.repository.js';
import type {
  AuthorizedCall,
  Call,
  ModelCallResult,
} from '../model-call/model-call.types.js';
import { chargeFor } from './charge.rules.js';
import { EarlyEffectsState } from './early-effects.state.js';
import {
  isAcceptable,
  toSettledResult,
  type Settled,
} from './settlement.rules.js';

/** Another run closed the row first: the record says the result, and this run's charge is what it stated. */
interface Changed {
  readonly kind: 'changed';
  readonly costUsd: string;
}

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
  readonly prepared: Awaited<ReturnType<typeof prepareText>> | undefined;
}

/**
 * Reserves, authorizes once, sends once and settles; every stop before the send leaves the call
 * unsent. `changed` says another run closed the row first, so it has to be read back.
 */
export class CallSendingService {
  constructor(
    private readonly budget: CallBudgetService,
    private readonly rows: ModelCallRepository,
    private readonly clock: () => Date,
  ) {}

  /** Whether a call with this deadline may no longer be sent (MEX-9). */
  isPast(deadline: Date): boolean {
    return this.clock() >= deadline;
  }

  async send(call: Call): Promise<ModelCallResult | Changed> {
    if (call.row.state === 'recorded' && this.isPastRow(call)) {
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
    call.trace.recordTry(attemptOf(call.row.reservationKey));
    const stopped = await this.stopBeforeSend(call, usageAttemptId);
    if (stopped !== undefined) {
      return stopped;
    }
    const granted = await this.budget.authorize(call, usageAttemptId);
    return this.followAuthorization({ ...call, usageAttemptId, wire }, granted);
  }

  private isPastRow({ row }: Call): boolean {
    return isPastCutoff(row, this.clock());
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
    if (!cancelled && !this.isPastRow(call)) {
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
  ): Promise<ModelCallResult | Changed> {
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

  /** Models proved nothing was sent, so Usage releases the authorized reservation (USG-21). */
  private async sendOnce(
    call: AuthorizedCall,
  ): Promise<ModelCallResult | Changed> {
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
        const allowed = permit && digestOfBytes(bytes) === wire.sha256;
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

  /** A result another run closed first is read back; one Usage refuses is held. */
  private async settleSent(
    call: AuthorizedCall,
    outcome: StepOutcome,
  ): Promise<ModelCallResult | Changed> {
    const { input, wire } = call;
    this.warnOfSeveralIds(outcome);
    const charge = chargeFor(input.prices, input.quote(wire), outcome);
    const settled = await this.settle(call, {
      outcome,
      charge,
      cancelled: input.request.abortSignal.aborted,
    });
    if (settled === 'changed') {
      return { kind: settled, costUsd: charge.costUsd };
    }
    if (settled === 'usage-refused') {
      call.trace.noteUnresolved(settled);
      return { kind: 'held' };
    }
    call.trace.recordSettlement(charge.costUsd, settled);
    return settled;
  }

  /** B: settles the sent call and accepts its result with the settlement; a refusal of Usage leaves it open (MEX-16). */
  private async settle(call: AuthorizedCall, sent: SentCall): Promise<Settled> {
    const { outcome, charge, cancelled } = sent;
    const { input, row, usageAttemptId } = call;
    const resultText = JSON.stringify(outcome.result);
    const prepared = isAcceptable(outcome, cancelled)
      ? await prepareText(resultText)
      : undefined;
    const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
    const done = await this.budget.commitWhenFree(
      'the settlement',
      async (tx, fin) => {
        await input.scope.lock(tx);
        // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
        const stopped =
          (await this.rows.isErased(tx, input.scope.id)) ||
          !(await input.admit(tx));
        const settled = await this.budget.settle(tx, fin, {
          attemptId: usageAttemptId,
          outcome: charge,
        });
        return settled.status === 'settled'
          ? this.closeRow(tx, call, { evidence, stopped, prepared })
          : ('usage-refused' as const);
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
  private async closeRow(tx: Tx, { input, row }: Call, closing: Closing) {
    const { evidence, stopped, prepared } = closing;
    if (prepared === undefined || stopped) {
      await this.rows.moveState(tx, row, 'authorized', {
        state: 'settled',
        evidence,
      });
      return stopped ? 'stopped' : 'settled';
    }
    const { id: resultTextId } = await this.rows.storeText(
      tx,
      input.scope.id,
      prepared,
    );
    if (resultTextId === undefined) {
      throw new Error('the text store returned no id');
    }
    const moved = await this.rows.moveState(tx, row, 'authorized', {
      state: 'accepted',
      resultTextId,
      resultDigest: prepared.digest,
      evidence,
    });
    return moved ? prepared.digest : 'changed';
  }

  private warnOfSeveralIds({ evidence }: StepOutcome): void {
    const effectIds = evidence?.effectIds ?? [];
    if (effectIds.length > 1) {
      console.warn(
        `model call: the reply named several provider ids: ${effectIds.join(', ')}`,
      );
    }
  }
}
