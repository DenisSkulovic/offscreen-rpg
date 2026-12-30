import { payerRefusal } from '../allowance/accounts/account.rules.js';
import { refused } from '../transaction/refusal.rules.js';
import {
  decideBinding,
  decideClosing,
  decideDeliverability,
  replayedOpening,
} from '../spending/operations/operation.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  headroomInput,
  openInput,
} from '../spending/operations/operation.schema.js';
import { buildHeldOperation } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** Opening, binding, closing and deliverability over the ledger in memory. */
export class FakeOperationService implements Rules<
  | 'openOperation'
  | 'checkHeadroom'
  | 'bindExecution'
  | 'closeOperation'
  | 'readDeliverability'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  /** The fake holds no limits (USG-239): only the payer and a freeze can refuse. */
  checkHeadroom: Rules['checkHeadroom'] = (input) => {
    const parsed = headroomInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { accounts, frozen } = this.ledger.current;
    const refusal = payerRefusal({
      exists: accounts.some((a) => a.userId === parsed.data.userId),
      frozen,
    });
    return refusal === undefined ? { kind: 'ok' } : refused(refusal);
  };

  openOperation: Rules['openOperation'] = (input) => {
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const asked = parsed.data;
    const { operations, accounts, frozen } = this.ledger.current;
    const { allocations, capMicrousd: _cap, ...facts } = asked;
    const deadline = new Date(asked.deadline).toISOString();
    const held = operations.find((op) => op.taskKey === asked.taskKey);
    const replay = replayedOpening(
      held && {
        ...held,
        sameDeadline: Date.parse(held.deadline) === Date.parse(deadline),
      },
      asked,
    );
    if (replay !== undefined) {
      return replay;
    }
    const refusal = payerRefusal({
      exists: accounts.some((a) => a.accountId === asked.accountId),
      frozen,
    });
    if (refusal !== undefined) {
      return refused(refusal);
    }
    const operationId = this.ledger.newId();
    const openedAt = this.ledger.now().toISOString();
    this.ledger.addOperation(
      buildHeldOperation({
        ...{ ...facts, operationId, deadline, openedAt },
        allocations: allocations.map(({ maxMicrousd, ...route }) => ({
          ...route,
          capMicrousd: maxMicrousd,
        })),
      }),
    );
    return { kind: 'opened', operationId };
  };

  bindExecution: Rules['bindExecution'] = (input) => {
    const parsed = bindInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { operationId, execution } = parsed.data;
    const op = this.ledger.findOperation(operationId);
    const { answer, write } = decideBinding(op, execution);
    if (op !== undefined && write) {
      op.execution = execution;
    }
    return answer;
  };

  closeOperation: Rules['closeOperation'] = (input) => {
    const parsed = closeInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { operationId, execution, outcome } = parsed.data;
    const op = this.ledger.findOperation(operationId);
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

  readDeliverability: Rules['readDeliverability'] = (input) => {
    const parsed = deliverabilityInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const op = this.ledger.findOperation(parsed.data.operationId);
    return decideDeliverability(
      op && {
        closed: op.closedAt !== null,
        states: op.attempts.map(({ state }) => state),
      },
    );
  };
}
