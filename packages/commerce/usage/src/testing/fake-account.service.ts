import { userInput } from '../allowance/accounts/account.schema.js';
import { denied } from '../transaction/refusal.rules.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** The payer over the ledger in memory. */
export class FakeAccountService implements Rules<'lockPayer'> {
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
}
