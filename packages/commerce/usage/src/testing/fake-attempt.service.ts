import type { z } from 'zod';
import {
  allocationToReserve,
  decideAttemptClearance,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
  type Reservation,
} from '../spending/attempts/attempt.rules.js';
import { refused, type Refusal } from '../transaction/refusal.rules.js';
import {
  attemptClearanceInput,
  attemptInput,
  releaseInput,
  reserveInput,
} from '../spending/attempts/attempt.schema.js';
import { payerRefusal } from '../allowance/accounts/account.rules.js';
import { boundTo } from '../spending/operations/operation.rules.js';
import {
  buildHeldAttempt,
  onRoute,
  calculateAllocationSpending,
  type HeldAttempt,
  type HeldOperation,
} from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** Provider calls over the ledger in memory, by the decisions the real ones make. */
export class FakeAttemptService implements Rules<
  | 'reserveAttempt'
  | 'authorizeAttempt'
  | 'releaseAttempt'
  | 'readAttemptClearance'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  reserveAttempt: Rules['reserveAttempt'] = (input) => {
    const parsed = reserveInput.safeParse(input);
    return parsed.success
      ? this.reserve(parsed.data)
      : refused('invalid_input');
  };

  authorizeAttempt: Rules['authorizeAttempt'] = (input) => {
    const parsed = attemptInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const found = this.findOwnAttempt(parsed.data);
    if ('kind' in found) {
      return found;
    }
    const { op, payer } = this.spendingFacts(found.op);
    const { answer, write } = decideAuthorization(found.attempt, op, payer);
    if (write) {
      found.attempt.state = 'authorized';
    }
    return answer;
  };

  releaseAttempt: Rules['releaseAttempt'] = (input) => {
    const parsed = releaseInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { notSent, ...asked } = parsed.data;
    const found = this.findOwnAttempt(asked);
    if ('kind' in found) {
      return found;
    }
    const { answer, write } = decideRelease(found.attempt, notSent === true);
    if (write) {
      found.attempt.state = 'released';
    }
    return answer;
  };

  readAttemptClearance: Rules['readAttemptClearance'] = (input) => {
    const parsed = attemptClearanceInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const asked = parsed.data;
    const op = this.ledger.findOperation(asked.operationId);
    const attempt =
      op?.execution === asked.binding
        ? op.attempts.find((a) => a.attemptKey === asked.attemptKey)
        : undefined;
    return decideAttemptClearance(attempt);
  };

  /** What a spending decision asks of an operation, at the fake's own time. */
  private spendingFacts(op: HeldOperation) {
    return {
      op: {
        closedAt: op.closedAt,
        expired: Date.parse(op.deadline) <= this.ledger.now().getTime(),
        attemptCount: op.attempts.length,
        maxAttempts: op.maxAttempts,
      },
      // The payer of an operation exists; it may be frozen (USG-70).
      payer: payerRefusal({ exists: true, frozen: this.ledger.current.frozen }),
    };
  }

  private reserve(call: Reservation) {
    const held = this.ledger.findOperation(call.operationId);
    const used = held?.attempts.find((a) => a.attemptKey === call.attemptKey);
    if (call.expect === 'existing') {
      return verifiedReservation(used, held?.execution, call);
    }
    const op = boundTo(held, call.execution);
    if ('kind' in op) {
      return op;
    }
    return replayedReservation(used, call) ?? this.reserveNew(op, call);
  }

  private reserveNew(op: HeldOperation, call: Reservation) {
    const { source, provider, item, attemptKey, amountMicrousd } = call;
    const route = op.allocations.find(onRoute(call));
    const allocation = allocationToReserve({
      ...this.spendingFacts(op),
      allocation: route && calculateAllocationSpending(op, route),
      amountMicrousd,
    });
    if ('kind' in allocation) {
      return allocation;
    }
    const attemptId = this.ledger.newId();
    op.attempts.push(
      buildHeldAttempt({
        ...{ attemptId, attemptKey, amountMicrousd },
        ...{ source, provider, item, host: call.host ?? null },
      }),
    );
    return { kind: 'reserved', attemptId } as const;
  }

  /** The attempt and its operation, when `execution` is the operation's (USG-15). */
  private findOwnAttempt({
    attemptId,
    execution,
  }: z.output<typeof attemptInput>):
    { op: HeldOperation; attempt: HeldAttempt } | Refusal {
    for (const op of this.ledger.current.operations) {
      const attempt = op.attempts.find((a) => a.attemptId === attemptId);
      if (attempt !== undefined) {
        const bound = boundTo(op, execution);
        return 'kind' in bound ? bound : { op, attempt };
      }
    }
    return refused('attempt_missing');
  }
}
