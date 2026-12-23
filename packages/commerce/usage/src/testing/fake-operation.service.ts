import {
  decideAttemptClearance,
  decideDeliverability,
} from '../clearing/clearance.rules.js';
import { denied } from '../finance/refusal.rules.js';
import {
  attemptClearanceInput,
  deliverabilityInput,
} from '../clearing/clearance.schema.js';
import { bindInput, closeInput } from '../operating/operation.schema.js';
import { decideBinding, decideClosing } from '../operating/operation.rules.js';
import { viewOf } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** One operation's binding, closing, clearance and view over the ledger in memory. */
export class FakeOperationService implements Rules<
  | 'bindExecution'
  | 'closeOperation'
  | 'deliverability'
  | 'attemptClearance'
  | 'readOperation'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  bindExecution: Rules['bindExecution'] = (input) => {
    const parsed = bindInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { operationId, execution } = parsed.data;
    const op = this.ledger.operationOfId(operationId);
    const { answer, write } = decideBinding(op, execution);
    if (op !== undefined && write) {
      op.execution = execution;
    }
    return answer;
  };

  closeOperation: Rules['closeOperation'] = (input) => {
    const parsed = closeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { operationId, execution, outcome } = parsed.data;
    const op = this.ledger.operationOfId(operationId);
    const { answer, write } = decideClosing(op, { execution, outcome });
    if (op !== undefined && write) {
      for (const attempt of op.attempts) {
        if (attempt.state === 'reserved') {
          attempt.state = 'released';
        }
      }
      op.closedAt = this.ledger.now().toISOString();
      op.outcome = outcome;
    }
    return answer;
  };

  deliverability: Rules['deliverability'] = (input) => {
    const parsed = deliverabilityInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const op = this.ledger.operationOfId(parsed.data.operationId);
    return decideDeliverability(
      op && {
        closed: op.closedAt !== null,
        states: op.attempts.map((a) => a.state),
      },
    );
  };

  attemptClearance: Rules['attemptClearance'] = (input) => {
    const parsed = attemptClearanceInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const asked = parsed.data;
    const op = this.ledger.operationOfId(asked.operationId);
    const attempt =
      op?.execution === asked.binding
        ? op.attempts.find((a) => a.attemptKey === asked.attemptKey)
        : undefined;
    return decideAttemptClearance(attempt);
  };

  readOperation: Rules['readOperation'] = (by) => {
    const op = this.ledger.current.operations.find((held) =>
      'operationId' in by
        ? held.operationId === by.operationId
        : held.taskKey === by.taskKey,
    );
    return op && viewOf(op);
  };
}
