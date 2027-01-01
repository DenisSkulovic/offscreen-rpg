import { payerRefusal } from '../allowance/accounts/account.rules.js';
import { refused } from '../transaction/refusal.rules.js';
import {
  countRefusal,
  countsAsOpen,
  decideBinding,
  decideClosing,
  decideDeliverability,
  replayedOpening,
} from '../spending/operations/operation.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  checkOpeningInput,
  openInput,
} from '../spending/operations/operation.schema.js';
import { buildHeldOperation } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** Opening, binding, closing and deliverability over the ledger in memory. */
export class FakeOperationService implements Rules<
  | 'openOperation'
  | 'checkOpening'
  | 'bindExecution'
  | 'closeOperation'
  | 'readDeliverability'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  /** The fake holds no limits (USG-239): only the payer, a freeze and the count of three refuse. */
  checkOpening: Rules['checkOpening'] = (input) => {
    const parsed = checkOpeningInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { userId, mode, purpose } = parsed.data;
    const { accounts, frozen } = this.ledger.current;
    const account = accounts.find((a) => a.userId === userId);
    const refusal =
      payerRefusal({ exists: account !== undefined, frozen }) ??
      this.findCountRefusal({
        accountId: account?.accountId ?? '',
        mode,
        purpose,
      });
    return refusal === undefined ? { kind: 'ok' } : refused(refusal);
  };

  /** Who pays for an operation that is not there yet; none for an unknown account, which is refused. */
  findNewPayer = ({
    taskKey,
    accountId,
  }: Parameters<Rules['openOperation']>[0]): string | undefined => {
    const { operations, accounts } = this.ledger.current;
    const opens =
      accounts.some((a) => a.accountId === accountId) &&
      !operations.some((op) => op.taskKey === taskKey);
    return opens ? accountId : undefined;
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
    const refusal =
      payerRefusal({
        exists: accounts.some((a) => a.accountId === asked.accountId),
        frozen,
      }) ?? this.findCountRefusal(asked);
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
          attempt.endedAt = this.ledger.now().toISOString();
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

  private findCountRefusal({
    accountId,
    mode,
    purpose,
  }: {
    readonly accountId: string;
    readonly mode: string;
    readonly purpose: string;
  }) {
    const at = this.ledger.now().toISOString();
    const counted = this.ledger.current.operations.filter(
      (op) =>
        op.accountId === accountId &&
        op.mode === mode &&
        op.purpose === purpose &&
        countsAsOpen(
          {
            closed: op.closedAt !== null,
            deadline: op.deadline,
            inFlight: op.attempts.some(({ state }) => state === 'authorized'),
          },
          at,
        ),
    );
    return countRefusal(counted.length);
  }
}
