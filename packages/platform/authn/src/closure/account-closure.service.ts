import type { Db, Tx } from '@offscreen/db';

import type { AccountClosureRepository } from './account-closure.repository.js';
import { isRestorable } from './closure.rules.js';

/** Whether an account is closed, for those who run work for it, and its way back. */
export class AccountClosureService {
  constructor(
    private readonly closures: Pick<
      AccountClosureRepository,
      'readClosedAt' | 'lock' | 'remove' | 'endOtherSessions' | 'hasUser'
    >,
    private readonly db: Pick<Db, 'transaction'>,
  ) {}

  async isClosed(tx: Tx, userId: string): Promise<boolean> {
    return (await this.closures.readClosedAt(userId, tx)) !== undefined;
  }

  /**
   * In one step: the closure goes and every session but the asking one ends. An account that is not
   * closed is left alone, so a repeated or late restore signs nobody out (AN-121).
   */
  async restore(
    userId: string,
    sessionId: string,
  ): Promise<'restored' | 'expired'> {
    return await this.db.transaction(async (tx) => {
      const closure = await this.closures.lock(tx, userId);
      if (closure === undefined) {
        // An erasure may have deleted the account while this waited for it (AN-122).
        return (await this.closures.hasUser(userId, tx))
          ? 'restored'
          : 'expired';
      }
      if (
        closure.erasureStarted ||
        !isRestorable(closure.closedAt, closure.at)
      ) {
        return 'expired';
      }
      await this.closures.remove(tx, userId);
      await this.closures.endOtherSessions(tx, userId, sessionId);
      return 'restored';
    });
  }
}
