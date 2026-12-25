import { userInput } from '../allowance/accounts/account.schema.js';
import { refused } from '../transaction/refusal.rules.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** The payer over the ledger in memory. */
export class FakeAccountService implements Rules<'lockPayer'> {
  constructor(private readonly ledger: FakeLedgerState) {}

  lockPayer: Rules['lockPayer'] = (input) => {
    if (!userInput.safeParse(input).success) {
      return refused('invalid_input');
    }
    const account = this.ledger.current.accounts.find(
      (a) => a.userId === input,
    );
    return account === undefined
      ? refused('payer_missing')
      : { kind: 'payer', accountId: account.accountId };
  };
}
