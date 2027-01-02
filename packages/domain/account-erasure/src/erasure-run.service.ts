import type { AccountErasureService } from '@offscreen/authn';
import type { Logger } from '@offscreen/observability';
import { RunBudgetState } from './budget/run-budget.state.js';
import type { AccountContentService } from './content/account-content.service.js';
import type { ErasureRunReport } from './erasure-run.types.js';
import { describeFailure } from './failure/failure.rules.js';

type AccountEnd = 'erased' | 'unfinished';

/** One bounded run over the accounts that are due for erasure. */
export class ErasureRunService {
  constructor(
    private readonly accounts: Pick<
      AccountErasureService,
      'claimDue' | 'forget' | 'readOverdue'
    >,
    private readonly content: Pick<
      AccountContentService,
      'erasePrivateContent'
    >,
    private readonly logger: Pick<Logger, 'error'>,
    private readonly clock: () => number,
  ) {}

  async eraseDueAccounts(): Promise<ErasureRunReport> {
    const ends = await this.eraseClaimedAccounts(
      new RunBudgetState(this.clock),
    );
    const overdue = await this.accounts.readOverdue();
    if (overdue.count > 0) {
      this.logger.error(overdue, 'account erasure is late');
    }
    return {
      erased: ends.filter((end) => end === 'erased').length,
      unfinished: ends.filter((end) => end === 'unfinished').length,
      overdue,
    };
  }

  private async eraseClaimedAccounts(
    budget: RunBudgetState,
  ): Promise<AccountEnd[]> {
    const ends: AccountEnd[] = [];
    while (budget.allowsAccount()) {
      const userId = await this.accounts.claimDue();
      if (userId === undefined) {
        break;
      }
      budget.takeAccount();
      ends.push(await this.eraseAccount(userId, budget));
    }
    return ends;
  }

  /** The details go last: the closure on them is the only record that work remains (AE-2). */
  private async eraseAccount(
    userId: string,
    budget: RunBudgetState,
  ): Promise<AccountEnd> {
    const outcome = await this.content.erasePrivateContent(userId, budget);
    if (outcome.kind === 'erased') {
      return await this.forgetDetails(userId);
    }
    if (outcome.kind === 'failed') {
      const { kind: _kind, ...failed } = outcome;
      this.recordFailure(failed);
    }
    return 'unfinished';
  }

  private async forgetDetails(userId: string): Promise<AccountEnd> {
    try {
      if ((await this.accounts.forget(userId)) === 'forgotten') {
        return 'erased';
      }
      this.recordFailure({ step: 'details', failure: 'refused' });
    } catch (error) {
      this.recordFailure({ step: 'details', ...describeFailure(error) });
    }
    return 'unfinished';
  }

  private recordFailure(failed: object): void {
    this.logger.error(failed, 'account erasure step failed');
  }
}
