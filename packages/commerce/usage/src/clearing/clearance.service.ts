import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import { denied, type Refusal } from '../finance/refusal.types.js';
import {
  attemptClearanceInput,
  deliverabilityInput,
  type AttemptClearanceInput,
  type DeliverabilityInput,
} from './clearance.schema.js';
import type { ClearanceRepository } from './clearance.repository.js';
import {
  decideAttemptClearance,
  decideDeliverability,
  type AttemptClearance,
  type Deliverability,
} from './clearance.rules.js';

/** Whether an operation's result, or one attempt's, is clear (USG-56, USG-58). */
export class ClearanceService {
  constructor(private readonly clearances: ClearanceRepository) {}

  /** USG-58: whether the operation's result may be delivered: nothing of it is reserved or authorized. */
  async deliverability(
    tx: Tx,
    fin: FinanceLock,
    input: DeliverabilityInput,
  ): Promise<Deliverability | Refusal> {
    fin.assertHolds(tx);
    const parsed = deliverabilityInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { operationId } = parsed.data;
    const op = await this.clearances.findOperation(tx, operationId);
    if (op === undefined) {
      return decideDeliverability(undefined);
    }
    return decideDeliverability({
      closed: op.closedAt !== null,
      states: await this.clearances.readAttemptStates(tx, operationId),
    });
  }

  /** USG-56: whether one exact physical attempt is settled, and what is known of it. */
  async attemptClearance(
    tx: Tx,
    fin: FinanceLock,
    input: AttemptClearanceInput,
  ): Promise<AttemptClearance | Refusal> {
    fin.assertHolds(tx);
    const parsed = attemptClearanceInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return decideAttemptClearance(
      await this.clearances.findBoundAttempt(tx, parsed.data),
    );
  }
}
