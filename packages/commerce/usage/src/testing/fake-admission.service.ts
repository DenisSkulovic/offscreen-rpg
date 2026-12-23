import { replayedOpening } from '../admitting/admission.rules.js';
import { denied } from '../finance/refusal.rules.js';
import { openInput } from '../admitting/admission.schema.js';
import { userInput } from '../accounts/account.schema.js';
import { payerRefusal } from '../operating/operation.rules.js';
import { operationOf } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** The payer and opening over the ledger in memory, by the decisions the real ones make. */
export class FakeAdmissionService implements Rules<
  'lockPayer' | 'openOperation'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  lockPayer: Rules['lockPayer'] = (input) => {
    if (!userInput.safeParse(input).success) {
      return denied('invalid_input');
    }
    const account = this.ledger.current.accounts.find(
      (a) => a.userId === input,
    );
    return account === undefined
      ? denied('payer_missing')
      : { status: 'payer', accountId: account.accountId };
  };

  openOperation: Rules['openOperation'] = (input) => {
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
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
      return denied(refusal);
    }
    const operationId = this.ledger.newId();
    const openedAt = this.ledger.now().toISOString();
    operations.push(
      operationOf({
        ...{ ...facts, operationId, deadline, openedAt },
        allocations: allocations.map(({ maxMicrousd, ...route }) => ({
          ...route,
          capMicrousd: maxMicrousd,
        })),
      }),
    );
    return { status: 'opened', operationId };
  };
}
