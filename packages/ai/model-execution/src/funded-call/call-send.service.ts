import type { PreparedWire, StepOutcome } from '@offscreen/models/execution';
import type { Call, ModelCallResult } from '../model-call.types.js';
import type { CallSettlementService } from '../settling/call-settlement.service.js';
import type { Settled } from '../settling/settlement.rules.js';
import { chargeFor } from '../settling/charge.rules.js';
import type { CallTelemetryClient } from '../telemetry/call-telemetry.client.js';
import { digestOfBytes } from './call.rules.js';
import type { CallReplayService } from './call-replay.service.js';
import type { EffectRecordService } from './effect-record.service.js';
import { EarlyEffectsState } from './early-effects.state.js';

/** An authorized call and what allows its one send. */
export interface AuthorizedCall extends Call {
  readonly usageAttemptId: string;
  readonly wire: PreparedWire;
}

/** Sends once under one permit that matches the exact wire, then settles (MEX-8). */
export class CallSendService {
  constructor(
    private readonly effects: EffectRecordService,
    private readonly settlements: CallSettlementService,
    private readonly replay: CallReplayService,
    private readonly telemetry: CallTelemetryClient,
  ) {}

  /** `unsent` when Models proved nothing was sent. */
  async send(call: AuthorizedCall): Promise<ModelCallResult | 'unsent'> {
    const outcome = await this.invoke(call);
    if (!outcome.possiblySent) {
      this.telemetry.recordUnsent(call.span, outcome);
      return 'unsent';
    }
    this.telemetry.recordSent(call.span, outcome);
    return this.settleSent(call, outcome);
  }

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
          this.telemetry.recordDispatch(call.span);
        }
        return allowed;
      },
      // Each new id is recorded at once, without delaying the stream (MEX-12).
      onEffectId: (effectId: string): void => {
        if (early.note(effectId)) {
          early.track(this.effects.record(call.usageAttemptId, effectId));
        }
      },
    });
    await early.settled();
    return outcome;
  }

  private async settleSent(
    call: AuthorizedCall,
    outcome: StepOutcome,
  ): Promise<ModelCallResult> {
    const { input, wire } = call;
    this.warnOfSeveralIds(outcome);
    const charge = chargeFor(input.prices, input.quote(wire), outcome);
    const settled = await this.settlements.settle(call, call.usageAttemptId, {
      outcome,
      charge,
      cancelled: input.request.abortSignal.aborted,
    });
    const result = await this.toResult(input, settled);
    this.telemetry.recordSettlement(call.span, charge.costUsd, result);
    return result;
  }

  /** A result another run closed first is read back; one Usage refuses is held. */
  private async toResult(
    input: AuthorizedCall['input'],
    settled: Settled,
  ): Promise<ModelCallResult> {
    if (settled === 'changed') {
      return this.replay.recover(input);
    }
    if (settled === 'usage-refused') {
      this.telemetry.noteUnresolved(settled);
      return { kind: 'held' };
    }
    return settled;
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
