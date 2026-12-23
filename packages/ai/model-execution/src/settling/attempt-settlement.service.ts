import type { Tx } from '@offscreen/db';
import type { ChargeEvidence } from '@offscreen/images';
import type {
  FinanceLock,
  Outcome,
  UsageServices,
} from '@offscreen/usage/composition';
import { usdOf } from '../money/attempt-outcome.rules.js';

/** An attempt and what was reserved for it. */
interface ReservedAttempt {
  readonly attemptId: string;
  readonly amountMicrousd: bigint;
}

/** The exact physical attempt of a call, as Usage names it. */
export interface AttemptReference {
  readonly operationId: string;
  readonly attemptKey: string;
  readonly binding: string;
}

/** Settles attempts: the only place of this package that asks Usage to settle one. */
export class AttemptSettlementService {
  constructor(
    private readonly usage: Pick<UsageServices, 'settlement' | 'clearance'>,
  ) {}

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
      console.warn(
        `usage attempt ${attemptId}: ${settled.warnings.join(', ')} (USD ${outcome.costUsd}, effect ${outcome.effectId ?? 'none'})`,
      );
    }
    return settled;
  }

  /** What a possibly sent call or job costs when nothing states it: what was reserved, as an estimate (MEX-18, MEX-40). */
  settleAtReservation(tx: Tx, fin: FinanceLock, attempt: ReservedAttempt) {
    return this.settle(tx, fin, {
      attemptId: attempt.attemptId,
      outcome: {
        costUsd: usdOf(attempt.amountMicrousd),
        basis: 'estimated',
        effectId: null,
      },
    });
  }

  /** MEX-40: an image job costs exactly what the provider states, zero included, or its reservation, also when Usage refuses that cost. */
  async settleImageJob(
    tx: Tx,
    fin: FinanceLock,
    attempt: ReservedAttempt & { readonly charge: ChargeEvidence | undefined },
  ) {
    const { attemptId, charge } = attempt;
    if (charge?.state === 'exact') {
      const { costUsd, effectId } = charge;
      const settled = await this.settle(tx, fin, {
        attemptId,
        outcome: { costUsd, basis: 'reported', effectId },
      });
      if (settled.status === 'settled') {
        return settled;
      }
      console.error(
        `usage attempt ${attemptId}: the stated cost was refused (${settled.reason}; USD ${costUsd}, effect ${effectId})`,
      );
    }
    return this.settleAtReservation(tx, fin, attempt);
  }

  /** What Usage records of the attempt, once one still authorized is settled at its reservation (MEX-18). */
  async closeFromRecord(tx: Tx, fin: FinanceLock, reference: AttemptReference) {
    const read = () =>
      this.usage.clearance.attemptClearance(tx, fin, reference);
    let found = await read();
    if ('state' in found && found.state === 'authorized') {
      await this.settleAtReservation(tx, fin, found);
      found = await read();
    }
    return found;
  }
}
