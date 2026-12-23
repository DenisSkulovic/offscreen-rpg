import type { Tx } from '@offscreen/db';
import type { CountedLimit } from '../counting/limit-count.rules.js';
import type { LimitCountingService } from '../counting/limit-counting.service.js';
import { denied, type Refusal } from '../finance/refusal.rules.js';
import type { PayerStandingService } from '../ledger/payer-standing.service.js';
import {
  admissionRefusal,
  applicableLimits,
  type Opening,
} from './admission.rules.js';

/** Whether allocations are admitted against every applicable limit at once. */
export class AdmissionCheckService {
  constructor(
    private readonly payers: PayerStandingService,
    private readonly counting: LimitCountingService,
  ) {}

  /** USG-10, USG-12: the counted limits the allocations are admitted under at `at`, or the refusal. */
  async checkAdmission(
    tx: Tx,
    open: Pick<Opening, 'accountId' | 'mode' | 'allocations'>,
    at: string,
  ): Promise<{ counted: CountedLimit[] } | Refusal> {
    const { accountId, mode, allocations } = open;
    const payer = await this.payers.readRefusal(tx, accountId);
    const active = await this.counting.readActiveLimits(tx, mode, accountId);
    const counted = await this.counting.countLimits(
      tx,
      { mode, accountId, at },
      applicableLimits(active, allocations),
    );
    const refusal = admissionRefusal({
      payer,
      activeLimits: active,
      counted,
      allocations,
    });
    return refusal === undefined ? { counted } : denied(refusal);
  }
}
