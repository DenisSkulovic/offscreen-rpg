import type { Tx } from '@offscreen/db';
import type { StepOutcome } from '@offscreen/models/execution';
import type { Outcome } from '@offscreen/usage/composition';
import {
  prepareText,
  putTexts,
  scopeErased,
} from '@offscreen/text-versioning/store';
import type { ModelCallRepository } from '../funded-call/model-call.repository.js';
import type { Call } from '../model-call.types.js';
import type { AttemptSettlementService } from './attempt-settlement.service.js';
import type { ModelFinanceService } from './finance.service.js';
import {
  isAcceptable,
  toSettledResult,
  type Settled,
} from './settlement.rules.js';

/** What was sent and what its reply costs. */
export interface SentCall {
  readonly outcome: StepOutcome;
  readonly charge: Outcome;
  readonly cancelled: boolean;
}

interface Closing {
  readonly evidence: object;
  readonly stopped: boolean;
  readonly prepared: Awaited<ReturnType<typeof prepareText>> | undefined;
}

/** B: settles the sent call and accepts its result with the settlement. */
export class CallSettlementService {
  constructor(
    private readonly finance: ModelFinanceService,
    private readonly attempts: AttemptSettlementService,
    private readonly rows: ModelCallRepository,
    private readonly clock: () => Date,
  ) {}

  /** A settlement Usage refuses leaves the call open (MEX-16). */
  async settle(
    call: Call,
    usageAttemptId: string,
    sent: SentCall,
  ): Promise<Settled> {
    const { outcome, charge, cancelled } = sent;
    const { input, row } = call;
    const resultText = JSON.stringify(outcome.result);
    const prepared = isAcceptable(outcome, cancelled)
      ? await prepareText(resultText)
      : undefined;
    const evidence = { ...outcome.evidence, cleanup: outcome.cleanup };
    const done = await this.finance.commitWhenFree(
      'the settlement',
      async (tx, fin) => {
        await input.scope.lock(tx);
        // Read under the lock: an erasure and the consumer's cancellation commit under it too (MEX-15).
        const stopped =
          (await scopeErased(tx, input.scope.id)) || !(await input.admit(tx));
        const settled = await this.attempts.settle(tx, fin, {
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
      cutOff: this.clock().getTime() >= Date.parse(row.deadline),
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
    const [resultTextId] = (await putTexts(tx, input.scope.id, [prepared])).ids;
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
}
