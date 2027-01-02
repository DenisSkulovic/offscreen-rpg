import type { AccountClosureRepository } from './account-closure.repository.js';
import {
  ERASURE_LEASE_MS,
  ERASURE_OVERDUE_MS,
  RESTORE_WINDOW_MS,
} from './closure.rules.js';
import type { OverdueErasures } from './closure.types.js';

/** What the erasure of closed accounts needs of them. Each operation commits by itself. */
export class AccountErasureService {
  constructor(
    private readonly closures: Pick<
      AccountClosureRepository,
      'claimDue' | 'deleteClaimedUser' | 'hasUser' | 'readOverdue'
    >,
  ) {}

  /** One account whose 30 days are over; from then on nothing restores it (AN-123, AN-124, AN-127). */
  async claimDue(): Promise<string | undefined> {
    return await this.closures.claimDue(RESTORE_WINDOW_MS, ERASURE_LEASE_MS);
  }

  /** The last step of an erasure: nothing is left that says who the account was (AN-125). */
  async forget(userId: string): Promise<'forgotten' | 'refused'> {
    if (await this.closures.deleteClaimedUser(userId)) {
      return 'forgotten';
    }
    // Nothing was deleted: an account that is gone is done, one that stands was not claimed.
    return (await this.closures.hasUser(userId)) ? 'refused' : 'forgotten';
  }

  async readOverdue(): Promise<OverdueErasures> {
    return await this.closures.readOverdue(
      RESTORE_WINDOW_MS + ERASURE_OVERDUE_MS,
    );
  }
}
