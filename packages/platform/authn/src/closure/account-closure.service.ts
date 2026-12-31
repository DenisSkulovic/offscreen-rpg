import type { Tx } from '@offscreen/db';

import type { AccountClosureRepository } from './account-closure.repository.js';

/** Whether an account is closed, for those who run work for it. */
export class AccountClosureService {
  constructor(
    private readonly closures: Pick<AccountClosureRepository, 'isClosed'>,
  ) {}

  async isClosed(tx: Tx, userId: string): Promise<boolean> {
    return await this.closures.isClosed(userId, tx);
  }
}
