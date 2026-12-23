import type { Tx } from '@offscreen/db';
import type { DatabaseClockRepository } from '../finance/database-clock.repository.js';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  conflict,
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.types.js';
import {
  claimInput,
  correctInput,
  postponeInput,
  type ClaimInput,
  type CorrectInput,
  type PostponeInput,
} from './reconciliation.schema.js';
import type { AttemptRepository } from '../attempts/attempt.repository.js';
import type { CostCorrectionService } from '../settling/cost-correction.service.js';
import { decideCorrection } from '../settling/settlement.rules.js';
import type {
  DueReconciliation,
  ReconciliationRepository,
} from './reconciliation.repository.js';
import { decidePostponement, type Postponed } from './reconciliation.rules.js';

type Claimed =
  | {
      readonly status: 'claimed';
      readonly attempts: readonly DueReconciliation[];
    }
  | Refusal;

type CorrectionAnswer =
  | {
      readonly status: 'corrected';
      readonly costMicrousd: bigint;
      readonly deltaMicrousd: bigint;
    }
  | { readonly status: 'existing' }
  | Conflict
  | Refusal;

/**
 * Reconciling an estimated cost with the provider's record (USG-73 to USG-75): which records are
 * due to be read, the correction one leads to and when it is read again. The caller reads the
 * records.
 */
export class ReconciliationService {
  constructor(
    private readonly reconciliations: ReconciliationRepository,
    private readonly attempts: Pick<AttemptRepository, 'lockAttempt'>,
    private readonly corrections: CostCorrectionService,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
  ) {}

  /**
   * USG-73: takes the due reads, the longest due first. Usage's lock orders two claims, and the
   * second finds the first one's reads moved ahead.
   */
  async claimReconciliations(
    tx: Tx,
    fin: FinanceLock,
    input: ClaimInput,
  ): Promise<Claimed> {
    fin.assertHolds(tx);
    const parsed = claimInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { provider, limit, claimSeconds } = parsed.data;
    const attempts = await this.reconciliations.findDue(tx, provider, limit);
    if (attempts.length > 0) {
      await this.reconciliations.postponeClaimed(
        tx,
        attempts.map((a) => a.attemptId),
        claimSeconds,
      );
    }
    return { status: 'claimed', attempts };
  }

  /** USG-74: replaces an estimated cost with the one the provider reported. */
  async correctAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: CorrectInput,
  ): Promise<CorrectionAnswer> {
    fin.assertHolds(tx);
    const parsed = correctInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, measurements } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideCorrection(attempt, parsed.data.costUsd);
    if (decided.kind === 'refused') {
      return denied(decided.reason);
    }
    if (decided.kind !== 'corrected') {
      return decided.kind === 'conflict' ? conflict : { status: 'existing' };
    }
    const { costUsd, costMicrousd, deltaMicrousd } = decided;
    const { effectId } = attempt;
    await this.corrections.writeCorrection(tx, attempt, {
      ...decided,
      effectId,
      outcome: { costUsd, effectId, measurements },
    });
    return { status: 'corrected', costMicrousd, deltaMicrousd };
  }

  /** USG-75: when the record is read again, after a read that gave no cost for this attempt. */
  async postponeReconciliation(
    tx: Tx,
    fin: FinanceLock,
    input: PostponeInput,
  ): Promise<Postponed | Refusal> {
    fin.assertHolds(tx);
    const parsed = postponeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const attempt = await this.attempts.lockAttempt(tx, parsed.data.attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const { answer, write } = decidePostponement(attempt, {
      now: Date.parse(await this.clock.readTime(tx)),
      otherIdentity: parsed.data.otherIdentity === true,
    });
    if (write) {
      await this.reconciliations.setNextRead(
        tx,
        attempt.id,
        answer.status === 'postponed' ? answer.readAfter : null,
      );
    }
    return answer;
  }
}
